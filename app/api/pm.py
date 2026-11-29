"""PM-ендпоінти: огляд проєктів, Gantt, сигнали, стрічка подій, аналітика, контекст задачі."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.models import STATUS_LABELS, ChangeLog, Engineer, Project, Task, User
from app.db.session import get_db
from app.security import current_user, is_manager, require_manager
from app.services import analytics
from app.services.pm import PMContext
from app.services.settings import get_settings

router = APIRouter(prefix="/api", tags=["pm"])


def _visible(db: Session, user: User) -> set[int] | None:
    if is_manager(user):
        return None
    return {t.id for t in db.query(Task).filter(Task.assignee_id == user.engineer_id).all()}


@router.get("/projects/overview")
def projects_overview(today: date | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ctx = PMContext(db, get_settings(db), today)
    vis = _visible(db, user)
    out = []
    for p in sorted(ctx.projects.values(), key=lambda p: (p.status == "done", p.priority, p.name)):
        s = ctx.project_summary(p)
        if vis is not None:
            mine = [t for t in ctx.tasks.values() if t.project_id == p.id and t.id in vis]
            if not mine:
                continue
            s["my_tasks"] = len(mine)
        out.append(s)
    return {"today": ctx.today.isoformat(), "projects": out}


@router.get("/gantt")
def gantt(project_id: int | None = None, today: date | None = None, user: User = Depends(current_user),
          db: Session = Depends(get_db)):
    ctx = PMContext(db, get_settings(db), today)
    vis = _visible(db, user)
    pids = {project_id} if project_id else None
    rows = ctx.gantt_rows(pids, vis)
    projects = [ctx.project_summary(p) for p in ctx.projects.values() if pids is None or p.id in pids]
    if vis is not None:
        keep = {r["project_id"] for r in rows}
        projects = [p for p in projects if p["id"] in keep]
    return {
        "today": ctx.today.isoformat(), "rows": rows, "projects": projects,
        "method": ("Смуга — план (старт → дедлайн). Тонка смуга всередині — прогноз виконання: задача починається "
                   "після попередників і триває, доки ємність виконавця (з відпустками й нарадами) не покриє залишок. "
                   "Прогноз оптимістичний: черга задач людини з'явиться на етапі 2. Червона рамка — критичний шлях."),
    }


@router.get("/signals")
def signals(today: date | None = None, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    ctx = PMContext(db, get_settings(db), today)
    return {"today": ctx.today.isoformat(), "signals": ctx.signals()}


ENTITY_LABELS = {"task": "Задача", "engineer": "Інженер", "project": "Проєкт", "department": "Відділ",
                 "setting": "Налаштування", "absence": "Відсутність", "meeting": "Нарада", "skill": "Навичка",
                 "engineer_skills": "Навички", "blocker": "Блокер", "holiday": "Свято"}
FIELD_LABELS = {"status": "статус", "assignee_id": "виконавець", "deadline": "дедлайн", "start_date": "старт",
                "remaining_hours": "залишок", "actual_hours": "факт", "priority": "пріоритет", "title": "назва",
                "rework_hours": "переробки", "est_real": "оцінка", "depends_on": "залежності"}


@router.get("/activity")
def activity(limit: int = 40, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    """Стрічка подій «людською мовою» з історії змін."""
    rows = db.query(ChangeLog).order_by(ChangeLog.id.desc()).limit(min(limit * 4, 800)).all()
    engs = {e.id: e.name for e in db.query(Engineer).all()}
    tasks = {t.id: t.title for t in db.query(Task).all()}
    projects = {p.id: p.name for p in db.query(Project).all()}
    out = []
    for c in rows:
        if c.field in ("completed_at", "created_at", "skills", "blockers", "est_opt", "est_pess"):
            continue
        what = ENTITY_LABELS.get(c.entity, c.entity)
        name = ""
        if c.entity == "task" and c.entity_id:
            name = f"#{c.entity_id} «{tasks.get(c.entity_id, '?')}»"
        elif c.entity == "engineer" and c.entity_id:
            name = engs.get(c.entity_id, "")
        elif c.entity == "project" and c.entity_id:
            name = projects.get(c.entity_id, "")

        def human(field, v):
            if v in ("", None):
                return "—"
            if field == "status":
                return STATUS_LABELS.get(v, v)
            if field == "assignee_id":
                try:
                    return engs.get(int(v), v)
                except ValueError:
                    return v
            return v

        if c.field == "*":
            text = f"{what} {name} {c.new or c.old}".strip()
        else:
            text = (f"{what} {name}: {FIELD_LABELS.get(c.field, c.field)} "
                    f"{human(c.field, c.old)} → {human(c.field, c.new)}")
        out.append({"ts": c.ts.isoformat() if c.ts else None, "user": c.user_login, "text": text,
                    "entity": c.entity, "entity_id": c.entity_id, "field": c.field})
        if len(out) >= limit:
            break
    return out


@router.get("/analytics")
def get_analytics(days: int = 30, today: date | None = None, user: User = Depends(require_manager),
                  db: Session = Depends(get_db)):
    if days < 1 or days > 366:
        raise HTTPException(400, "Період 1–366 днів")
    return analytics.compute(db, get_settings(db), period_days=days, today=today)


@router.get("/tasks/{tid}/context")
def task_context(tid: int, today: date | None = None, user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    """Усе про задачу на одному екрані: прогноз, залежності, навантаження виконавця, історія."""
    t = db.get(Task, tid)
    if not t:
        raise HTTPException(404, "Задачу не знайдено")
    if not is_manager(user) and t.assignee_id != user.engineer_id:
        raise HTTPException(403, "Немає доступу")
    ctx = PMContext(db, get_settings(db), today)
    r = ctx.cpm.get(t.id)
    succ = [x for x in ctx.tasks.values() if any(d.depends_on_id == t.id for d in x.dependencies)]

    def brief(x: Task):
        rr = ctx.cpm.get(x.id)
        return {"id": x.id, "title": x.title, "status": x.status, "assignee_id": x.assignee_id,
                "deadline": x.deadline.isoformat() if x.deadline else None,
                "ef": rr.ef.isoformat() if rr and rr.ef else None, "critical": bool(rr and rr.critical)}

    avail = None
    if t.deadline and t.status not in ("done", "cancelled") and t.deadline >= ctx.today:
        avail = round(ctx.cap_between(t.assignee_id, max(ctx.today, t.start_date or ctx.today), t.deadline), 1)
    eng_load = next((e for e in ctx.load["engineers"] if e["id"] == t.assignee_id), None)
    hist = db.query(ChangeLog).filter(ChangeLog.entity == "task", ChangeLog.entity_id == tid) \
        .order_by(ChangeLog.id.desc()).limit(30).all()
    proj = ctx.project_summary(ctx.projects[t.project_id]) if t.project_id in ctx.projects else None
    return {
        "today": ctx.today.isoformat(),
        "forecast": {"es": r.es.isoformat() if r and r.es else None, "ef": r.ef.isoformat() if r and r.ef else None,
                     "float_days": r.float_days if r else None, "critical": bool(r and r.critical),
                     "flags": r.flags if r else [], "driver": r.driver if r else None},
        "capacity_to_deadline": avail,
        "predecessors": [brief(ctx.tasks[d.depends_on_id]) for d in t.dependencies if d.depends_on_id in ctx.tasks],
        "successors": [brief(x) for x in succ],
        "assignee_load": {"week": eng_load["horizons"]["week"], "two_weeks": eng_load["horizons"]["two_weeks"],
                          "active_tasks": eng_load["active_tasks"], "wip_limit": eng_load["wip_limit"]} if eng_load else None,
        "project": {"id": proj["id"], "name": proj["name"], "health": proj["health"]["rag"],
                    "forecast_finish": proj["forecast_finish"], "deadline": proj["deadline"]} if proj else None,
        "history": [{"ts": c.ts.isoformat() if c.ts else None, "user": c.user_login, "field": c.field,
                     "old": c.old, "new": c.new} for c in hist] if is_manager(user) else [],
    }
