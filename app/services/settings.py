from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy.orm import Session

from app.db.models import Setting

DEFAULTS_PATH = Path(__file__).resolve().parents[1] / "default_settings.json"


def load_defaults() -> dict:
    return json.loads(DEFAULTS_PATH.read_text(encoding="utf-8"))


def ensure_defaults(db: Session) -> None:
    """Додає в БД налаштування, яких там ще немає (наявні не чіпає)."""
    existing = {s.key for s in db.query(Setting).all()}
    for key, meta in load_defaults().items():
        if key not in existing:
            db.add(Setting(key=key, value=json.dumps(meta["value"], ensure_ascii=False)))
    db.commit()


def get_settings(db: Session) -> dict:
    values = {k: m["value"] for k, m in load_defaults().items()}
    for s in db.query(Setting).all():
        values[s.key] = json.loads(s.value)
    return values


def settings_with_meta(db: Session) -> list[dict]:
    values = get_settings(db)
    out = []
    for key, meta in load_defaults().items():
        item = {k: v for k, v in meta.items() if k != "value"}
        item.update(key=key, value=values.get(key), default=meta["value"])
        out.append(item)
    return out


class SettingError(ValueError):
    pass


def _num(x, key):
    if isinstance(x, bool) or not isinstance(x, (int, float)):
        raise SettingError(f"{key}: очікується число, отримано {x!r}")
    return x


def validate(key: str, value):
    defaults = load_defaults()
    if key not in defaults:
        raise SettingError(f"Невідоме налаштування: {key}")
    t = defaults[key]["type"]
    if t == "number":
        _num(value, key)
        if value < 0:
            raise SettingError(f"{key}: значення не може бути від'ємним")
    elif t == "number_list":
        if not isinstance(value, list) or not value:
            raise SettingError(f"{key}: очікується список чисел")
        for v in value:
            _num(v, key)
        if key == "zones":
            if len(value) != 4 or sorted(value) != value:
                raise SettingError("zones: потрібно 4 межі у порядку зростання")
    elif t == "string_list":
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise SettingError(f"{key}: очікується список рядків")
    elif t == "string":
        if not isinstance(value, str):
            raise SettingError(f"{key}: очікується рядок")
    elif t == "choice":
        if value not in defaults[key]["choices"]:
            raise SettingError(f"{key}: допустимі значення {defaults[key]['choices']}")
    elif t == "number_map":
        if not isinstance(value, dict):
            raise SettingError(f"{key}: очікується словник")
        for k, v in value.items():
            if v is not None:
                _num(v, key)
                if v <= 0:
                    raise SettingError(f"{key}[{k}]: значення має бути > 0")
    elif t == "pairs":
        if not isinstance(value, list) or not value:
            raise SettingError(f"{key}: очікується список пар")
        for p in value:
            if not isinstance(p, list) or len(p) != 2:
                raise SettingError(f"{key}: кожен елемент — пара [x, y]")
            _num(p[0], key)
            _num(p[1], key)
            if p[1] <= 0:
                raise SettingError(f"{key}: ефективність має бути > 0")
    return value


def set_setting(db: Session, key: str, value) -> tuple[object, object]:
    validate(key, value)
    old = get_settings(db).get(key)
    row = db.get(Setting, key)
    if row is None:
        db.add(Setting(key=key, value=json.dumps(value, ensure_ascii=False)))
    else:
        row.value = json.dumps(value, ensure_ascii=False)
    return old, value
