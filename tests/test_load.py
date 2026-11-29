"""Розподіл навантаження, U, зони, крайні випадки та sanity-перевірки."""
from datetime import date, timedelta

from app.core.calendar import Absence, EngineerCalendar, day_capacity
from app.core.graph import find_cycle
from app.core.load import TaskForLoad, allocate_task, utilization, zone

MON = date(2026, 11, 30)
WEEKEND = [5, 6]
Z = [0.70, 0.85, 1.00, 1.20]


def cal(**kw):
    base = dict(id=1, name="Т", hours_per_day=8, focus=0.8, absences=[], meetings=[])
    base.update(kw)
    return EngineerCalendar(**base)


def alloc(task, e=None, today=MON):
    e = e or cal()
    return allocate_task(task, today, lambda d: day_capacity(e, d, set(), WEEKEND).value,
                         e.hours_per_day * e.focus, set(), WEEKEND)


def T(rem, start=MON, deadline=None, id=1):
    return TaskForLoad(id, "t", 1, rem, start, deadline)


def test_proportional_over_window():
    # 16 год на Пн–Пт (5 × 6.4 = 32 год ємності) → по 3.2 год на день
    a = alloc(T(16, MON, MON + timedelta(days=4)))
    assert len(a.hours) == 5
    assert all(abs(h - 3.2) < 1e-9 for h in a.hours.values())
    assert abs(sum(a.hours.values()) - 16) < 1e-9


def test_weekend_gets_nothing():
    a = alloc(T(10, MON, MON + timedelta(days=6)))
    assert all(d.weekday() < 5 for d in a.hours)


def test_hours_preserved_even_if_not_fitting():
    a = alloc(T(100, MON, MON))  # 100 год за один день із 6.4
    assert abs(sum(a.hours.values()) - 100) < 1e-9
    assert "не вміщується у вікно" in a.flags


def test_overdue_goes_to_first_working_day():
    sunday = MON - timedelta(days=1)
    a = alloc(T(5, sunday - timedelta(days=10), sunday - timedelta(days=3)), today=sunday)
    assert "дедлайн минув" in a.flags
    assert list(a.hours) == [MON]


def test_no_estimate():
    a = alloc(T(None, MON, MON + timedelta(days=3)))
    assert a.hours == {} and "немає оцінки" in a.flags


def test_window_during_vacation_keeps_hours_visible():
    e = cal(absences=[Absence(MON, MON + timedelta(days=4))])
    a = alloc(T(10, MON, MON + timedelta(days=4)), e)
    assert "немає ємності у вікні" in a.flags
    assert abs(sum(a.hours.values()) - 10) < 1e-9


def test_no_deadline_window_by_nominal_capacity():
    # 13 год / 6.4 = 2.03 → 3 робочих дні
    a = alloc(T(13, MON, None))
    assert len(a.hours) == 3 and "без дедлайну" in a.flags


def test_start_after_deadline():
    a = alloc(T(5, MON + timedelta(days=3), MON + timedelta(days=1)))
    assert "старт пізніше дедлайну" in a.flags and list(a.hours) == [MON + timedelta(days=3)]


def test_utilization_zero_capacity():
    assert utilization(5, 0) is None
    assert zone(None, Z, has_capacity=False, has_load=True) == "unavailable"
    assert zone(None, Z, has_capacity=False, has_load=False) == "idle"


def test_zone_boundaries():
    assert zone(0.69, Z) == "reserve"
    assert zone(0.70, Z) == "normal"
    assert zone(0.85, Z) == "normal"
    assert zone(0.86, Z) == "edge"
    assert zone(1.00, Z) == "edge"
    assert zone(1.10, Z) == "over"
    assert zone(1.20, Z) == "over"
    assert zone(1.21, Z) == "critical"


def test_sanity_extra_task_never_reduces_load():
    """За інших однакових умов додаткова задача не зменшує завантаженість жодного дня."""
    e = cal()
    end = MON + timedelta(days=9)
    base = [T(10, MON, end, 1), T(6, MON + timedelta(days=2), end, 2)]

    def per_day(tasks):
        out = {}
        for t in tasks:
            for d, h in alloc(t, e).hours.items():
                out[d] = out.get(d, 0) + h
        return out

    before = per_day(base)
    for extra in (T(4, MON, MON + timedelta(days=1), 3), T(30, MON, end, 3), T(1, end, end, 3)):
        after = per_day(base + [extra])
        for d in set(before) | set(after):
            assert after.get(d, 0) >= before.get(d, 0) - 1e-9


def test_cycle_detection():
    assert find_cycle({1: {2}, 2: {3}}) is None
    cyc = find_cycle({1: {2}, 2: {3}, 3: {1}})
    assert cyc[0] == cyc[-1] and set(cyc) == {1, 2, 3}
    assert find_cycle({1: {1}}) == [1, 1]
