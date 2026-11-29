"""Збирає дані з БД і рахує ємність/навантаження/U для всіх інженерів."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.core.calendar import Absence, EngineerCalendar, Meeting, capacity_series, day_capacity, fmt
from app.core.coefficients import base_estimate
from app.core.load import (
    ZONE_LABELS, TaskForLoad, allocate_task, explain_u, utilization, zone,
)
from app.db.models import Engineer, Holiday, Task

HORIZON_LABELS = {"today": "Сьогодні", "week": "Тиждень", "two_weeks": "2 тижні", "month": "Місяць"}


def build_calendar(e: Engineer) -> EngineerCalendar:
    return EngineerCalendar(
        id=e.id, name=e.name, hours_per_day=e.hours_per_day, focus=e.focus,
        absences=[Absence(a.date_from, a.date_to, a.hours_per_day, a.kind) for a in e.absences],
        meetings=[
            Meeting(frozenset(int(x) for x in m.weekdays.split(",") if x.strip() != ""), m.hours,
                    m.valid_from, m.valid_to, m.title)
            for m in e.meetings
        ],
    )


def task_remaining(t: Task, settings: dict) -> float | None:
    """Залишок годин: явно вказаний, інакше базова оцінка мінус фактичні години."""
    if t.remaining_hours is not None:
        return max(0.0, t.remaining_hours)
    base = base_estimate(t.est_opt, t.est_real, t.est_pess, settings["base_estimate"])
    if base is None:
        return None
    return max(0.0, base - (t.actual_hours or 0))


def holidays_set(db: Session) -> frozenset[date]:
    return frozenset(h.date for h in db.query(Holiday).all())


def compute_load(db: Session, settings: dict, today: date | None = None,
                 engineer_ids: set[int] | None = None) -> dict:
    today = today or date.today()
    holidays = holidays_set(db)
    weekend = list(settings["weekend_days"])
    thresholds = list(settings["zones"])
    horizons = dict(settings["horizons"])
    heat_days = int(settings["heatmap_days"])
    span = max([heat_days, *horizons.values()])
    counted = set(settings["counted_statuses"])
    active_st = set(settings["active_statuses"])

    engineers = db.query(Engineer).filter(Engineer.active.is_(True)).order_by(Engineer.id).all()
    if engineer_ids is not None:
        engineers = [e for e in engineers if e.id in engineer_ids]
    tasks = db.query(Task).all()

    caps_by_eng: dict[int, dict[date, object]] = {}
    cals: dict[int, EngineerCalendar] = {}
    for e in engineers:
        cal = build_calendar(e)
        cals[e.id] = cal
        caps_by_eng[e.id] = {c.date: c for c in capacity_series(cal, today, span, holidays, weekend)}

    load_by_eng: dict[int, dict[date, float]] = defaultdict(lambda: defaultdict(float))
    tasks_by_eng_day: dict[int, dict[date, list]] = defaultdict(lambda: defaultdict(list))
    task_info: dict[int, dict] = {}
    unassigned, no_estimate = [], []

    for t in tasks:
        if t.status not in counted:
            continue
        rem = task_remaining(t, settings)
        if t.assignee_id is None:
            unassigned.append({"id": t.id, "title": t.title, "remaining": rem, "deadline": iso(t.deadline)})
            continue
        if t.assignee_id not in cals:
            continue
        cal = cals[t.assignee_id]
        cache = caps_by_eng[t.assignee_id]

        def cap(d: date, _cal=cal, _cache=cache) -> float:
            c = _cache.get(d)
            if c is None:
                c = day_capacity(_cal, d, holidays, weekend)
                _cache[d] = c
            return c.value

        alloc = allocate_task(
            TaskForLoad(t.id, t.title, t.assignee_id, rem, t.start_date, t.deadline),
            today, cap, cal.hours_per_day * cal.focus, holidays, weekend,
        )
        task_info[t.id] = {
            "flags": alloc.flags, "window_start": iso(alloc.window_start), "window_end": iso(alloc.window_end),
            "remaining": rem,
        }
        if rem is None:
            no_estimate.append({"id": t.id, "title": t.title, "assignee_id": t.assignee_id})
        for d, h in alloc.hours.items():
            load_by_eng[t.assignee_id][d] += h
            tasks_by_eng_day[t.assignee_id][d].append({"id": t.id, "title": t.title, "hours": round(h, 2)})

    day_list = [today + timedelta(days=i) for i in range(heat_days)]
    out_eng = []
    for e in engineers:
        caps = caps_by_eng[e.id]
        loads = load_by_eng[e.id]
        days_out = []
        for d in day_list:
            c = caps[d]
            ld = loads.get(d, 0.0)
            u = utilization(ld, c.value)
            days_out.append({
                "date": d.isoformat(), "capacity": round(c.value, 2), "load": round(ld, 2),
                "u": None if u is None else round(u, 4),
                "zone": zone(u, thresholds, c.value > 1e-9, ld > 1e-9),
                "reason": c.reason,
                "explain": {"capacity": c.explain(), "u": explain_u(ld, c.value, u)},
                "tasks": tasks_by_eng_day[e.id].get(d, []),
            })

        hz_out = {}
        for key, n in horizons.items():
            ds = [today + timedelta(days=i) for i in range(int(n))]
            cap_sum = sum(caps[d].value for d in ds)
            ld_sum = sum(loads.get(d, 0.0) for d in ds)
            u = utilization(ld_sum, cap_sum)
            peak = None
            for d in ds:
                du = utilization(loads.get(d, 0.0), caps[d].value)
                if du is not None and (peak is None or du > peak["u"]):
                    peak = {"date": d.isoformat(), "u": round(du, 4)}
            hz_out[key] = {
                "label": HORIZON_LABELS.get(key, key), "days": int(n),
                "capacity": round(cap_sum, 2), "load": round(ld_sum, 2),
                "u": None if u is None else round(u, 4),
                "zone": zone(u, thresholds, cap_sum > 1e-9, ld_sum > 1e-9),
                "peak": peak,
                "explain": {
                    **explain_u(ld_sum, cap_sum, u),
                    "note": f"Ємність = сума C_d за {n} дн.; навантаження = години задач, розподілені на ці дні.",
                },
            }

        # Скільки робочих днів поспіль від сьогодні U > 100% (індикатор планування, не оцінка людини).
        streak = 0
        for d in sorted(caps):
            c = caps[d]
            if c.value <= 1e-9:
                # День без ємності не перериває серію; якщо на нього все ж лягли години — це перевантаження.
                if loads.get(d, 0.0) > 1e-9:
                    streak += 1
                continue
            u = utilization(loads.get(d, 0.0), c.value)
            if u is not None and u > 1.0 + 1e-9:
                streak += 1
            else:
                break

        active = [t for t in tasks if t.assignee_id == e.id and t.status in active_st]
        wip = e.wip_limit or int(settings["default_wip_limit"])
        warnings = []
        if len(active) > wip:
            warnings.append(f"WIP: {len(active)} активних задач при ліміті {wip}")
        if streak >= 3:
            warnings.append(f"Перевантаження {streak} робочих днів поспіль")
        for t in tasks:
            info = task_info.get(t.id)
            if t.assignee_id == e.id and info:
                for f in info["flags"]:
                    if f in ("дедлайн минув", "не вміщується у вікно", "немає ємності у вікні", "немає оцінки"):
                        warnings.append(f"«{t.title}»: {f}")

        out_eng.append({
            "id": e.id, "name": e.name, "role_title": e.role_title,
            "hours_per_day": e.hours_per_day, "focus": e.focus,
            "wip_limit": wip, "active_tasks": len(active),
            "days": days_out, "horizons": hz_out, "overload_streak_days": streak,
            "warnings": warnings,
        })

    return {
        "today": today.isoformat(),
        "days": [d.isoformat() for d in day_list],
        "zones": thresholds,
        "zone_labels": ZONE_LABELS,
        "engineers": out_eng,
        "tasks": task_info,
        "unassigned": unassigned,
        "no_estimate": no_estimate,
        "method": (
            "Етап 1: залишок годин задачі розподіляється в її вікні [старт; дедлайн] пропорційно "
            "денній ємності. Черга, пріоритети й залежності враховуються з етапу 2."
        ),
    }


def iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


__all__ = ["compute_load", "task_remaining", "build_calendar", "fmt"]
