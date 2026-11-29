from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.models import User
from app.db.session import get_db
from app.security import current_user, is_manager
from app.services.loadcalc import compute_load
from app.services.settings import get_settings

router = APIRouter(prefix="/api", tags=["load"])


@router.get("/load")
def load(today: date | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Ємність, навантаження і U по днях та горизонтах. Інженер бачить лише себе."""
    only = None if is_manager(user) else {user.engineer_id}
    res = compute_load(db, get_settings(db), today=today, engineer_ids=only)
    if not is_manager(user):
        # tasks/no_estimate уже містять лише задачі цього інженера; нерозподілені — не його справа.
        res["unassigned"] = []
    return res
