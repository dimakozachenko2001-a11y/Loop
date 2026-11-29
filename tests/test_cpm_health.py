"""Прогноз дат (CPM), критичний шлях і здоров'я проєкту — приклади пораховані вручну."""
from datetime import date, timedelta

from app.core.cpm import CpmTask, backward, forward
from app.core.health import HealthInput, assess

MON = date(2026, 11, 30)


def cap8(eid, d):  # 8 год у будні, 0 у вихідні
    return 8.0 if d.weekday() < 5 else 0.0


def D(n):
    return MON + timedelta(days=n)


def test_chain_forecast_and_critical_path():
    # A (16 год) → B (8 год); C (8 год) паралельно.  A: Пн–Вт, B: Ср, C: Пн.
    ts = {1: CpmTask(1, 16, MON), 2: CpmTask(2, 8, MON, deps=[1]), 3: CpmTask(3, 8, MON)}
    r = forward(ts, MON, cap8)
    assert (r[1].es, r[1].ef) == (D(0), D(1))
    assert (r[2].es, r[2].ef) == (D(2), D(2)) and r[2].driver == 1
    assert (r[3].es, r[3].ef) == (D(0), D(0))
    end = backward(ts, r, {1, 2, 3})
    assert end == D(2)
    assert r[1].critical and r[2].critical and not r[3].critical
    assert r[3].float_days == 2      # C може зсунутись на 2 дні без шкоди проєкту


def test_weekend_is_skipped():
    fri = D(4)
    r = forward({1: CpmTask(1, 16, fri)}, fri, cap8)
    assert r[1].es == fri and r[1].ef == D(7)   # Пт + Пн


def test_vacation_moves_start():
    cap = lambda eid, d: 0.0 if d in (D(0), D(1)) else cap8(eid, d)  # noqa: E731
    r = forward({1: CpmTask(1, 8, MON)}, MON, cap)
    assert r[1].es == D(2) and r[1].ef == D(2)


def test_done_task_fixed_and_edge_cases():
    ts = {1: CpmTask(1, 0, D(-5), done=True, completed_at=D(-1)), 2: CpmTask(2, 8, MON, deps=[1]),
          3: CpmTask(3, None, MON), 4: CpmTask(4, 8, MON, deps=[3]),
          5: CpmTask(5, 8, MON, deps=[6]), 6: CpmTask(6, 8, MON, deps=[5])}
    r = forward(ts, MON, cap8)
    assert r[1].ef == D(-1) and r[2].es == MON                 # завершена в минулому не тягне вперед
    assert "немає оцінки" in r[3].flags and r[3].ef is None
    assert any("без прогнозу" in f for f in r[4].flags)
    assert "циклічна залежність" in r[5].flags and "циклічна залежність" in r[6].flags


def test_zero_capacity_forever_flagged():
    r = forward({1: CpmTask(1, 8, MON)}, MON, lambda e, d: 0.0)
    assert r[1].ef is None and r[1].flags


def test_sanity_more_work_never_finishes_earlier():
    base = forward({1: CpmTask(1, 10, MON)}, MON, cap8)[1].ef
    for extra in (1, 8, 30):
        assert forward({1: CpmTask(1, 10 + extra, MON)}, MON, cap8)[1].ef >= base


def H(**kw):
    base = dict(start=D(-10), deadline=D(10), actual_hours=50, remaining_hours=50, forecast_finish=D(5))
    base.update(kw)
    return HealthInput(**base)


def test_health_green():
    h = assess(H(), MON, 0.10, 0.20)
    # прогрес 50/100 = 50%; минуло 10/20 = 50% → SV = 0
    assert h.rag == "green" and abs(h.progress - 0.5) < 1e-9 and abs(h.elapsed - 0.5) < 1e-9 and abs(h.sv) < 1e-9


def test_health_sv_thresholds():
    # прогрес 35% при 50% часу → SV −15 в.п. → жовтий; 25% → −25 в.п. → червоний
    assert assess(H(actual_hours=35, remaining_hours=65), MON, 0.10, 0.20).rag == "amber"
    assert assess(H(actual_hours=25, remaining_hours=75), MON, 0.10, 0.20).rag == "red"


def test_health_forecast_after_deadline_red():
    h = assess(H(forecast_finish=D(12)), MON, 0.10, 0.20)
    assert h.rag == "red" and "2 дн." in h.reasons[0]["text"]


def test_health_overdue_priority():
    assert assess(H(overdue=[(1, "x", 3)]), MON, 0.1, 0.2).rag == "amber"
    assert assess(H(overdue=[(1, "x", 1)]), MON, 0.1, 0.2).rag == "red"


def test_health_no_dates_no_crash():
    h = assess(H(start=None, deadline=None, actual_hours=0, remaining_hours=0, forecast_finish=None), MON, 0.1, 0.2)
    assert h.progress is None and h.sv is None and h.rag == "green"
