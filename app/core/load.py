"""Номінальний розподіл навантаження по днях і завантаженість U (етап 1).

На етапі 1 залишок годин задачі розподіляється у її вікні [старт; дедлайн]
пропорційно денній ємності людини. На етапі 2 це замінить повноцінний
планувальник із чергою, пріоритетами та залежностями.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Callable

from .calendar import fmt, is_workday

ZONE_LABELS = {
    "reserve": "є резерв",
    "normal": "норма",
    "edge": "межа",
    "over": "перевантаження",
    "critical": "критично",
    "unavailable": "недоступний",
    "idle": "без задач",
}

MAX_WINDOW_DAYS = 366


@dataclass
class TaskForLoad:
    id: int
    title: str
    assignee_id: int
    remaining: float | None  # None = немає оцінки
    start: date | None
    deadline: date | None


@dataclass
class TaskAllocation:
    task_id: int
    window_start: date | None = None
    window_end: date | None = None
    hours: dict[date, float] = field(default_factory=dict)
    flags: list[str] = field(default_factory=list)


def zone(u: float | None, thresholds: list[float], has_capacity: bool = True, has_load: bool = True) -> str:
    """Зони: <t0 резерв; t0–t1 норма; t1–t2 межа; t2–t3 перевантаження; >t3 критично.

    Межі включаються у нижчу зону: 85% — ще «норма», 100% — ще «межа».
    """
    if not has_capacity:
        return "unavailable" if has_load else "idle"
    if u is None:
        return "unavailable"
    t0, t1, t2, t3 = thresholds
    if u < t0:
        return "reserve"
    if u <= t1:
        return "normal"
    if u <= t2:
        return "edge"
    if u <= t3:
        return "over"
    return "critical"


def utilization(load: float, capacity: float) -> float | None:
    """U = навантаження / ємність. Якщо ємність 0 — None («недоступний»), без ділення на нуль."""
    if capacity <= 1e-9:
        return None
    return load / capacity


def allocate_task(
    t: TaskForLoad,
    today: date,
    cap: Callable[[date], float],
    nominal_daily: float,
    holidays: set[date] | frozenset[date],
    weekend_days: list[int],
) -> TaskAllocation:
    """Розподіл залишку однієї задачі по днях пропорційно ємності C_d."""
    a = TaskAllocation(task_id=t.id)
    if t.remaining is None:
        a.flags.append("немає оцінки")
        return a
    if t.remaining <= 0:
        return a

    start = max(t.start or today, today)
    if t.deadline is not None and t.deadline < today:
        # Прострочена задача: увесь залишок — на найближчий день, коли людина може працювати.
        a.flags.append("дедлайн минув")
        for i in range(60):
            if cap(start + timedelta(days=i)) > 0:
                start = start + timedelta(days=i)
                break
        end = start
    elif t.deadline is not None:
        end = t.deadline
        if end < start:
            a.flags.append("старт пізніше дедлайну")
            end = start
    else:
        # Без дедлайну: стільки робочих днів, скільки потрібно при номінальній денній ємності.
        need = max(1, math.ceil(t.remaining / nominal_daily)) if nominal_daily > 0 else 1
        end, counted, d = start, 0, start
        for _ in range(MAX_WINDOW_DAYS):
            if is_workday(d, holidays, weekend_days):
                counted += 1
                end = d
                if counted >= need:
                    break
            d += timedelta(days=1)
        a.flags.append("без дедлайну")

    days = [start + timedelta(days=i) for i in range((end - start).days + 1)][:MAX_WINDOW_DAYS]
    a.window_start, a.window_end = days[0], days[-1]

    caps = {d: cap(d) for d in days}
    total = sum(caps.values())
    if total > 1e-9:
        for d, c in caps.items():
            if c > 0:
                a.hours[d] = t.remaining * c / total
        if t.remaining > total + 1e-9:
            a.flags.append("не вміщується у вікно")
    else:
        work = [d for d in days if is_workday(d, holidays, weekend_days)] or [days[0]]
        a.flags.append("немає ємності у вікні")
        for d in work:
            a.hours[d] = t.remaining / len(work)
    return a


def explain_u(load: float, capacity: float, u: float | None) -> dict:
    if u is None:
        return {
            "formula": f"U = {fmt(load)} / 0 → недоступний (ємність 0)",
            "inputs": {"навантаження, год": round(load, 2), "ємність, год": 0},
        }
    return {
        "formula": f"U = {fmt(load)} / {fmt(capacity)} = {u * 100:.0f}%",
        "inputs": {"навантаження, год": round(load, 2), "ємність, год": round(capacity, 2)},
    }
