"""Аналітика та звіти. Лише з реальних даних БД; при малій вибірці — позначка."""
from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.core.coefficients import base_estimate
from app.db.models import Department, Engineer, LoadSnapshot, Project, Task
from app.services.loadcalc import compute_load, task_remaining

MIN_SAMPLE = 5
OPEN = lambda t: t.status not in ("done", "cancelled")  # noqa: E731


def _monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def compute(db: Session, settings: dict, period_days: int = 30, today: date | None = None,
            load: dict | None = None) -> dict:
    today = today or date.today()
    p_from = today - timedelta(days=period_days - 1)
    prev_from = p_from - timedelta(days=period_days)
    tasks = db.query(Task).all()
    engs = {e.id: e for e in db.query(Engineer).all()}
    depts = db.query(Department).order_by(Department.id).all()
    projects = {p.id: p for p in db.query(Project).all()}
    load = load or compute_load(db, settings, today=today)
    lw = {e["id"]: e["horizons"]["week"] for e in load["engineers"]}
    mode = settings["base_estimate"]

    done = [t for t in tasks if t.status == "done" and t.completed_at]
    in_period = [t for t in done if p_from <= t.completed_at <= today]
    in_prev = [t for t in done if prev_from <= t.completed_at < p_from]

    def on_time(ts):
        dl = [t for t in ts if t.deadline]
        return (sum(1 for t in dl if t.completed_at <= t.deadline) / len(dl), len(dl)) if dl else (None, 0)

    def cycle(ts):
        xs = [(t.completed_at - t.start_date).days + 1 for t in ts if t.start_date and t.completed_at >= t.start_date]
        return (statistics.mean(xs), len(xs)) if xs else (None, 0)

    ot, ot_n = on_time(in_period)
    ot_prev, _ = on_time(in_prev)
    cy, cy_n = cycle(in_period)
    cy_prev, _ = cycle(in_prev)
    actual = sum(t.actual_hours or 0 for t in in_period)
    rework = sum(t.rework_hours or 0 for t in in_period)

    # ---- точність оцінок: факт / база (по задачах, завершених коли-небудь) ----
    ratios = []
    for t in done:
        b = base_estimate(t.est_opt, t.est_real, t.est_pess, mode)
        if b and t.actual_hours:
            ratios.append((t, t.actual_hours / b))

    def group(key):
        g = defaultdict(list)
        for t, r in ratios:
            g[key(t)].append(r)
        return [{"key": k, "median": round(statistics.median(v), 2), "n": len(v), "calibrated": len(v) >= MIN_SAMPLE}
                for k, v in sorted(g.items(), key=lambda kv: -len(kv[1]))]

    acc_all = round(statistics.median([r for _, r in ratios]), 2) if ratios else None

    # ---- динаміка по тижнях (12 тижнів) ----
    weeks = [_monday(today) - timedelta(weeks=i) for i in range(11, -1, -1)]
    created_w = defaultdict(int)
    done_w = defaultdict(int)
    for t in tasks:
        if t.created_at:
            created_w[_monday(t.created_at.date())] += 1
        if t.status == "done" and t.completed_at:
            done_w[_monday(t.completed_at)] += 1
    trend = [{"week": w.isoformat(), "created": created_w.get(w, 0), "done": done_w.get(w, 0)} for w in weeks]

    # ---- активність поточного тижня по днях ----
    mon = _monday(today)
    days = []
    for i in range(7):
        d = mon + timedelta(days=i)
        days.append({
            "date": d.isoformat(),
            "created": sum(1 for t in tasks if t.created_at and t.created_at.date() == d),
            "done": sum(1 for t in done if t.completed_at == d),
            # дедлайн цього дня, а задача на той момент не виконана (і день уже настав)
            "overdue": sum(1 for t in tasks if t.deadline == d and d <= today and t.status != "cancelled"
                           and (t.status != "done" or (t.completed_at and t.completed_at > d))),
            "future": d > today,
        })

    # ---- відділи ----
    weeks4 = today - timedelta(days=27)
    dept_rows = []
    for dpt in depts + [None]:
        did = dpt.id if dpt else None
        people = [e for e in engs.values() if e.department_id == did and e.active]
        if dpt is None and not people:
            continue
        pids = {e.id for e in people}
        dt = [t for t in tasks if t.assignee_id in pids]
        open_ = [t for t in dt if OPEN(t)]
        rem = sum(task_remaining(t, settings) or 0 for t in open_)
        cap = sum(lw[i]["capacity"] for i in pids if i in lw)
        ld = sum(lw[i]["load"] for i in pids if i in lw)
        d_done = [t for t in dt if t.status == "done" and t.completed_at and t.completed_at >= weeks4]
        dot, dot_n = on_time([t for t in dt if t.status == "done" and t.completed_at])
        dept_rows.append({
            "id": did, "name": dpt.name if dpt else "Без відділу", "icon": dpt.icon if dpt else "❔",
            "color": dpt.color if dpt else "#8a9bb5", "head_id": dpt.head_id if dpt else None,
            "budget": dpt.budget if dpt else 0, "description": dpt.description if dpt else "",
            "people": len(people), "people_ids": sorted(pids), "open_tasks": len(open_),
            "overdue": sum(1 for t in open_ if t.deadline and t.deadline < today),
            "remaining_hours": round(rem, 1), "week_capacity": round(cap, 1), "week_load": round(ld, 1),
            "u_week": round(ld / cap, 4) if cap > 0 else None,
            "done_per_week": round(len(d_done) / 4, 2),
            "weeks_to_clear": round(rem / cap, 1) if cap > 0 else None,
            "on_time": dot, "on_time_n": dot_n,
        })

    # ---- години по проєктах ----
    proj_hours = []
    for pid, p in projects.items():
        pt = [t for t in tasks if t.project_id == pid and t.status != "cancelled"]
        proj_hours.append({"id": pid, "name": p.name, "color": p.color,
                           "actual": round(sum(t.actual_hours or 0 for t in pt), 1),
                           "remaining": round(sum(task_remaining(t, settings) or 0 for t in pt if OPEN(t)), 1)})

    # ---- тренд завантаження зі щоденних знімків ----
    snaps = db.query(LoadSnapshot).filter(LoadSnapshot.horizon == "week").order_by(LoadSnapshot.snap_date).all()
    by_day = defaultdict(lambda: [0.0, 0.0])
    for s in snaps:
        by_day[s.snap_date][0] += s.load
        by_day[s.snap_date][1] += s.capacity
    load_trend = [{"date": d.isoformat(), "u": round(l / c, 4) if c else None} for d, (l, c) in sorted(by_day.items())][-60:]

    cap_w = sum(h["capacity"] for h in lw.values())
    ld_w = sum(h["load"] for h in lw.values())
    open_all = [t for t in tasks if OPEN(t)]
    return {
        "today": today.isoformat(), "period_days": period_days, "period_from": p_from.isoformat(),
        "kpi": {
            "done": len(in_period), "done_prev": len(in_prev),
            "on_time": ot, "on_time_n": ot_n, "on_time_prev": ot_prev,
            "cycle_days": round(cy, 1) if cy is not None else None, "cycle_n": cy_n,
            "cycle_prev": round(cy_prev, 1) if cy_prev is not None else None,
            "actual_hours": round(actual, 1), "rework_hours": round(rework, 1),
            "rework_share": round(rework / actual, 4) if actual else None,
            "estimate_ratio": acc_all, "estimate_n": len(ratios),
            "team_u_week": round(ld_w / cap_w, 4) if cap_w else None,
            "overdue_open": sum(1 for t in open_all if t.deadline and t.deadline < today),
            "active_projects": sum(1 for p in projects.values() if p.status == "active"),
            "projects_total": len(projects),
        },
        "estimate_by_type": group(lambda t: t.task_type or "без типу"),
        "estimate_by_engineer": [dict(r, key=engs[r["key"]].name if r["key"] in engs else "—")
                                 for r in group(lambda t: t.assignee_id)],
        "min_sample": MIN_SAMPLE,
        "trend": trend, "week_days": days, "departments": dept_rows, "project_hours": proj_hours,
        "load_trend": load_trend,
        "formulas": {
            "on_time": "частка завершених за період задач із дедлайном, де дата завершення ≤ дедлайну",
            "cycle": "середня кількість календарних днів від старту до завершення (включно)",
            "estimate_ratio": "медіана (фактичні години / базова оцінка) по завершених задачах; >1 = недооцінюємо",
            "weeks_to_clear": "залишок годин відкритих задач відділу / ємність відділу за тиждень",
            "rework_share": "години переробок / фактичні години задач, завершених за період",
        },
    }
