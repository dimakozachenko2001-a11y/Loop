from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

from app.api import auth, catalog, engineers, io, load, pm, tasks
from app.db.models import Base, User
from app.db.seed import seed
from app.db.session import SessionLocal, engine
from app.realtime import hub
from app.security import secret_key
from app.services import backup
from app.services.settings import ensure_defaults

STATIC = Path(__file__).resolve().parents[1] / "static"
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def init_db(with_seed: bool = True) -> None:
    from app.db.migrate import upgrade
    from app.db.session import DB_PATH

    def _backup_first():
        if DB_PATH.exists() and DB_PATH.stat().st_size > 0:
            backup.backup_now(keep=100)

    Base.metadata.create_all(engine)
    upgrade(engine, before_change=_backup_first)
    db = SessionLocal()
    try:
        ensure_defaults(db)
        if with_seed:
            seed(db)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    task = asyncio.create_task(backup.daily_loop()) if app.state.background else None
    yield
    if task:
        task.cancel()


def create_app(background: bool = True) -> FastAPI:
    app = FastAPI(title="Завантаженість інженерів", lifespan=lifespan)
    app.state.background = background
    app.add_middleware(SessionMiddleware, secret_key=secret_key(), session_cookie="dash_session",
                       max_age=60 * 60 * 24 * 14, same_site="lax", https_only=False)
    for r in (auth.router, engineers.router, pm.router, tasks.router, load.router, catalog.router, io.router):
        app.include_router(r)

    @app.websocket("/ws")
    async def ws_endpoint(ws: WebSocket):
        uid = ws.session.get("uid") if "session" in ws.scope else None
        db = SessionLocal()
        try:
            ok = uid is not None and db.get(User, uid) is not None
        finally:
            db.close()
        if not ok:
            await ws.close(code=4401)
            return
        await hub.connect(ws)
        try:
            while True:
                await ws.receive_text()  # клієнт шле ping; зміни йдуть лише від сервера
        except WebSocketDisconnect:
            pass
        finally:
            await hub.disconnect(ws)

    app.mount("/static", StaticFiles(directory=STATIC), name="static")

    @app.get("/")
    def index():
        return FileResponse(STATIC / "index.html")

    return app


app = create_app()
