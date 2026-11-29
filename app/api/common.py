from __future__ import annotations

import json

from sqlalchemy.orm import Session

from app.db.models import ChangeLog, User


def _s(v) -> str:
    if v is None:
        return ""
    if isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False)
    return str(v)


def log_changes(db: Session, user: User, entity: str, entity_id: int | None,
                old: dict | None, new: dict | None) -> None:
    """Пише в історію лише поля, що змінились. old=None → створення, new=None → видалення."""
    if old is None:
        db.add(ChangeLog(user_login=user.login, entity=entity, entity_id=entity_id, field="*",
                         old="", new="створено"))
        return
    if new is None:
        db.add(ChangeLog(user_login=user.login, entity=entity, entity_id=entity_id, field="*",
                         old="видалено", new=""))
        return
    for k, v in new.items():
        if k in ("updated_at",):
            continue
        if _s(old.get(k)) != _s(v):
            db.add(ChangeLog(user_login=user.login, entity=entity, entity_id=entity_id, field=k,
                             old=_s(old.get(k)), new=_s(v)))
