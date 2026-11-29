"""Ємність C_d. Усі очікувані значення пораховано вручну в коментарях."""
from datetime import date

from app.core.calendar import Absence, EngineerCalendar, Meeting, capacity_series, day_capacity

MON = date(2026, 11, 30)  # понеділок
SAT = date(2026, 12, 5)
WEEKEND = [5, 6]


def eng(**kw):
    base = dict(id=1, name="Тест", hours_per_day=8, focus=0.8, absences=[], meetings=[])
    base.update(kw)
    return EngineerCalendar(**base)


def test_plain_day():
    # 8 × 0.8 = 6.4
    assert day_capacity(eng(), MON, set(), WEEKEND).value == 6.4


def test_meeting_subtracted_after_focus():
    # 8 × 0.8 − 1 = 5.4
    e = eng(meetings=[Meeting(frozenset({0}), 1.0)])
    c = day_capacity(e, MON, set(), WEEKEND)
    assert abs(c.value - 5.4) < 1e-9
    assert "5.4" in c.explain()["formula"]


def test_meeting_only_on_its_weekday():
    e = eng(meetings=[Meeting(frozenset({2}), 1.0)])  # середа
    assert day_capacity(e, MON, set(), WEEKEND).value == 6.4


def test_weekend_and_holiday_zero():
    assert day_capacity(eng(), SAT, set(), WEEKEND).value == 0
    c = day_capacity(eng(), MON, {MON}, WEEKEND)
    assert c.value == 0 and c.reason == "свято"


def test_full_absence_does_not_subtract_meetings_twice():
    e = eng(absences=[Absence(MON, MON)], meetings=[Meeting(frozenset({0}), 1.0)])
    c = day_capacity(e, MON, set(), WEEKEND)
    assert c.value == 0 and c.meetings == 0 and not c.working


def test_partial_absence():
    # 8 × 0.8 − 1 (нарада) − 3 (часткова відсутність) = 2.4
    e = eng(absences=[Absence(MON, MON, hours_per_day=3)], meetings=[Meeting(frozenset({0}), 1.0)])
    assert abs(day_capacity(e, MON, set(), WEEKEND).value - 2.4) < 1e-9


def test_capacity_never_negative():
    e = eng(meetings=[Meeting(frozenset({0}), 10.0)])
    assert day_capacity(e, MON, set(), WEEKEND).value == 0


def test_meeting_validity_window():
    e = eng(meetings=[Meeting(frozenset({0}), 1.0, valid_from=date(2026, 12, 1))])
    assert day_capacity(e, MON, set(), WEEKEND).value == 6.4


def test_week_total():
    # Пн–Пт по 6.4, Пн нарада 1 год → 6.4×5 − 1 = 31.0; Сб, Нд = 0
    e = eng(meetings=[Meeting(frozenset({0}), 1.0)])
    s = capacity_series(e, MON, 7, set(), WEEKEND)
    assert abs(sum(c.value for c in s) - 31.0) < 1e-9


def test_vacation_whole_week_zero():
    e = eng(absences=[Absence(MON, date(2026, 12, 6), kind="відпустка")])
    assert sum(c.value for c in capacity_series(e, MON, 7, set(), WEEKEND)) == 0
