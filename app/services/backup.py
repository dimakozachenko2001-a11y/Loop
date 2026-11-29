"""Щоденний бекап SQLite через backup API (безпечно під час роботи) + щоденний знімок завантаження."""
from __future__ import annotations

import asyncio
import logging
import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path

from app.db.session import DATA_DIR, DB_PATH

log = logging.getLogger("backup")
BACKUP_DIR = DATA_DIR / "backups"


def backup_now(keep: int = 14, db_path: Path = DB_PATH, out_dir: Path = BACKUP_DIR) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    name = f"app_{datetime.now():%Y-%m-%d_%H%M%S}.db"
    dst_path = out_dir / name
    src = sqlite3.connect(str(db_path))
    dst = sqlite3.connect(str(dst_path))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    files = sorted(out_dir.glob("app_*.db"))
    for old in files[:-keep] if keep > 0 else []:
        old.unlink(missing_ok=True)
    log.info("Бекап: %s", dst_path)
    return dst_path


def list_backups(out_dir: Path = BACKUP_DIR) -> list[dict]:
    if not out_dir.exists():
        return []
    return [{"file": p.name, "size_kb": round(p.stat().st_size / 1024, 1),
             "created": datetime.fromtimestamp(p.stat().st_mtime).isoformat(timespec="seconds")}
            for p in sorted(out_dir.glob("app_*.db"), reverse=True)]


def has_backup_for(day: date, out_dir: Path = BACKUP_DIR) -> bool:
    return any(out_dir.glob(f"app_{day:%Y-%m-%d}_*.db")) if out_dir.exists() else False


def take_snapshot(day: date | None = None) -> int:
    """Знімок U на всіх горизонтах на поточний день (один раз на день, повтор перезаписує)."""
    from app.db.models import LoadSnapshot
    from app.db.session import SessionLocal
    from app.services.loadcalc import compute_load
    from app.services.settings import get_settings

    day = day or date.today()
    db = SessionLocal()
    try:
        res = compute_load(db, get_settings(db), today=day)
        db.query(LoadSnapshot).filter(LoadSnapshot.snap_date == day).delete()
        n = 0
        for e in res["engineers"]:
            for key, h in e["horizons"].items():
                db.add(LoadSnapshot(snap_date=day, engineer_id=e["id"], horizon=key,
                                    capacity=h["capacity"], load=h["load"], utilization=h["u"]))
                n += 1
        db.commit()
        return n
    finally:
        db.close()


async def daily_loop() -> None:
    """Раз на годину перевіряє: якщо після години бекапу сьогодні бекапу ще не було — робить."""
    from app.db.session import SessionLocal
    from app.services.settings import get_settings

    while True:
        try:
            db = SessionLocal()
            try:
                s = get_settings(db)
            finally:
                db.close()
            now = datetime.now()
            if now.hour >= int(s["backup_hour"]) and not has_backup_for(now.date()):
                await asyncio.to_thread(backup_now, int(s["backup_keep"]))
                await asyncio.to_thread(take_snapshot, now.date())
        except Exception:  # pragma: no cover
            log.exception("Помилка щоденного бекапу")
        nxt = (datetime.now() + timedelta(hours=1)).replace(minute=0, second=5, microsecond=0)
        await asyncio.sleep(max(60, (nxt - datetime.now()).total_seconds()))
