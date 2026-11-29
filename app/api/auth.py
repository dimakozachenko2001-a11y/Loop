from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.db.models import STATUS_LABELS, TASK_STATUSES, Engineer, User
from app.db.session import get_db
from app.schemas import LoginIn, PasswordIn
from app.security import current_user, hash_password, verify_password
from app.services.settings import get_settings

router = APIRouter(prefix="/api", tags=["auth"])


def me_out(u: User, db: Session) -> dict:
    eng = db.get(Engineer, u.engineer_id) if u.engineer_id else None
    return {"id": u.id, "login": u.login, "role": u.role, "engineer_id": u.engineer_id,
            "name": eng.name if eng else ("Керівник" if u.role == "manager" else u.login)}


@router.post("/auth/login")
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    u = db.query(User).filter(User.login == data.login.strip()).first()
    if not u or not u.active or not verify_password(data.password, u.password_hash):
        raise HTTPException(401, "Невірний логін або пароль")
    request.session["uid"] = u.id
    return me_out(u, db)


@router.post("/auth/logout")
def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@router.get("/auth/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return me_out(user, db)


@router.post("/auth/password")
def change_password(data: PasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(data.old_password, user.password_hash):
        raise HTTPException(400, "Старий пароль невірний")
    user.password_hash = hash_password(data.new_password)
    db.commit()
    return {"ok": True}


@router.get("/meta")
def meta(user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = get_settings(db)
    return {
        "statuses": [{"key": k, "label": STATUS_LABELS[k]} for k in TASK_STATUSES],
        "zones": s["zones"], "currency": s["currency"], "weekend_days": s["weekend_days"],
        "role": user.role,
    }
