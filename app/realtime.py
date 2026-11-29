"""WebSocket-хаб: розсилає всім відкритим вікнам повідомлення «що змінилось».

У повідомленні лише тип сутності та id — дані кожен клієнт перезавантажує
через REST, де сервер уже фільтрує поля за роллю.
"""
from __future__ import annotations

import asyncio
import json

from fastapi import WebSocket


class Hub:
    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self.clients.add(ws)

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self.clients.discard(ws)

    async def broadcast(self, entity: str, action: str = "updated", id: int | None = None) -> None:
        msg = json.dumps({"entity": entity, "action": action, "id": id})
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send_text(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            await self.disconnect(ws)


hub = Hub()
