"""Робочий календар і щоденна ємність інженера.

Чисті функції без доступу до БД — усі вхідні дані передаються явно.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Iterable


@dataclass(frozen=True)
class Absence:
    date_from: date
    date_to: date
    hours_per_day: float | None = None  # None = відсутній увесь день
    kind: str = "відсутність"


@dataclass(frozen=True)
class Meeting:
    weekdays: frozenset[int]  # 0 = пн … 6 = нд
    hours: float
    valid_from: date | None = None
    valid_to: date | None = None
    title: str = "нарада"

    def happens_on(self, d: date) -> bool:
        if d.weekday() not in self.weekdays:
            return False
        if self.valid_from and d < self.valid_from:
            return False
        if self.valid_to and d > self.valid_to:
            return False
        return True


@dataclass
class EngineerCalendar:
    id: int
    name: str
    hours_per_day: float
    focus: float
    absences: list[Absence] = field(default_factory=list)
    meetings: list[Meeting] = field(default_factory=list)


@dataclass
class DayCapacity:
    date: date
    value: float          # доступна ємність, год
    working: bool         # чи є це робочим днем для людини
    reason: str           # "", "вихідний", "свято", "відпустка" …
    base: float           # год_на_день
    focus: float
    meetings: float       # віднято за наради
    absence: float        # віднято за часткову відсутність

    def explain(self) -> dict:
        if not self.working:
            return {
                "formula": f"C = 0 ({self.reason})",
                "inputs": {"дата": self.date.isoformat(), "причина": self.reason},
            }
        raw = self.base * self.focus - self.meetings - self.absence
        clipped = " (обрізано до 0)" if raw < 0 else ""
        return {
            "formula": (
                f"C = {fmt(self.base)} × {fmt(self.focus)} − {fmt(self.meetings)} (наради)"
                f" − {fmt(self.absence)} (відсутність) = {fmt(self.value)}{clipped}"
            ),
            "inputs": {
                "дата": self.date.isoformat(),
                "год_на_день": self.base,
                "фокус": self.focus,
                "наради, год": self.meetings,
                "часткова відсутність, год": self.absence,
            },
        }


def fmt(x: float) -> str:
    s = f"{x:.2f}".rstrip("0").rstrip(".")
    return s if s not in ("-0", "") else "0"


def daterange(start: date, days: int) -> list[date]:
    return [start + timedelta(days=i) for i in range(days)]


def day_capacity(
    eng: EngineerCalendar,
    d: date,
    holidays: set[date] | frozenset[date],
    weekend_days: Iterable[int],
) -> DayCapacity:
    """C_d = max(0, год_на_день × фокус − наради − часткова_відсутність).

    У вихідні, свята та дні повної відсутності C_d = 0, і наради в такі дні
    не віднімаються (щоб не рахувати двічі).
    """
    common = dict(date=d, base=eng.hours_per_day, focus=eng.focus)
    if d.weekday() in set(weekend_days):
        return DayCapacity(value=0.0, working=False, reason="вихідний", meetings=0, absence=0, **common)
    if d in holidays:
        return DayCapacity(value=0.0, working=False, reason="свято", meetings=0, absence=0, **common)

    partial = 0.0
    for a in eng.absences:
        if a.date_from <= d <= a.date_to:
            if a.hours_per_day is None:
                return DayCapacity(value=0.0, working=False, reason=a.kind, meetings=0, absence=0, **common)
            partial += a.hours_per_day

    meetings = sum(m.hours for m in eng.meetings if m.happens_on(d))
    value = max(0.0, eng.hours_per_day * eng.focus - meetings - partial)
    return DayCapacity(value=value, working=True, reason="", meetings=meetings, absence=partial, **common)


def capacity_series(
    eng: EngineerCalendar,
    start: date,
    days: int,
    holidays: set[date] | frozenset[date],
    weekend_days: Iterable[int],
) -> list[DayCapacity]:
    wd = list(weekend_days)
    return [day_capacity(eng, d, holidays, wd) for d in daterange(start, days)]


def is_workday(d: date, holidays: set[date] | frozenset[date], weekend_days: Iterable[int]) -> bool:
    return d.weekday() not in set(weekend_days) and d not in holidays
