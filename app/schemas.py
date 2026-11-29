"""Вхідні схеми (валідація) і серіалізація з урахуванням ролі.

Серіалізатори — явні функції: поля зі ставками, вартістю та ризиками
додаються лише для керівника, тож вони фізично не потрапляють у відповідь інженеру.
"""
from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field, field_validator, model_validator

from app.db.models import PROJECT_STATUSES, TASK_STATUSES, Engineer, Task

ENGINEER_PRIVATE_FIELDS = ("hourly_rate", "overtime_mult")
PROJECT_PRIVATE_FIELDS = ("budget",)
TASK_PRIVATE_FIELDS = ("delay_cost_per_day",)


class LoginIn(BaseModel):
    login: str
    password: str


class PasswordIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=4)


class EngineerIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    role_title: str = ""
    department_id: int | None = None
    hours_per_day: float = Field(8, ge=0, le=24)
    focus: float = Field(0.8, ge=0, le=1)
    hourly_rate: float = Field(0, ge=0)
    overtime_mult: float = Field(1.5, ge=1)
    wip_limit: int | None = Field(None, ge=1)
    active: bool = True
    login: str | None = None
    password: str | None = None


class AbsenceIn(BaseModel):
    date_from: date
    date_to: date
    kind: str = "відпустка"
    hours_per_day: float | None = Field(None, ge=0, le=24)
    note: str = ""

    @model_validator(mode="after")
    def _order(self):
        if self.date_to < self.date_from:
            raise ValueError("Дата закінчення раніше за дату початку")
        return self


class MeetingIn(BaseModel):
    title: str = "нарада"
    weekdays: list[int]
    hours: float = Field(gt=0, le=24)
    valid_from: date | None = None
    valid_to: date | None = None

    @field_validator("weekdays")
    @classmethod
    def _wd(cls, v):
        if not v or any(d < 0 or d > 6 for d in v):
            raise ValueError("Дні тижня 0–6 (0 = понеділок)")
        return sorted(set(v))


class TaskSkillIn(BaseModel):
    skill_id: int
    min_level: int = Field(3, ge=0, le=5)


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=256)
    project_id: int | None = None
    task_type: str = ""
    est_opt: float | None = Field(None, ge=0)
    est_real: float | None = Field(None, ge=0)
    est_pess: float | None = Field(None, ge=0)
    priority: int = Field(3, ge=1, le=4)
    start_date: date | None = None
    deadline: date | None = None
    assignee_id: int | None = None
    backup_id: int | None = None
    delay_cost_per_day: float = Field(0, ge=0)
    complexity: int = Field(3, ge=1, le=5)
    novelty: int = Field(1, ge=1, le=5)
    clarity: int = Field(4, ge=1, le=5)
    status: str = "planned"
    remaining_hours: float | None = Field(None, ge=0)
    actual_hours: float = Field(0, ge=0)
    rework_hours: float = Field(0, ge=0)
    skills: list[TaskSkillIn] = []
    depends_on: list[int] = []

    @field_validator("status")
    @classmethod
    def _status(cls, v):
        if v not in TASK_STATUSES:
            raise ValueError(f"Статус має бути одним із {TASK_STATUSES}")
        return v

    @model_validator(mode="after")
    def _estimates(self):
        o, m, p = self.est_opt, self.est_real, self.est_pess
        vals = [x for x in (o, m, p) if x is not None]
        if len(vals) == 3 and not (o <= m <= p):
            raise ValueError("Оцінки мають бути: оптимістична ≤ реальна ≤ песимістична")
        return self


class TaskProgressIn(BaseModel):
    status: str | None = None
    remaining_hours: float | None = Field(None, ge=0)
    actual_hours: float | None = Field(None, ge=0)
    rework_hours: float | None = Field(None, ge=0)

    @field_validator("status")
    @classmethod
    def _status(cls, v):
        if v is not None and v not in TASK_STATUSES:
            raise ValueError(f"Статус має бути одним із {TASK_STATUSES}")
        return v


class TaskQuickIn(BaseModel):
    """Швидкі правки керівника (Gantt, підказки, бокова панель): лише передані поля."""
    start_date: date | None = None
    deadline: date | None = None
    assignee_id: int | None = None
    priority: int | None = Field(None, ge=1, le=4)
    status: str | None = None
    fields: list[str] = []  # які саме поля змінювати (щоб можна було явно поставити null)

    @field_validator("status")
    @classmethod
    def _status(cls, v):
        if v is not None and v not in TASK_STATUSES:
            raise ValueError(f"Статус має бути одним із {TASK_STATUSES}")
        return v


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    color: str = "#4f7cff"
    active: bool = True
    description: str = ""
    status: str = "active"
    department_id: int | None = None
    owner_id: int | None = None
    start_date: date | None = None
    deadline: date | None = None
    budget: float = Field(0, ge=0)
    priority: int = Field(3, ge=1, le=4)

    @field_validator("status")
    @classmethod
    def _st(cls, v):
        if v not in PROJECT_STATUSES:
            raise ValueError(f"Статус проєкту: {PROJECT_STATUSES}")
        return v

    @model_validator(mode="after")
    def _dates(self):
        if self.start_date and self.deadline and self.deadline < self.start_date:
            raise ValueError("Дедлайн проєкту раніше за старт")
        return self


class DepartmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    icon: str = "🏢"
    color: str = "#3b6cf8"
    head_id: int | None = None
    budget: float = Field(0, ge=0)
    description: str = ""


def project_out(p, manager: bool) -> dict:
    d = {"id": p.id, "name": p.name, "color": p.color, "active": p.active, "description": p.description,
         "status": p.status, "department_id": p.department_id, "owner_id": p.owner_id,
         "start_date": p.start_date.isoformat() if p.start_date else None,
         "deadline": p.deadline.isoformat() if p.deadline else None, "priority": p.priority}
    if manager:
        d["budget"] = p.budget
    return d


def department_out(d, manager: bool) -> dict:
    out = {"id": d.id, "name": d.name, "icon": d.icon, "color": d.color, "head_id": d.head_id,
           "description": d.description}
    if manager:
        out["budget"] = d.budget
    return out


class SettingIn(BaseModel):
    value: object


def engineer_out(e: Engineer, manager: bool, skills_by_id: dict[int, str] | None = None) -> dict:
    d = {
        "id": e.id, "name": e.name, "role_title": e.role_title, "department_id": e.department_id,
        "hours_per_day": e.hours_per_day, "focus": e.focus, "wip_limit": e.wip_limit, "active": e.active,
        "skills": {str(s.skill_id): s.level for s in e.skills},
        "absences": [
            {"id": a.id, "date_from": a.date_from.isoformat(), "date_to": a.date_to.isoformat(),
             "kind": a.kind, "hours_per_day": a.hours_per_day, "note": a.note}
            for a in sorted(e.absences, key=lambda a: a.date_from)
        ],
        "meetings": [
            {"id": m.id, "title": m.title, "weekdays": [int(x) for x in m.weekdays.split(",") if x != ""],
             "hours": m.hours, "valid_from": m.valid_from.isoformat() if m.valid_from else None,
             "valid_to": m.valid_to.isoformat() if m.valid_to else None}
            for m in e.meetings
        ],
    }
    if manager:
        d["hourly_rate"] = e.hourly_rate
        d["overtime_mult"] = e.overtime_mult
    return d


def task_out(t: Task, manager: bool) -> dict:
    d = {
        "id": t.id, "title": t.title, "project_id": t.project_id, "task_type": t.task_type,
        "est_opt": t.est_opt, "est_real": t.est_real, "est_pess": t.est_pess,
        "priority": t.priority,
        "start_date": t.start_date.isoformat() if t.start_date else None,
        "deadline": t.deadline.isoformat() if t.deadline else None,
        "assignee_id": t.assignee_id, "backup_id": t.backup_id,
        "complexity": t.complexity, "novelty": t.novelty, "clarity": t.clarity,
        "status": t.status, "remaining_hours": t.remaining_hours,
        "actual_hours": t.actual_hours, "rework_hours": t.rework_hours,
        "skills": [{"skill_id": s.skill_id, "min_level": s.min_level} for s in t.skills],
        "depends_on": [x.depends_on_id for x in t.dependencies],
        "blockers": [
            {"id": b.id, "kind": b.kind, "description": b.description, "active": b.active, "owner": b.owner}
            for b in t.blockers
        ],
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "completed_at": t.completed_at.isoformat() if t.completed_at else None,
    }
    if manager:
        d["delay_cost_per_day"] = t.delay_cost_per_day
    return d
