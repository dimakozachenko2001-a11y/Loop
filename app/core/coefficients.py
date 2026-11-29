"""Коефіцієнти K_skill, K_switch, K_load та ефективні години задачі.

Значення коефіцієнтів не зашиті в код: таблиці передаються з налаштувань.
"""
from __future__ import annotations

from dataclasses import dataclass

from .calendar import fmt


class SkillNotAllowed(ValueError):
    """Рівень навички 0 — призначення лише з явним підтвердженням і наставником."""


def pert_mean(o: float, m: float, p: float) -> float:
    return (o + 4 * m + p) / 6


def base_estimate(o: float | None, m: float | None, p: float | None, mode: str) -> float | None:
    """Базова оцінка. Якщо оцінки немає — None (задача «потребує оцінки»)."""
    if m is None and o is None and p is None:
        return None
    # Якщо задано лише частину значень — заповнюємо відсутні реальною (або наявною) оцінкою.
    known = [x for x in (o, m, p) if x is not None]
    mm = m if m is not None else sorted(known)[len(known) // 2]
    oo = o if o is not None else mm
    pp = p if p is not None else mm
    if mode == "real":
        return float(mm)
    return pert_mean(oo, mm, pp)


def k_skill(level: int, table: dict) -> float:
    """Множник часу за рівнем навички (1.6 = на 60% довше)."""
    v = table.get(str(int(level)))
    if v is None:
        raise SkillNotAllowed(f"Рівень навички {level}: призначення лише з підтвердженням і наставником")
    return float(v)


def k_skill_for_task(levels: dict[str, int], required: dict[str, int], table: dict,
                     allow_zero: bool = False) -> tuple[float, str | None]:
    """K_skill для задачі з кількома навичками — за найслабшою навичкою (найбільший множник).

    levels — рівні людини {навичка: рівень}; required — потрібні навички {навичка: мін. рівень}.
    Повертає (K_skill, навичка, яка його визначила). Задача без вимог до навичок — K_skill = 1.0.
    """
    if not required:
        return 1.0, None
    worst_k, worst_skill = None, None
    for skill in required:
        lvl = int(levels.get(skill, 0))
        if lvl == 0 and allow_zero:
            k = float(table.get("1") or 1.0)  # з наставником рахуємо як рівень 1
        else:
            k = k_skill(lvl, table)
        if worst_k is None or k > worst_k:
            worst_k, worst_skill = k, skill
    return float(worst_k), worst_skill


def step_lookup(n: int, pairs: list[list[float]]) -> float:
    """K_switch: значення для найбільшого порогу ≤ n. Для n менше першого — перше значення."""
    pts = sorted(pairs, key=lambda p: p[0])
    result = float(pts[0][1])
    for x, y in pts:
        if n >= x:
            result = float(y)
    return result


def k_switch(parallel_tasks: int, pairs: list[list[float]]) -> float:
    return step_lookup(max(1, int(parallel_tasks)), pairs)


def interpolate(x: float, pairs: list[list[float]]) -> float:
    """Кусково-лінійна інтерполяція без стрибків; за межами — крайні значення."""
    pts = sorted(pairs, key=lambda p: p[0])
    if x <= pts[0][0]:
        return float(pts[0][1])
    if x >= pts[-1][0]:
        return float(pts[-1][1])
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x0 <= x <= x1:
            if x1 == x0:
                return float(y1)
            return float(y0 + (y1 - y0) * (x - x0) / (x1 - x0))
    return float(pts[-1][1])  # pragma: no cover


def k_load(u_nominal: float, pairs: list[list[float]]) -> float:
    """K_load рахується з номінальної завантаженості (без K-коефіцієнтів) — без циклів."""
    return interpolate(u_nominal, pairs)


@dataclass
class EffectiveHours:
    value: float
    base: float
    k_skill: float
    k_switch: float
    k_load: float
    skill_extra: float     # додаткові години через навичку
    switch_extra: float    # через перемикання
    load_extra: float      # через перевантаження

    def explain(self) -> dict:
        return {
            "formula": (
                f"E = {fmt(self.base)} × {fmt(self.k_skill)} / ({fmt(self.k_switch)} × {fmt(self.k_load)})"
                f" = {fmt(self.value)} год"
            ),
            "inputs": {"база": self.base, "K_skill": self.k_skill, "K_switch": self.k_switch, "K_load": self.k_load},
            "parts": {
                "через навичку": round(self.skill_extra, 2),
                "через перемикання": round(self.switch_extra, 2),
                "через перевантаження": round(self.load_extra, 2),
            },
        }


def effective_hours(base: float, ks: float, ksw: float, kl: float) -> EffectiveHours:
    """E = база × K_skill / (K_switch × K_load).

    Додаткові години розкладаються послідовно (навичка → перемикання → перевантаження),
    тож їх сума точно дорівнює E − база і жодна година не рахується двічі.
    """
    if ksw <= 0 or kl <= 0:
        raise ValueError("K_switch і K_load мають бути > 0")
    h1 = base * ks
    h2 = h1 / ksw
    h3 = h2 / kl
    return EffectiveHours(
        value=h3, base=base, k_skill=ks, k_switch=ksw, k_load=kl,
        skill_extra=h1 - base, switch_extra=h2 - h1, load_extra=h3 - h2,
    )
