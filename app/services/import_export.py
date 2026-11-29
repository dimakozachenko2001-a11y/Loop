"""Імпорт/експорт задач та інженерів у CSV і XLSX.

Заголовки українською; при імпорті приймаються і українські назви, і технічні ключі.
Імпорт атомарний: якщо хоч один рядок з помилкою — нічого не зберігається, повертається звіт.
"""
from __future__ import annotations

import csv
import io
from datetime import date, datetime

from openpyxl import Workbook, load_workbook
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.graph import find_cycle
from app.db.models import Engineer, EngineerSkill, Project, Skill, Task, TaskDependency, TaskSkill
from app.schemas import EngineerIn, TaskIn

TASK_COLUMNS = [
    ("id", "ID"), ("title", "Назва"), ("project", "Проєкт"), ("task_type", "Тип"),
    ("est_opt", "Оцінка оптимістична"), ("est_real", "Оцінка реальна"), ("est_pess", "Оцінка песимістична"),
    ("priority", "Пріоритет"), ("start_date", "Старт"), ("deadline", "Дедлайн"),
    ("assignee", "Виконавець"), ("backup", "Резервний виконавець"),
    ("delay_cost_per_day", "Вартість дня затримки"), ("complexity", "Складність"), ("novelty", "Новизна"),
    ("clarity", "Чіткість вимог"), ("status", "Статус"), ("remaining_hours", "Залишок год"),
    ("actual_hours", "Фактичні год"), ("rework_hours", "Переробки год"),
    ("skills", "Навички (назва:рівень; …)"), ("depends_on", "Залежить від (ID; …)"),
]
ENGINEER_COLUMNS = [
    ("id", "ID"), ("name", "Ім'я"), ("role_title", "Роль"), ("hours_per_day", "Год на день"),
    ("focus", "Фокус"), ("hourly_rate", "Вартість години"), ("overtime_mult", "Множник понаднормових"),
    ("wip_limit", "WIP-ліміт"), ("active", "Активний"),
]
SKILL_PREFIX = "Навичка: "


class ImportError_(ValueError):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors))
        self.errors = errors


# ---------------- експорт ----------------
def _cell(v):
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    return v


def export_rows(db: Session, entity: str, manager: bool) -> tuple[list[str], list[list]]:
    if entity == "tasks":
        projects = {p.id: p.name for p in db.query(Project).all()}
        engs = {e.id: e.name for e in db.query(Engineer).all()}
        skills = {s.id: s.name for s in db.query(Skill).all()}
        cols = [c for c in TASK_COLUMNS if manager or c[0] != "delay_cost_per_day"]
        rows = []
        for t in db.query(Task).order_by(Task.id).all():
            vals = {
                "id": t.id, "title": t.title, "project": projects.get(t.project_id, ""), "task_type": t.task_type,
                "est_opt": t.est_opt, "est_real": t.est_real, "est_pess": t.est_pess, "priority": t.priority,
                "start_date": t.start_date, "deadline": t.deadline,
                "assignee": engs.get(t.assignee_id, ""), "backup": engs.get(t.backup_id, ""),
                "delay_cost_per_day": t.delay_cost_per_day, "complexity": t.complexity, "novelty": t.novelty,
                "clarity": t.clarity, "status": t.status, "remaining_hours": t.remaining_hours,
                "actual_hours": t.actual_hours, "rework_hours": t.rework_hours,
                "skills": "; ".join(f"{skills.get(s.skill_id, s.skill_id)}:{s.min_level}" for s in t.skills),
                "depends_on": "; ".join(str(d.depends_on_id) for d in t.dependencies),
            }
            rows.append([_cell(vals[k]) for k, _ in cols])
        return [label for _, label in cols], rows

    if entity == "engineers":
        if not manager:
            raise PermissionError("Експорт інженерів доступний лише керівнику")
        skills = db.query(Skill).order_by(Skill.name).all()
        header = [label for _, label in ENGINEER_COLUMNS] + [SKILL_PREFIX + s.name for s in skills]
        rows = []
        for e in db.query(Engineer).order_by(Engineer.id).all():
            lv = {es.skill_id: es.level for es in e.skills}
            rows.append([getattr(e, k) for k, _ in ENGINEER_COLUMNS] + [lv.get(s.id, 0) for s in skills])
        return header, rows
    raise ValueError("Невідома сутність")


def to_csv(header: list[str], rows: list[list]) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow(header)
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
    return ("﻿" + buf.getvalue()).encode("utf-8")  # BOM — щоб Excel правильно відкрив кирилицю


def to_xlsx(header: list[str], rows: list[list], title: str) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = title[:31]
    ws.append(header)
    for r in rows:
        ws.append(r)
    for col in ws.columns:
        width = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(50, max(10, width + 2))
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


# ---------------- імпорт ----------------
def read_table(content: bytes, filename: str) -> list[dict]:
    if filename.lower().endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        it = ws.iter_rows(values_only=True)
        header = [str(h).strip() if h is not None else "" for h in next(it, [])]
        return [dict(zip(header, r)) for r in it if any(v not in (None, "") for v in r)]
    text = content.decode("utf-8-sig")
    sample = text[:2000]
    delim = ";" if sample.count(";") >= sample.count(",") else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delim)
    return [{(k or "").strip(): v for k, v in row.items()} for row in reader]


def _norm(row: dict, columns: list[tuple[str, str]]) -> dict:
    label_to_key = {label: key for key, label in columns}
    out = {}
    for k, v in row.items():
        key = label_to_key.get(k, k)
        if isinstance(v, str):
            v = v.strip()
            if v == "":
                v = None
        if isinstance(v, datetime):
            v = v.date()
        out[key] = v
    return out


def _num(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return v
    return float(str(v).replace(",", "."))


def import_tasks(db: Session, rows: list[dict]) -> dict:
    projects = {p.name: p for p in db.query(Project).all()}
    engs = {e.name: e.id for e in db.query(Engineer).all()}
    skills = {s.name: s.id for s in db.query(Skill).all()}
    errors, prepared = [], []
    for i, raw in enumerate(rows, start=2):
        r = _norm(raw, TASK_COLUMNS)
        try:
            pname = r.get("project")
            if pname and pname not in projects:
                p = Project(name=pname)
                db.add(p)
                db.flush()
                projects[pname] = p
            sk = []
            for part in str(r.get("skills") or "").split(";"):
                if not part.strip():
                    continue
                name, _, lvl = part.rpartition(":")
                name = name.strip()
                if name not in skills:
                    s = Skill(name=name)
                    db.add(s)
                    db.flush()
                    skills[name] = s.id
                sk.append({"skill_id": skills[name], "min_level": int(_num(lvl))})
            for who in ("assignee", "backup"):
                if r.get(who) and r[who] not in engs:
                    raise ValueError(f"невідомий інженер «{r[who]}»")
            data = TaskIn(
                title=r.get("title") or "",
                project_id=projects[pname].id if pname else None,
                task_type=r.get("task_type") or "",
                est_opt=_num(r.get("est_opt")), est_real=_num(r.get("est_real")), est_pess=_num(r.get("est_pess")),
                priority=int(_num(r.get("priority")) or 3),
                start_date=r.get("start_date"), deadline=r.get("deadline"),
                assignee_id=engs.get(r.get("assignee")), backup_id=engs.get(r.get("backup")),
                delay_cost_per_day=_num(r.get("delay_cost_per_day")) or 0,
                complexity=int(_num(r.get("complexity")) or 3), novelty=int(_num(r.get("novelty")) or 1),
                clarity=int(_num(r.get("clarity")) or 4), status=r.get("status") or "planned",
                remaining_hours=_num(r.get("remaining_hours")),
                actual_hours=_num(r.get("actual_hours")) or 0, rework_hours=_num(r.get("rework_hours")) or 0,
                skills=sk,
            )
            deps = [int(_num(x)) for x in str(r.get("depends_on") or "").split(";") if x.strip()]
            prepared.append((i, int(_num(r["id"])) if r.get("id") is not None else None, data, deps))
        except (ValidationError, ValueError, TypeError) as e:
            errors.append(f"рядок {i}: {e}")
    if errors:
        db.rollback()
        raise ImportError_(errors)

    created = updated = 0
    id_map, objs = {}, []
    for i, tid, data, _ in prepared:
        t = db.get(Task, tid) if tid else None
        if t is None:
            t = Task(title=data.title)
            db.add(t)
            created += 1
        else:
            updated += 1
        for k, v in data.model_dump(exclude={"skills", "depends_on"}).items():
            setattr(t, k, v)
        t.skills = [TaskSkill(skill_id=s.skill_id, min_level=s.min_level) for s in data.skills]
        if t.status == "done":
            t.completed_at = t.completed_at or date.today()
            t.remaining_hours = 0
        else:
            t.completed_at = None
        db.flush()
        objs.append(t)
        if tid:
            id_map[tid] = t.id
    for (i, tid, _, deps), t in zip(prepared, objs):
        resolved = []
        for d in deps:
            target = id_map.get(d, d)
            if not db.get(Task, target):
                errors.append(f"рядок {i}: залежність #{d} не знайдено")
            resolved.append(target)
        t.dependencies = [TaskDependency(depends_on_id=d) for d in sorted(set(resolved)) if d != t.id]
    db.flush()
    edges: dict[int, set[int]] = {}
    for d in db.query(TaskDependency).all():
        edges.setdefault(d.task_id, set()).add(d.depends_on_id)
    cyc = find_cycle(edges)
    if cyc:
        errors.append("циклічна залежність: " + " → ".join(f"#{x}" for x in cyc))
    if errors:
        db.rollback()
        raise ImportError_(errors)
    db.commit()
    return {"created": created, "updated": updated}


def import_engineers(db: Session, rows: list[dict]) -> dict:
    skills = {s.name: s.id for s in db.query(Skill).all()}
    errors, created, updated = [], 0, 0
    for i, raw in enumerate(rows, start=2):
        r = _norm(raw, ENGINEER_COLUMNS)
        try:
            active = r.get("active")
            if isinstance(active, str):
                active = active.lower() not in ("0", "false", "ні", "no")
            data = EngineerIn(
                name=r.get("name") or "", role_title=r.get("role_title") or "",
                hours_per_day=_num(r.get("hours_per_day")) or 8,
                focus=_num(r.get("focus")) if r.get("focus") is not None else 0.8,
                hourly_rate=_num(r.get("hourly_rate")) or 0, overtime_mult=_num(r.get("overtime_mult")) or 1.5,
                wip_limit=int(_num(r["wip_limit"])) if r.get("wip_limit") is not None else None,
                active=True if active is None else bool(active),
            )
        except (ValidationError, ValueError, TypeError) as e:
            errors.append(f"рядок {i}: {e}")
            continue
        e = db.get(Engineer, int(_num(r["id"]))) if r.get("id") is not None else None
        if e is None:
            e = db.query(Engineer).filter(Engineer.name == data.name).first()
        if e is None:
            e = Engineer(name=data.name)
            db.add(e)
            created += 1
        else:
            updated += 1
        for k, v in data.model_dump(exclude={"login", "password"}).items():
            setattr(e, k, v)
        db.flush()
        levels = {k[len(SKILL_PREFIX):]: v for k, v in r.items() if k.startswith(SKILL_PREFIX)}
        cur = {s.skill_id: s for s in e.skills}
        for name, lvl in levels.items():
            if lvl is None:
                continue
            lvl = int(_num(lvl))
            if not 0 <= lvl <= 5:
                errors.append(f"рядок {i}: рівень «{name}» має бути 0–5")
                continue
            if name not in skills:
                s = Skill(name=name)
                db.add(s)
                db.flush()
                skills[name] = s.id
            sid = skills[name]
            if sid in cur:
                cur[sid].level = lvl
            else:
                e.skills.append(EngineerSkill(engineer_id=e.id, skill_id=sid, level=lvl))
    if errors:
        db.rollback()
        raise ImportError_(errors)
    db.commit()
    return {"created": created, "updated": updated}
