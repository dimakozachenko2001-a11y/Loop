"""Оновлення старої бази: нові колонки додаються, дані зберігаються."""
import sqlite3

from app.db.migrate import missing_columns, upgrade
from app.db.session import make_engine


def test_upgrade_adds_columns_and_keeps_data(tmp_path):
    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE engineers (id INTEGER PRIMARY KEY, name VARCHAR(128), role_title VARCHAR(128), "
                "hours_per_day FLOAT, focus FLOAT, hourly_rate FLOAT, overtime_mult FLOAT, wip_limit INTEGER, active BOOLEAN)")
    con.execute("INSERT INTO engineers VALUES (1, 'Тест', '', 8, 0.8, 100, 1.5, 3, 1)")
    con.commit()
    con.close()
    eng = make_engine(db)
    assert any(c.name == "department_id" for _, c in missing_columns(eng))
    called = []
    done = upgrade(eng, before_change=lambda: called.append(1))
    assert "engineers.department_id" in done and called == [1]
    assert not [x for x in missing_columns(eng) if x[0] == "engineers"]
    con = sqlite3.connect(db)
    assert con.execute("SELECT name, department_id FROM engineers").fetchone() == ("Тест", None)
    assert upgrade(eng) == []   # повторний запуск нічого не робить
