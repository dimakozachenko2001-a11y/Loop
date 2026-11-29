"""K_skill, K_switch, K_load, ефективні години та базова оцінка."""
import json
from pathlib import Path

import pytest

from app.core.coefficients import (
    SkillNotAllowed, base_estimate, effective_hours, interpolate, k_load, k_skill, k_skill_for_task, k_switch,
    pert_mean,
)

D = {k: v["value"] for k, v in json.loads(
    (Path(__file__).resolve().parents[1] / "app" / "default_settings.json").read_text(encoding="utf-8")).items()}
KS, KSW, KL = D["k_skill"], D["k_switch"], D["k_load"]


def test_k_skill_table():
    assert [k_skill(i, KS) for i in (1, 2, 3, 4, 5)] == [1.6, 1.3, 1.0, 0.9, 0.8]


def test_k_skill_zero_forbidden():
    with pytest.raises(SkillNotAllowed):
        k_skill(0, KS)


def test_k_skill_for_task_takes_weakest():
    # Електроніка 4 (0.9), Прошивка 2 (1.3) → береться 1.3
    k, skill = k_skill_for_task({"ел": 4, "пр": 2}, {"ел": 3, "пр": 3}, KS)
    assert k == 1.3 and skill == "пр"


def test_k_skill_for_task_no_requirements():
    assert k_skill_for_task({}, {}, KS) == (1.0, None)


def test_k_skill_zero_with_mentor():
    k, _ = k_skill_for_task({}, {"x": 3}, KS, allow_zero=True)
    assert k == 1.6


def test_k_switch_steps():
    assert [k_switch(n, KSW) for n in (1, 2, 3, 4, 5, 9)] == [1.0, 0.9, 0.8, 0.65, 0.55, 0.55]
    assert k_switch(0, KSW) == 1.0  # нова задача сама по собі = 1 паралельна


def test_k_load_interpolation_hand_calculated():
    assert k_load(0.5, KL) == 1.0
    assert k_load(0.85, KL) == 1.0
    assert abs(k_load(0.925, KL) - 0.975) < 1e-9   # посередині 1.0 і 0.95
    assert abs(k_load(1.1, KL) - 0.9) < 1e-9       # посередині 0.95 і 0.85
    assert abs(k_load(1.3, KL) - 0.775) < 1e-9     # посередині 0.85 і 0.7
    assert k_load(3.0, KL) == 0.7


def test_k_load_continuous_no_jumps():
    xs = [0.8 + i * 0.001 for i in range(800)]
    ys = [k_load(x, KL) for x in xs]
    assert max(abs(a - b) for a, b in zip(ys, ys[1:])) < 0.001
    assert all(a >= b for a, b in zip(ys, ys[1:]))  # не зростає з навантаженням


def test_interpolate_unsorted_points():
    assert interpolate(1.5, [[2, 0], [1, 1]]) == 0.5


def test_effective_hours_hand_calculated():
    # E = 10 × 1.6 / (0.9 × 0.9) = 16 / 0.81 = 19.7531
    e = effective_hours(10, 1.6, 0.9, 0.9)
    assert abs(e.value - 19.7531) < 1e-3
    # Складові: навичка +6; перемикання 16/0.9−16 = 1.7778; перевантаження 17.7778/0.9 − 17.7778 = 1.9753
    assert abs(e.skill_extra - 6) < 1e-9
    assert abs(e.switch_extra - 1.7778) < 1e-3
    assert abs(e.load_extra - 1.9753) < 1e-3
    # Жодної години двічі: сума частин = E − база
    assert abs(e.skill_extra + e.switch_extra + e.load_extra - (e.value - e.base)) < 1e-9


def test_effective_hours_neutral():
    assert effective_hours(10, 1.0, 1.0, 1.0).value == 10


def test_pert_and_base_estimate():
    assert pert_mean(2, 4, 12) == 5            # (2 + 16 + 12) / 6
    assert base_estimate(2, 4, 12, "pert") == 5
    assert base_estimate(2, 4, 12, "real") == 4
    assert base_estimate(None, None, None, "pert") is None   # задача без оцінки
    assert base_estimate(5, 5, 5, "pert") == 5               # О = Р = П
    assert base_estimate(None, 6, None, "pert") == 6         # лише реальна
