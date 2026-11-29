"""Прогноз дат задач і критичний шлях (CPM) для Gantt.

Прямий прохід: задача починається не раніше max(сьогодні, свій старт, завершення
всіх попередників + 1 день) і триває, доки сума ємності виконавця C_d не покриє
залишок годин. Враховуються вихідні, свята, відпустки й наради виконавця.

ВАЖЛИВО: це оптимістичний прогноз «кожна задача отримує всю ємність людини».
Конкуренція кількох задач однієї людини за ті самі години (черга) з'явиться
в планувальнику етапу 2. Тому прогноз — нижня межа дати завершення.

Зворотний прохід (у межах проєкту): пізній старт/фініш і резерв часу (float).
Критичні — відкриті задачі з резервом ≤ 0: їх затримка зсуває кінець проєкту.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Callable

MAX_DAYS = 730


@dataclass
class CpmTask:
    id: int
    remaining: float | None     # None = немає оцінки
    start: date | None
    deps: list[int] = field(default_factory=list)
    assignee_id: int | None = None
    done: bool = False
    completed_at: date | None = None
    deadline: date | None = None


@dataclass
class CpmResult:
    es: date | None = None
    ef: date | None = None
    ls: date | None = None
    lf: date | None = None
    float_days: int | None = None
    critical: bool = False
    flags: list[str] = field(default_factory=list)
    driver: int | None = None     # попередник, що визначив ранній старт


def topo_order(tasks: dict[int, CpmTask]) -> tuple[list[int], set[int]]:
    """Порядок Кана; задачі в циклах (і залежні від них) повертаються окремо."""
    indeg = {i: 0 for i in tasks}
    succ: dict[int, list[int]] = {i: [] for i in tasks}
    for t in tasks.values():
        for d in t.deps:
            if d in tasks:
                indeg[t.id] += 1
                succ[d].append(t.id)
    queue = sorted(i for i, n in indeg.items() if n == 0)
    order = []
    while queue:
        n = queue.pop(0)
        order.append(n)
        for m in succ[n]:
            indeg[m] -= 1
            if indeg[m] == 0:
                queue.append(m)
    cyclic = set(tasks) - set(order)
    return order, cyclic


def forward(
    tasks: dict[int, CpmTask],
    today: date,
    cap: Callable[[int | None, date], float],
) -> dict[int, CpmResult]:
    order, cyclic = topo_order(tasks)
    res: dict[int, CpmResult] = {i: CpmResult() for i in tasks}
    for i in cyclic:
        res[i].flags.append("циклічна залежність")

    for i in order:
        t, r = tasks[i], res[i]
        if t.done:
            end = t.completed_at or today
            r.es = min(t.start or end, end)
            r.ef = end
            continue
        es = max(today, t.start or today)
        for d in t.deps:
            if d not in tasks:
                continue
            p = res[d]
            if p.ef is None:
                r.flags.append(f"залежить від #{d} без прогнозу")
                continue
            if p.ef + timedelta(days=1) > es:
                es = p.ef + timedelta(days=1)
                r.driver = d
        if any(f.startswith("залежить від") for f in r.flags):
            continue
        if t.remaining is None:
            r.flags.append("немає оцінки")
            r.es = es
            continue
        # перший день, коли виконавець може працювати
        day = es
        for _ in range(MAX_DAYS):
            if cap(t.assignee_id, day) > 0:
                break
            day += timedelta(days=1)
        r.es = day
        if t.remaining <= 1e-9:
            r.ef = day
            continue
        acc, d = 0.0, day
        for _ in range(MAX_DAYS):
            acc += cap(t.assignee_id, d)
            if acc >= t.remaining - 1e-9:
                r.ef = d
                break
            d += timedelta(days=1)
        else:
            r.flags.append("не вміщується в горизонт 2 роки")
    return res


def backward(tasks: dict[int, CpmTask], res: dict[int, CpmResult], ids: set[int]) -> date | None:
    """Пізні дати й резерв у межах набору ids (зазвичай — задачі одного проєкту)."""
    ends = [res[i].ef for i in ids if res[i].ef is not None]
    if not ends:
        return None
    project_end = max(ends)
    succ: dict[int, list[int]] = {i: [] for i in ids}
    for i in ids:
        for d in tasks[i].deps:
            if d in ids:
                succ[d].append(i)
    order, _ = topo_order({i: tasks[i] for i in ids})
    for i in reversed(order):
        r = res[i]
        if r.es is None or r.ef is None:
            continue
        lf = project_end
        for s in succ[i]:
            rs = res[s]
            if rs.ls is not None:
                lf = min(lf, rs.ls - timedelta(days=1))
        dur = (r.ef - r.es).days
        r.lf = lf
        r.ls = lf - timedelta(days=dur)
        r.float_days = (r.ls - r.es).days
        r.critical = (not tasks[i].done) and r.float_days <= 0
    return project_end
