"""Довідники (навички, проєкти, свята), налаштування, історія змін, бекап."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.common import log_changes
from app.db.models import ChangeLog, Holiday, Project, Skill, Task, User
from app.db.session import get_db
from app.realtime import hub
from app.schemas import SettingIn
from app.security import current_user, require_manager
from app.services import backup
from app.services.settings import SettingError, load_defaults, set_setting, settings_with_meta

router = APIRouter(prefix="/api", tags=["catalog"])


class NameIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    color: str = "#4f7cff"
    active: bool = True


class HolidayIn(BaseModel):
    date: date
    name: str = ""


# ---------- навички ----------
@router.get("/skills")
def list_skills(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": s.id, "name": s.name} for s in db.query(Skill).order_by(Skill.name).all()]


@router.post("/skills")
async def add_skill(data: NameIn, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    if db.query(Skill).filter(Skill.name == data.name).first():
        raise HTTPException(400, "Така навичка вже є")
    s = Skill(name=data.name)
    db.add(s)
    db.flush()
    log_changes(db, user, "skill", s.id, None, {"name": s.name})
    db.commit()
    await hub.broadcast("skills", "created", s.id)
    return {"id": s.id, "name": s.name}


@router.delete("/skills/{sid}")
async def delete_skill(sid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    s = db.get(Skill, sid)
    if not s:
        raise HTTPException(404, "Не знайдено")
    log_changes(db, user, "skill", sid, {}, None)
    db.delete(s)
    db.commit()
    await hub.broadcast("skills", "deleted", sid)
    return {"ok": True}


# ---------- проєкти ----------
@router.get("/projects")
def list_projects(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": p.id, "name": p.name, "color": p.color, "active": p.active}
            for p in db.query(Project).order_by(Project.name).all()]


@router.post("/projects")
async def add_project(data: ProjectIn, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    if db.query(Project).filter(Project.name == data.name).first():
        raise HTTPException(400, "Такий проєкт уже є")
    p = Project(**data.model_dump())
    db.add(p)
    db.flush()
    log_changes(db, user, "project", p.id, None, data.model_dump())
    db.commit()
    await hub.broadcast("project", "created", p.id)
    return {"id": p.id}


@router.put("/projects/{pid}")
async def update_project(pid: int, data: ProjectIn, user: User = Depends(require_manager),
                         db: Session = Depends(get_db)):
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "Не знайдено")
    old = {"name": p.name, "color": p.color, "active": p.active}
    for k, v in data.model_dump().items():
        setattr(p, k, v)
    log_changes(db, user, "project", pid, old, data.model_dump())
    db.commit()
    await hub.broadcast("project", "updated", pid)
    return {"ok": True}


@router.delete("/projects/{pid}")
async def delete_project(pid: int, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "Не знайдено")
    db.query(Task).filter(Task.project_id == pid).update({Task.project_id: None})
    log_changes(db, user, "project", pid, {}, None)
    db.delete(p)
    db.commit()
    await hub.broadcast("project", "deleted", pid)
    return {"ok": True}


# ---------- свята ----------
@router.get("/holidays")
def list_holidays(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"date": h.date.isoformat(), "name": h.name} for h in db.query(Holiday).order_by(Holiday.date).all()]


@router.post("/holidays")
async def add_holiday(data: HolidayIn, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    h = db.get(Holiday, data.date) or Holiday(date=data.date)
    h.name = data.name
    db.merge(h)
    log_changes(db, user, "holiday", None, None, data.model_dump(mode="json"))
    db.commit()
    await hub.broadcast("calendar", "updated")
    return {"ok": True}


@router.delete("/holidays/{d}")
async def delete_holiday(d: date, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    h = db.get(Holiday, d)
    if h:
        db.delete(h)
        log_changes(db, user, "holiday", None, {"date": d.isoformat()}, None)
        db.commit()
    await hub.broadcast("calendar", "updated")
    return {"ok": True}


# ---------- налаштування ----------
@router.get("/settings")
def get_all_settings(user: User = Depends(require_manager), db: Session = Depends(get_db)):
    return settings_with_meta(db)


@router.put("/settings/{key}")
async def put_setting(key: str, data: SettingIn, user: User = Depends(require_manager),
                      db: Session = Depends(get_db)):
    try:
        old, new = set_setting(db, key, data.value)
    except SettingError as e:
        raise HTTPException(400, str(e))
    log_changes(db, user, "setting", None, {key: old}, {key: new})
    db.commit()
    await hub.broadcast("settings", "updated")
    return {"ok": True}


@router.post("/settings/{key}/reset")
async def reset_setting(key: str, user: User = Depends(require_manager), db: Session = Depends(get_db)):
    defaults = load_defaults()
    if key not in defaults:
        raise HTTPException(404, "Невідоме налаштування")
    old, new = set_setting(db, key, defaults[key]["value"])
    log_changes(db, user, "setting", None, {key: old}, {key: new})
    db.commit()
    await hub.broadcast("settings", "updated")
    return {"ok": True}


# ---------- історія змін ----------
@router.get("/changelog")
def changelog(limit: int = 200, entity: str | None = None, user: User = Depends(require_manager),
              db: Session = Depends(get_db)):
    q = db.query(ChangeLog).order_by(ChangeLog.id.desc())
    if entity:
        q = q.filter(ChangeLog.entity == entity)
    return [{"id": c.id, "ts": c.ts.isoformat() if c.ts else None, "user": c.user_login, "entity": c.entity,
             "entity_id": c.entity_id, "field": c.field, "old": c.old, "new": c.new}
            for c in q.limit(min(limit, 2000)).all()]


# ---------- бекап ----------
@router.get("/backups")
def list_backups(user: User = Depends(require_manager)):
    return backup.list_backups()


@router.post("/backups")
def make_backup(user: User = Depends(require_manager), db: Session = Depends(get_db)):
    from app.services.settings import get_settings
    path = backup.backup_now(keep=int(get_settings(db)["backup_keep"]))
    return {"file": path.name}
