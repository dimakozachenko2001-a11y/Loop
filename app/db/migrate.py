"""Просте автооновлення схеми SQLite: додає нові колонки в наявні таблиці.

create_all() створює лише відсутні таблиці. Коли в моделі з'являється нове
поле, а база вже є (користувач запускав попередню версію), тут виконується
ALTER TABLE ADD COLUMN. Дані не втрачаються. Перед змінами робиться бекап.
"""
from __future__ import annotations

import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from app.db.models import Base

log = logging.getLogger("migrate")


def _default_sql(col) -> str:
    d = col.default
    if d is not None and getattr(d, "is_scalar", False):
        v = d.arg
        if isinstance(v, bool):
            return f" DEFAULT {1 if v else 0}"
        if isinstance(v, (int, float)):
            return f" DEFAULT {v}"
        if isinstance(v, str):
            return " DEFAULT '" + v.replace("'", "''") + "'"
    return ""


def missing_columns(engine: Engine) -> list[tuple[str, object]]:
    insp = inspect(engine)
    existing_tables = set(insp.get_table_names())
    out = []
    for table in Base.metadata.sorted_tables:
        if table.name not in existing_tables:
            continue
        have = {c["name"] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name not in have:
                out.append((table.name, col))
    return out


def upgrade(engine: Engine, before_change=None) -> list[str]:
    todo = missing_columns(engine)
    if not todo:
        return []
    if before_change:
        before_change()
    done = []
    with engine.begin() as conn:
        for tname, col in todo:
            typ = col.type.compile(dialect=engine.dialect)
            conn.execute(text(f'ALTER TABLE "{tname}" ADD COLUMN "{col.name}" {typ}{_default_sql(col)}'))
            done.append(f"{tname}.{col.name}")
    log.info("Оновлено схему БД: %s", ", ".join(done))
    return done
