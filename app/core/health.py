"""Здоров'я проєкту: зелений / жовтий / червоний з переліком причин.

Прогрес за годинами:   P = Σ фактичних год / Σ (фактичних + залишок)
Час, що минув:         T = (сьогодні − старт) / (дедлайн − старт), у межах 0…1
Відставання графіка:   SV = P − T  (від'ємне = відстаємо)

Кожна причина має рівень; колір проєкту = найгірший рівень серед причин.
Пороги — у налаштуваннях.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

LEVELS = {"green": 0, "amber": 1, "red": 2}


@dataclass
class HealthInput:
    start: date | None
    deadline: date | None
    actual_hours: float
    remaining_hours: float
    forecast_finish: date | None
    overdue: list[tuple[int, str, int]] = field(default_factory=list)   # (id, назва, пріоритет)
    blocked: list[tuple[int, str]] = field(default_factory=list)
    critical_overloaded: list[tuple[int, str, str]] = field(default_factory=list)  # (id, задача, людина)
    no_estimate: int = 0
    unassigned: int = 0


@dataclass
class Health:
    rag: str
    progress: float | None
    elapsed: float | None
    sv: float | None
    reasons: list[dict]

    def as_dict(self) -> dict:
        return {"rag": self.rag, "progress": self.progress, "elapsed": self.elapsed, "sv": self.sv,
                "reasons": self.reasons}


def assess(h: HealthInput, today: date, sv_amber: float, sv_red: float) -> Health:
    reasons: list[dict] = []

    def add(level: str, text: str, action: str = "", ids: list[int] | None = None):
        reasons.append({"level": level, "text": text, "action": action, "task_ids": ids or []})

    total = h.actual_hours + h.remaining_hours
    progress = h.actual_hours / total if total > 1e-9 else None
    elapsed = None
    if h.start and h.deadline and h.deadline > h.start:
        elapsed = min(1.0, max(0.0, (today - h.start).days / (h.deadline - h.start).days))
    sv = progress - elapsed if (progress is not None and elapsed is not None) else None

    if h.forecast_finish and h.deadline and h.forecast_finish > h.deadline:
        late = (h.forecast_finish - h.deadline).days
        add("red", f"Прогноз завершення {h.forecast_finish:%d.%m} — на {late} дн. пізніше дедлайну проєкту",
            "Перегляньте критичний шлях на Gantt: розвантажте виконавців критичних задач або перенесіть дедлайн")
    if h.deadline and h.deadline < today and h.remaining_hours > 1e-9:
        add("red", f"Дедлайн проєкту {h.deadline:%d.%m} минув, лишилось {h.remaining_hours:.0f} год роботи",
            "Погодьте нову дату або скоротіть обсяг")
    if h.overdue:
        lvl = "red" if any(p == 1 for _, _, p in h.overdue) else "amber"
        add(lvl, f"Прострочених задач: {len(h.overdue)}" + (" (є критичні)" if lvl == "red" else ""),
            "Відкрийте задачі та призначте нову дату або допомогу", [i for i, _, _ in h.overdue])
    if sv is not None:
        if sv < -sv_red:
            add("red", f"Відставання від графіка {abs(sv) * 100:.0f} в.п. (виконано {progress * 100:.0f}%, "
                       f"минуло {elapsed * 100:.0f}% часу)", "Потрібне втручання: додаткові ресурси або перепланування")
        elif sv < -sv_amber:
            add("amber", f"Відставання від графіка {abs(sv) * 100:.0f} в.п. (виконано {progress * 100:.0f}%, "
                         f"минуло {elapsed * 100:.0f}% часу)", "Слідкуйте щодня; підготуйте план Б")
    if h.blocked:
        add("amber", f"Заблокованих задач: {len(h.blocked)}", "Зніміть блокер або призначте відповідального",
            [i for i, _ in h.blocked])
    if h.critical_overloaded:
        names = ", ".join(sorted({p for _, _, p in h.critical_overloaded}))
        add("amber", f"Критичні задачі в перевантажених людей: {names}",
            "Передайте частину їхніх некритичних задач іншим", [i for i, _, _ in h.critical_overloaded])
    if h.no_estimate:
        add("amber", f"Задач без оцінки: {h.no_estimate} — прогноз неповний", "Попросіть виконавців оцінити")
    if h.unassigned:
        add("amber", f"Задач без виконавця: {h.unassigned}", "Призначте виконавців")

    rag = "green"
    for r in reasons:
        if LEVELS[r["level"]] > LEVELS[rag]:
            rag = r["level"]
    if not reasons:
        add("green", "У графіку: прострочень, блокерів і відставання немає")
    return Health(rag=rag, progress=progress, elapsed=elapsed, sv=sv, reasons=reasons)
