from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.common import log_changes
from app.db.models import Absence, Engineer, EngineerSkill, Meeting, Task, User
from app.db.session import get_db
from app.realtime import hub
from app.schemas import AbsenceIn, EngineerIn, MeetingIn, engineer_out
from app.security import current_user, hash_password, is_manager, require_manager

router = APIRouter(prefix="/api", tags=["engineers"])


def _get(db: Session, eid: int) -> Engineer:
    e = db.get(Engineer, eid)
    if not e:
        raise HTTPException(404, "Інженера не знайдено")
    return e


def _can_see(user: User, eid: int) -> bool:
    return is_manager(user) or user.engineer_id == eid


@router.get("/engineers")
def list_engineers(user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(Engineer).order_by(Engineer.id)
    if not is_manager(user):
        q = q.filter(Engineer.id == user.engineer_id)
    mgr = is_manager(user)
    out = []
    for e in q.all():
        d = engineer_out(e, mgr)
        if mgr:
            u = db.query(User).filter(User.engineer_id == e.id).first()
            d["login"] = u.login if u else None
        out.append(d)
    return out


@router.get("/engineers/{eid}")
def get_engineer(eid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not _can_see(user, eid):
        raise HTTPException(403, "Немає доступу")
    return engineer_out(_get(db, eid), is_manager(user))


def _apply_login(db: Session, e: Engineer, login: str | None, password: str | None):
    if not login:
        return
    u = db.query(User).filter(User.engineer_id == e.id).first()
    clash = db.query(User).filter(User.login == login).first()
    if clash and (u is None or clash.id != u.id):
        raise HTTPException(400, f"Логін «{login}» уже зайнятий")
    if u is None:
        if not password:
            raise HTTPException(400, "Для нового логіну потрібен пароль")
        db.add(User(login=login, password_hash=hash_password(password), role="engineer", engineer_id=e.id))
    else:
        u.login = login
        if password:
            u.password_hash = hash_password(password)


@router.post("/engineers")
async def create_engineer(data: EngineerIn, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    fields = data.model_dump(exclude={"login", "password"})
    e = Engineer(**fields)
    db.add(e)
    db.flush()
    _apply_login(db, e, data.login, data.password)
    log_changes(db, user, "engineer", e.id, None, fields)
    db.commit()
    await hub.broadcast("engineer", "created", e.id)
    return engineer_out(e, True)


@router.put("/engineers/{eid}")
async def update_engineer(eid: int, data: EngineerIn, user: User = Depends(require_manager),
                          db: Session = Depends(get_db)):
    e = _get(db, eid)
    old = engineer_out(e, True)
    fields = data.model_dump(exclude={"login", "password"})
    for k, v in fields.items():
        setattr(e, k, v)
    _apply_login(db, e, data.login, data.password)
    log_changes(db, user, "engineer", e.id, old, fields)
    db.commit()
    await hub.broadcast("engineer", "updated", e.id)
    return engineer_out(e, True)


@router.delete("/engineers/{eid}")
async def delete_engineer(eid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    e = _get(db, eid)
    db.query(Task).filter(Task.assignee_id == eid).update({Task.assignee_id: None})
    db.query(Task).filter(Task.backup_id == eid).update({Task.backup_id: None})
    db.query(User).filter(User.engineer_id == eid).delete()
    log_changes(db, user, "engineer", eid, {}, None)
    db.delete(e)
    db.commit()
    await hub.broadcast("engineer", "deleted", eid)
    return {"ok": True}


class SkillLevelsIn(BaseModel):
    levels: dict[int, int] = Field(default_factory=dict)  # skill_id → рівень 0–5


@router.put("/engineers/{eid}/skills")
async def set_skills(eid: int, data: SkillLevelsIn, user: User = Depends(require_manager),
                     db: Session = Depends(get_db)):
    e = _get(db, eid)
    old = {str(s.skill_id): s.level for s in e.skills}
    current = {s.skill_id: s for s in e.skills}
    for sid, lvl in data.levels.items():
        if not 0 <= lvl <= 5:
            raise HTTPException(400, "Рівень навички 0–5")
        if sid in current:
            current[sid].level = lvl
        else:
            e.skills.append(EngineerSkill(engineer_id=eid, skill_id=sid, level=lvl))
    log_changes(db, user, "engineer_skills", eid, {"levels": old},
                {"levels": {str(s.skill_id): s.level for s in e.skills}})
    db.commit()
    await hub.broadcast("skills", "updated", eid)
    return engineer_out(e, True)


@router.post("/engineers/{eid}/absences")
async def add_absence(eid: int, data: AbsenceIn, user: User = Depends(require_manager),
                      db: Session = Depends(get_db)):
    _get(db, eid)
    a = Absence(engineer_id=eid, **data.model_dump())
    db.add(a)
    db.flush()
    log_changes(db, user, "absence", a.id, None, data.model_dump(mode="json"))
    db.commit()
    await hub.broadcast("engineer", "updated", eid)
    return {"id": a.id}


@router.delete("/absences/{aid}")
async def delete_absence(aid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    a = db.get(Absence, aid)
    if not a:
        raise HTTPException(404, "Не знайдено")
    eid = a.engineer_id
    log_changes(db, user, "absence", aid, {}, None)
    db.delete(a)
    db.commit()
    await hub.broadcast("engineer", "updated", eid)
    return {"ok": True}


@router.post("/engineers/{eid}/meetings")
async def add_meeting(eid: int, data: MeetingIn, user: User = Depends(require_manager),
                      db: Session = Depends(get_db)):
    _get(db, eid)
    m = Meeting(engineer_id=eid, title=data.title, weekdays=",".join(map(str, data.weekdays)),
                hours=data.hours, valid_from=data.valid_from, valid_to=data.valid_to)
    db.add(m)
    db.flush()
    log_changes(db, user, "meeting", m.id, None, data.model_dump(mode="json"))
    db.commit()
    await hub.broadcast("engineer", "updated", eid)
    return {"id": m.id}


@router.delete("/meetings/{mid}")
async def delete_meeting(mid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    m = db.get(Meeting, mid)
    if not m:
        raise HTTPException(404, "Не знайдено")
    eid = m.engineer_id
    log_changes(db, user, "meeting", mid, {}, None)
    db.delete(m)
    db.commit()
    await hub.broadcast("engineer", "updated", eid)
    return {"ok": True}
