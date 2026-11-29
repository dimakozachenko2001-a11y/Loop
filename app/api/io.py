from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.db.models import User
from app.db.session import get_db
from app.realtime import hub
from app.security import current_user, is_manager, require_manager
from app.services import import_export as ie

router = APIRouter(prefix="/api", tags=["io"])

MIME = {"csv": "text/csv; charset=utf-8",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}


@router.get("/export/{entity}")
def export(entity: str, fmt: str = "xlsx", user: User = Depends(current_user), db: Session = Depends(get_db)):
    if entity not in ("tasks", "engineers") or fmt not in MIME:
        raise HTTPException(400, "Сутність: tasks|engineers; формат: csv|xlsx")
    if not is_manager(user):
        raise HTTPException(403, "Експорт доступний лише керівнику")
    header, rows = ie.export_rows(db, entity, manager=True)
    body = ie.to_csv(header, rows) if fmt == "csv" else ie.to_xlsx(header, rows, entity)
    fname = f"{entity}_{date.today().isoformat()}.{fmt}"
    return Response(body, media_type=MIME[fmt], headers={"Content-Disposition": f'attachment; filename="{fname}"'})


@router.post("/import/{entity}")
async def import_(entity: str, file: UploadFile = File(...), user: User = Depends(require_manager),
                  db: Session = Depends(get_db)):
    if entity not in ("tasks", "engineers"):
        raise HTTPException(400, "Сутність: tasks|engineers")
    content = await file.read()
    try:
        rows = ie.read_table(content, file.filename or "")
    except Exception as e:
        raise HTTPException(400, f"Не вдалося прочитати файл: {e}")
    try:
        res = ie.import_tasks(db, rows) if entity == "tasks" else ie.import_engineers(db, rows)
    except ie.ImportError_ as e:
        raise HTTPException(400, {"message": "Імпорт скасовано, нічого не змінено", "errors": e.errors})
    await hub.broadcast("task" if entity == "tasks" else "engineer", "imported")
    return res
