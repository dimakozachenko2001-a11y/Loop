from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.common import log_changes
from app.core.graph import find_cycle
from app.db.models import Blocker, Engineer, Project, Task, TaskDependency, TaskSkill, User
from app.db.session import get_db
from app.realtime import hub
from app.schemas import TaskIn, TaskProgressIn, TaskQuickIn, task_out
from app.security import current_user, is_manager, require_manager
from app.services.loadcalc import task_remaining
from app.services.settings import get_settings

router = APIRouter(prefix="/api", tags=["tasks"])


def _get(db: Session, tid: int) -> Task:
    t = db.get(Task, tid)
    if not t:
        raise HTTPException(404, "Задачу не знайдено")
    return t


def _enrich(t: Task, d: dict, settings: dict) -> dict:
    d["remaining_effective"] = task_remaining(t, settings)
    d["needs_estimate"] = d["remaining_effective"] is None
    return d


@router.get("/tasks")
def list_tasks(project_id: int | None = None, assignee_id: int | None = None, status: str | None = None,
               user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(Task).order_by(Task.priority, Task.deadline, Task.id)
    if not is_manager(user):
        q = q.filter(Task.assignee_id == user.engineer_id)
    if project_id is not None:
        q = q.filter(Task.project_id == project_id)
    if assignee_id is not None:
        q = q.filter(Task.assignee_id == assignee_id)
    if status:
        q = q.filter(Task.status.in_(status.split(",")))
    s = get_settings(db)
    mgr = is_manager(user)
    return [_enrich(t, task_out(t, mgr), s) for t in q.all()]


@router.get("/tasks/{tid}")
def get_task(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _get(db, tid)
    if not is_manager(user) and t.assignee_id != user.engineer_id:
        raise HTTPException(403, "Немає доступу")
    return _enrich(t, task_out(t, is_manager(user)), get_settings(db))


def _check_refs(db: Session, data: TaskIn, tid: int | None):
    if data.project_id is not None and not db.get(Project, data.project_id):
        raise HTTPException(400, "Проєкт не знайдено")
    for eid in (data.assignee_id, data.backup_id):
        if eid is not None and not db.get(Engineer, eid):
            raise HTTPException(400, "Інженера не знайдено")
    if tid is not None and tid in data.depends_on:
        raise HTTPException(400, "Задача не може залежати сама від себе")
    for dep in data.depends_on:
        if not db.get(Task, dep):
            raise HTTPException(400, f"Залежність #{dep} не знайдено")
    # Перевірка на цикл: граф усіх залежностей з урахуванням нових.
    edges: dict[int, set[int]] = {}
    for d in db.query(TaskDependency).all():
        edges.setdefault(d.task_id, set()).add(d.depends_on_id)
    key = tid if tid is not None else -1
    edges[key] = set(data.depends_on)
    cyc = find_cycle(edges)
    if cyc:
        names = " → ".join("нова" if x == -1 else f"#{x}" for x in cyc)
        raise HTTPException(400, f"Циклічна залежність: {names}")


def sync_completed(t: Task) -> None:
    """Дата завершення ставиться при переході в «Готово» і знімається при поверненні в роботу."""
    if t.status == "done":
        t.remaining_hours = 0
        if t.completed_at is None:
            t.completed_at = date.today()
    else:
        t.completed_at = None


def _apply(t: Task, data: TaskIn):
    for k, v in data.model_dump(exclude={"skills", "depends_on"}).items():
        setattr(t, k, v)
    sync_completed(t)
    t.skills = [TaskSkill(skill_id=s.skill_id, min_level=s.min_level) for s in data.skills]
    t.dependencies = [TaskDependency(depends_on_id=d) for d in sorted(set(data.depends_on))]


@router.post("/tasks")
async def create_task(data: TaskIn, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    _check_refs(db, data, None)
    t = Task(title=data.title)
    db.add(t)
    db.flush()
    _apply(t, data)
    log_changes(db, user, "task", t.id, None, data.model_dump(mode="json"))
    db.commit()
    await hub.broadcast("task", "created", t.id)
    return task_out(t, True)


@router.put("/tasks/{tid}")
async def update_task(tid: int, data: TaskIn, user: User = Depends(require_manager),
                      db: Session = Depends(get_db)):
    t = _get(db, tid)
    _check_refs(db, data, tid)
    old = task_out(t, True)
    _apply(t, data)
    db.flush()
    log_changes(db, user, "task", tid, old, task_out(t, True))
    db.commit()
    await hub.broadcast("task", "updated", tid)
    return task_out(t, True)


@router.patch("/tasks/{tid}/progress")
async def update_progress(tid: int, data: TaskProgressIn, user: User = Depends(current_user),
                          db: Session = Depends(get_db)):
    """Інженер оновлює статус і години своїх задач; керівник — будь-яких."""
    t = _get(db, tid)
    if not is_manager(user) and t.assignee_id != user.engineer_id:
        raise HTTPException(403, "Можна змінювати лише свої задачі")
    old = task_out(t, True)
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(t, k, v)
    sync_completed(t)
    db.flush()
    log_changes(db, user, "task", tid, old, task_out(t, True))
    db.commit()
    await hub.broadcast("task", "updated", tid)
    return task_out(t, is_manager(user))


@router.patch("/tasks/{tid}/quick")
async def quick_update(tid: int, data: TaskQuickIn, user: User = Depends(require_manager),
                       db: Session = Depends(get_db)):
    """Швидка зміна дат/виконавця/пріоритету/статусу (Gantt, підказки). Змінюються лише поля з `fields`."""
    t = _get(db, tid)
    allowed = {"start_date", "deadline", "assignee_id", "priority", "status"}
    fields = set(data.fields) or {k for k, v in data.model_dump(exclude={"fields"}).items() if v is not None}
    if fields - allowed:
        raise HTTPException(400, f"Недопустимі поля: {sorted(fields - allowed)}")
    vals = data.model_dump()
    start = vals["start_date"] if "start_date" in fields else t.start_date
    dl = vals["deadline"] if "deadline" in fields else t.deadline
    if start and dl and dl < start:
        raise HTTPException(400, "Дедлайн раніше за старт")
    if "assignee_id" in fields and vals["assignee_id"] is not None and not db.get(Engineer, vals["assignee_id"]):
        raise HTTPException(400, "Інженера не знайдено")
    if "priority" in fields and vals["priority"] is None:
        raise HTTPException(400, "Пріоритет обов'язковий")
    if "status" in fields and vals["status"] is None:
        raise HTTPException(400, "Статус обов'язковий")
    old = task_out(t, True)
    for f in fields:
        setattr(t, f, vals[f])
    sync_completed(t)
    db.flush()
    log_changes(db, user, "task", tid, old, task_out(t, True))
    db.commit()
    await hub.broadcast("task", "updated", tid)
    return task_out(t, True)


@router.delete("/tasks/{tid}")
async def delete_task(tid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    t = _get(db, tid)
    db.query(TaskDependency).filter(TaskDependency.depends_on_id == tid).delete()
    log_changes(db, user, "task", tid, {}, None)
    db.delete(t)
    db.commit()
    await hub.broadcast("task", "deleted", tid)
    return {"ok": True}


class BlockerIn(BaseModel):
    kind: str = "постачальник"
    description: str = ""
    probability: float = 0.2
    delay_min: float = 0
    delay_mode: float = 1
    delay_max: float = 3
    owner: str = ""
    active: bool = False


@router.post("/tasks/{tid}/blockers")
async def add_blocker(tid: int, data: BlockerIn, user: User = Depends(require_manager),
                      db: Session = Depends(get_db)):
    _get(db, tid)
    if not (0 <= data.probability <= 1) or not (0 <= data.delay_min <= data.delay_mode <= data.delay_max):
        raise HTTPException(400, "Ймовірність 0–1; затримка: мін ≤ найімовірніша ≤ макс")
    b = Blocker(task_id=tid, **data.model_dump())
    db.add(b)
    db.flush()
    log_changes(db, user, "blocker", b.id, None, data.model_dump())
    db.commit()
    await hub.broadcast("task", "updated", tid)
    return {"id": b.id}


@router.delete("/blockers/{bid}")
async def delete_blocker(bid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    b = db.get(Blocker, bid)
    if not b:
        raise HTTPException(404, "Не знайдено")
    tid = b.task_id
    log_changes(db, user, "blocker", bid, {}, None)
    db.delete(b)
    db.commit()
    await hub.broadcast("task", "updated", tid)
    return {"ok": True}
