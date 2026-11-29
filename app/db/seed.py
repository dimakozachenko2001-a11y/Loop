"""Вигадані тестові дані: 6 інженерів, 25 задач. Дати — відносно сьогодні."""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.db.models import (
    Absence, Blocker, Engineer, EngineerSkill, Meeting, Project, Skill, Task, TaskDependency, TaskSkill, User,
)
from app.security import hash_password

SKILLS = ["Електроніка", "Прошивка", "Механіка", "ПЗ (Python)", "Тестування", "Радіозв'язок", "Пайка"]

# name, role, h/day, focus, rate, login, levels (по SKILLS)
ENGINEERS = [
    ("Олена Коваль", "Провідна інженерка-електронниця", 8, 0.8, 650, "olena", [5, 3, 1, 2, 3, 4, 5]),
    ("Андрій Мельник", "Інженер з прошивок", 8, 0.8, 600, "andrii", [3, 5, 0, 4, 3, 2, 2]),
    ("Ірина Бондар", "Інженерка з тестування", 8, 0.8, 450, "iryna", [2, 2, 2, 3, 5, 3, 2]),
    ("Тарас Шевчук", "Механік-конструктор", 8, 0.8, 500, "taras", [1, 0, 5, 1, 3, 0, 3]),
    ("Максим Ткаченко", "Інженер ПЗ", 8, 0.75, 550, "maksym", [1, 3, 0, 5, 3, 2, 0]),
    ("Софія Кравець", "Молодша інженерка", 6, 0.8, 300, "sofiia", [2, 1, 2, 2, 2, 1, 3]),
]

PROJECTS = [("Платформа А", "#4f7cff"), ("Наземна станція", "#22a06b"), ("Серійне виробництво", "#e8833a")]


def seed(db: Session, today: date | None = None) -> None:
    if db.query(Engineer).count() > 0:
        return
    today = today or date.today()

    def d(n: int) -> date:
        return today + timedelta(days=n)

    skills = []
    for name in SKILLS:
        s = Skill(name=name)
        db.add(s)
        skills.append(s)
    projects = []
    for name, color in PROJECTS:
        p = Project(name=name, color=color)
        db.add(p)
        projects.append(p)
    db.flush()

    engs = []
    for name, role, h, focus, rate, login, levels in ENGINEERS:
        e = Engineer(name=name, role_title=role, hours_per_day=h, focus=focus, hourly_rate=rate,
                     overtime_mult=1.5, wip_limit=3)
        db.add(e)
        db.flush()
        for s, lvl in zip(skills, levels):
            e.skills.append(EngineerSkill(engineer_id=e.id, skill_id=s.id, level=lvl))
        e.meetings.append(Meeting(title="Планування тижня", weekdays="0", hours=1))
        db.add(User(login=login, password_hash=hash_password("1234"), role="engineer", engineer_id=e.id))
        engs.append(e)
    olena, andrii, iryna, taras, maksym, sofiia = engs

    olena.meetings.append(Meeting(title="Стендап", weekdays="0,1,2,3,4", hours=0.25))
    andrii.meetings.append(Meeting(title="Стендап", weekdays="0,1,2,3,4", hours=0.25))
    maksym.meetings.append(Meeting(title="Огляд коду", weekdays="2", hours=1.5))
    # Відпустка Тараса з наступного понеділка на тиждень; Ірина 2 дні на лікарняному; Софія півдня на навчанні.
    next_mon = today + timedelta(days=(7 - today.weekday()) % 7 or 7)
    taras.absences.append(Absence(engineer_id=taras.id, date_from=next_mon, date_to=next_mon + timedelta(days=4),
                                  kind="відпустка"))
    iryna.absences.append(Absence(engineer_id=iryna.id, date_from=d(2), date_to=d(3), kind="лікарняний"))
    sofiia.absences.append(Absence(engineer_id=sofiia.id, date_from=d(1), date_to=d(1), kind="навчання",
                                   hours_per_day=3))

    db.add(User(login="admin", password_hash=hash_password("admin"), role="manager"))

    E, P, S = {e.name.split()[0]: e for e in engs}, projects, {s.name: s for s in skills}
    # title, project, type, (O,M,P), prio, start, deadline, assignee, status, remaining, actual, delay_cost,
    # complexity, novelty, clarity, skills{name: min}
    T = [
        ("Схема живлення плати керування", 0, "розробка", (12, 16, 26), 1, -5, 6, "Олена", "in_progress", 10, 7, 4000, 4, 3, 4, {"Електроніка": 4}),
        ("Розводка PCB контролера польоту", 0, "розробка", (20, 28, 44), 1, 0, 14, "Олена", "planned", None, 0, 5000, 5, 3, 3, {"Електроніка": 4}),
        ("Пайка прототипів (5 шт)", 0, "виробництво", (8, 10, 14), 2, 7, 18, "Софія", "planned", None, 0, 1500, 2, 1, 5, {"Пайка": 3}),
        ("Драйвер IMU для прошивки", 0, "прошивка", (10, 14, 22), 1, -3, 5, "Андрій", "in_progress", 8, 6, 3500, 4, 2, 4, {"Прошивка": 4}),
        ("Прошивка ESC: калібрування", 0, "прошивка", (6, 8, 14), 2, 0, 9, "Андрій", "in_progress", 8, 0, 2000, 3, 2, 3, {"Прошивка": 3}),
        ("Протокол телеметрії v2", 1, "прошивка", (16, 22, 36), 2, 2, 20, "Андрій", "planned", None, 0, 2500, 4, 4, 2, {"Прошивка": 4, "Радіозв'язок": 2}),
        ("Оновлення бутлоадера", 0, "прошивка", (4, 6, 10), 3, 5, 15, "Андрій", "planned", None, 0, 800, 3, 2, 4, {"Прошивка": 3}),
        ("Стендові тести двигунів", 2, "перевірка", (8, 12, 18), 1, -2, 4, "Ірина", "in_progress", 9, 3, 3000, 3, 1, 4, {"Тестування": 3}),
        ("Польотні тести прототипу №2", 0, "перевірка", (10, 14, 24), 1, 6, 16, "Ірина", "planned", None, 0, 4500, 3, 2, 3, {"Тестування": 4}),
        ("Протокол приймальних випробувань", 2, "документація", (6, 8, 12), 3, 0, 12, "Ірина", "planned", None, 0, 600, 2, 1, 4, {"Тестування": 3}),
        ("Перевірка радіоканалу на дальність", 1, "перевірка", (6, 10, 18), 2, 3, 11, "Ірина", "planned", None, 0, 1500, 3, 3, 3, {"Тестування": 3, "Радіозв'язок": 2}),
        ("Кріплення підвісу камери", 0, "розробка", (10, 14, 20), 2, -4, 3, "Тарас", "in_progress", 8, 6, 2000, 3, 2, 4, {"Механіка": 4}),
        ("Корпус наземної станції", 1, "розробка", (16, 24, 36), 2, 0, 21, "Тарас", "planned", None, 0, 1800, 4, 3, 3, {"Механіка": 4}),
        ("Оснастка для серійної збірки", 2, "виробництво", (12, 16, 24), 3, 10, 30, "Тарас", "planned", None, 0, 1000, 3, 2, 3, {"Механіка": 3}),
        ("GUI наземної станції: карта", 1, "ПЗ", (20, 30, 48), 2, -7, 12, "Максим", "in_progress", 22, 12, 2500, 4, 3, 2, {"ПЗ (Python)": 4}),
        ("Парсер польотних логів", 1, "ПЗ", (8, 12, 20), 3, 0, 10, "Максим", "in_progress", 10, 2, 900, 3, 2, 4, {"ПЗ (Python)": 3}),
        ("Автотести прошивки (CI)", 0, "ПЗ", (10, 16, 28), 3, 4, 25, "Максим", "planned", None, 0, 700, 3, 4, 3, {"ПЗ (Python)": 3, "Прошивка": 2}),
        ("Інструкція збирача", 2, "документація", (4, 6, 10), 4, 0, 14, "Софія", "planned", None, 0, 300, 1, 1, 5, {}),
        ("Вхідний контроль компонентів", 2, "перевірка", (6, 8, 12), 2, -1, 3, "Софія", "in_progress", 6, 2, 1200, 2, 1, 4, {"Тестування": 2}),
        ("Антенний модуль 2.4 ГГц", 1, "розробка", (12, 18, 30), 2, 1, 17, "Олена", "planned", None, 0, 2200, 4, 4, 2, {"Електроніка": 4, "Радіозв'язок": 3}),
        ("Звіт про відмови за місяць", 2, "документація", (3, 4, 6), 3, -10, -2, "Ірина", "in_progress", 3, 2, 500, 1, 1, 5, {}),
        ("Інтеграція GPS-модуля", 0, "прошивка", (8, 12, 20), 2, 8, 22, None, "planned", None, 0, 1500, 3, 3, 3, {"Прошивка": 3, "Електроніка": 2}),
        ("Розрахунок міцності рами", 0, "розробка", (6, 10, 16), 2, 0, 9, None, "backlog", None, 0, 1000, 4, 3, 3, {"Механіка": 4}),
        ("Дослідження нового акумулятора", 2, "дослідження", (None, None, None), 3, 0, None, "Олена", "planned", None, 0, 0, 3, 5, 1, {"Електроніка": 3}),
        ("Шифрування радіоканалу", 1, "прошивка", (16, 24, 40), 2, 14, 35, None, "backlog", None, 0, 2000, 5, 5, 2, {"Прошивка": 4, "Радіозв'язок": 4}),
    ]
    tasks = []
    for (title, pi, ttype, est, prio, st, dl, who, status, rem, act, dcost, cx, nov, clr, sk) in T:
        t = Task(
            title=title, project_id=P[pi].id, task_type=ttype, est_opt=est[0], est_real=est[1], est_pess=est[2],
            priority=prio, start_date=d(st), deadline=d(dl) if dl is not None else None,
            assignee_id=E[who].id if who else None, delay_cost_per_day=dcost, complexity=cx, novelty=nov,
            clarity=clr, status=status, remaining_hours=rem, actual_hours=act,
        )
        db.add(t)
        db.flush()
        for name, lvl in sk.items():
            t.skills.append(TaskSkill(task_id=t.id, skill_id=S[name].id, min_level=lvl))
        tasks.append(t)

    def dep(a: int, b: int):  # задача a залежить від b (індекси з 1)
        tasks[a - 1].dependencies.append(TaskDependency(task_id=tasks[a - 1].id, depends_on_id=tasks[b - 1].id))

    dep(2, 1)    # розводка після схеми живлення
    dep(3, 2)    # пайка після розводки
    dep(9, 3)    # польотні тести після пайки
    dep(9, 4)    # і після драйвера IMU
    dep(6, 5)
    dep(11, 6)   # дальність після протоколу телеметрії
    dep(17, 7)
    dep(14, 12)

    tasks[2].backup_id = olena.id
    tasks[8].backup_id = sofiia.id
    db.add(Blocker(task_id=tasks[2].id, kind="деталі", description="Постачання мікроконтролерів",
                   probability=0.3, delay_min=1, delay_mode=3, delay_max=10, owner="Відділ закупівель"))
    db.add(Blocker(task_id=tasks[8].id, kind="погода", description="Вітер > 10 м/с",
                   probability=0.25, delay_min=1, delay_mode=1, delay_max=4, owner="Ірина Бондар"))
    db.commit()
