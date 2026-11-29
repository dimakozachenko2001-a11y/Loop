from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


TASK_STATUSES = ["backlog", "planned", "in_progress", "blocked", "review", "done", "cancelled"]
STATUS_LABELS = {
    "backlog": "Беклог", "planned": "Заплановано", "in_progress": "В роботі", "blocked": "Заблоковано",
    "review": "Перевірка", "done": "Готово", "cancelled": "Скасовано",
}


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    login: Mapped[str] = mapped_column(String(64), unique=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(16))  # manager | engineer
    engineer_id: Mapped[int | None] = mapped_column(ForeignKey("engineers.id", ondelete="SET NULL"))
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Department(Base):
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True)
    icon: Mapped[str] = mapped_column(String(16), default="🏢")
    color: Mapped[str] = mapped_column(String(16), default="#3b6cf8")
    head_id: Mapped[int | None] = mapped_column(Integer)  # керівник відділу (id інженера)
    budget: Mapped[float] = mapped_column(Float, default=0)
    description: Mapped[str] = mapped_column(String(256), default="")


class Engineer(Base):
    __tablename__ = "engineers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    role_title: Mapped[str] = mapped_column(String(128), default="")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    hours_per_day: Mapped[float] = mapped_column(Float, default=8)
    focus: Mapped[float] = mapped_column(Float, default=0.8)
    hourly_rate: Mapped[float] = mapped_column(Float, default=0)
    overtime_mult: Mapped[float] = mapped_column(Float, default=1.5)
    wip_limit: Mapped[int | None] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    skills: Mapped[list[EngineerSkill]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    absences: Mapped[list[Absence]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    meetings: Mapped[list[Meeting]] = relationship(cascade="all, delete-orphan", lazy="selectin")


class Skill(Base):
    __tablename__ = "skills"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True)


class EngineerSkill(Base):
    __tablename__ = "engineer_skills"
    engineer_id: Mapped[int] = mapped_column(ForeignKey("engineers.id", ondelete="CASCADE"), primary_key=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True)
    level: Mapped[int] = mapped_column(Integer, default=0)


class Absence(Base):
    __tablename__ = "absences"
    id: Mapped[int] = mapped_column(primary_key=True)
    engineer_id: Mapped[int] = mapped_column(ForeignKey("engineers.id", ondelete="CASCADE"))
    date_from: Mapped[date] = mapped_column(Date)
    date_to: Mapped[date] = mapped_column(Date)
    kind: Mapped[str] = mapped_column(String(64), default="відпустка")
    hours_per_day: Mapped[float | None] = mapped_column(Float)  # None = увесь день
    note: Mapped[str] = mapped_column(String(256), default="")


class Meeting(Base):
    __tablename__ = "meetings"
    id: Mapped[int] = mapped_column(primary_key=True)
    engineer_id: Mapped[int] = mapped_column(ForeignKey("engineers.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(128), default="нарада")
    weekdays: Mapped[str] = mapped_column(String(32), default="0")  # "0,2,4"
    hours: Mapped[float] = mapped_column(Float, default=1)
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)


class Holiday(Base):
    __tablename__ = "holidays"
    date: Mapped[date] = mapped_column(Date, primary_key=True)
    name: Mapped[str] = mapped_column(String(128), default="")


PROJECT_STATUSES = ["planning", "active", "on_hold", "done"]
PROJECT_STATUS_LABELS = {"planning": "Планування", "active": "В роботі", "on_hold": "Призупинено", "done": "Завершено"}


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True)
    color: Mapped[str] = mapped_column(String(16), default="#4f7cff")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    description: Mapped[str] = mapped_column(String(512), default="")
    status: Mapped[str] = mapped_column(String(16), default="active")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("engineers.id", ondelete="SET NULL"))
    start_date: Mapped[date | None] = mapped_column(Date)
    deadline: Mapped[date | None] = mapped_column(Date)
    budget: Mapped[float] = mapped_column(Float, default=0)
    priority: Mapped[int] = mapped_column(Integer, default=3)


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(256))
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"))
    task_type: Mapped[str] = mapped_column(String(64), default="")
    est_opt: Mapped[float | None] = mapped_column(Float)
    est_real: Mapped[float | None] = mapped_column(Float)
    est_pess: Mapped[float | None] = mapped_column(Float)
    priority: Mapped[int] = mapped_column(Integer, default=3)  # 1 = найвищий … 4
    start_date: Mapped[date | None] = mapped_column(Date)
    deadline: Mapped[date | None] = mapped_column(Date)
    assignee_id: Mapped[int | None] = mapped_column(ForeignKey("engineers.id", ondelete="SET NULL"))
    backup_id: Mapped[int | None] = mapped_column(ForeignKey("engineers.id", ondelete="SET NULL"))
    delay_cost_per_day: Mapped[float] = mapped_column(Float, default=0)
    complexity: Mapped[int] = mapped_column(Integer, default=3)  # 1–5
    novelty: Mapped[int] = mapped_column(Integer, default=1)     # 1–5
    clarity: Mapped[int] = mapped_column(Integer, default=4)     # 1–5 (5 = вимоги повністю зрозумілі)
    status: Mapped[str] = mapped_column(String(16), default="planned")
    remaining_hours: Mapped[float | None] = mapped_column(Float)
    actual_hours: Mapped[float] = mapped_column(Float, default=0)
    rework_hours: Mapped[float] = mapped_column(Float, default=0)
    completed_at: Mapped[date | None] = mapped_column(Date)  # коли перейшла в «Готово»
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())

    skills: Mapped[list[TaskSkill]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    dependencies: Mapped[list[TaskDependency]] = relationship(
        cascade="all, delete-orphan", lazy="selectin", foreign_keys="TaskDependency.task_id")
    blockers: Mapped[list[Blocker]] = relationship(cascade="all, delete-orphan", lazy="selectin")


class TaskSkill(Base):
    __tablename__ = "task_skills"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True)
    min_level: Mapped[int] = mapped_column(Integer, default=3)


class TaskDependency(Base):
    __tablename__ = "task_dependencies"
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    depends_on_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)


class Blocker(Base):
    __tablename__ = "blockers"
    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(32), default="постачальник")  # деталі/обладнання/погода/постачальник
    description: Mapped[str] = mapped_column(String(256), default="")
    probability: Mapped[float] = mapped_column(Float, default=0.2)
    delay_min: Mapped[float] = mapped_column(Float, default=0)
    delay_mode: Mapped[float] = mapped_column(Float, default=1)
    delay_max: Mapped[float] = mapped_column(Float, default=3)
    owner: Mapped[str] = mapped_column(String(128), default="")
    active: Mapped[bool] = mapped_column(Boolean, default=False)  # True = блокер уже настав
    opened_at: Mapped[date | None] = mapped_column(Date)
    closed_at: Mapped[date | None] = mapped_column(Date)


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)  # JSON


class ChangeLog(Base):
    __tablename__ = "change_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    user_login: Mapped[str] = mapped_column(String(64), default="")
    entity: Mapped[str] = mapped_column(String(32))
    entity_id: Mapped[int | None] = mapped_column(Integer)
    field: Mapped[str] = mapped_column(String(64), default="")
    old: Mapped[str] = mapped_column(Text, default="")
    new: Mapped[str] = mapped_column(Text, default="")


class LoadSnapshot(Base):
    __tablename__ = "load_snapshots"
    __table_args__ = (UniqueConstraint("snap_date", "engineer_id", "horizon"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    snap_date: Mapped[date] = mapped_column(Date)
    engineer_id: Mapped[int] = mapped_column(ForeignKey("engineers.id", ondelete="CASCADE"))
    horizon: Mapped[str] = mapped_column(String(16))
    capacity: Mapped[float] = mapped_column(Float)
    load: Mapped[float] = mapped_column(Float)
    utilization: Mapped[float | None] = mapped_column(Float)
