"""PM-шар: прогноз дат (CPM), здоров'я проєктів, сигнали для втручання."""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.core.calendar import day_capacity
from app.core.cpm import CpmTask, backward, forward
from app.core.health import HealthInput, assess
from app.db.models import PROJECT_STATUS_LABELS, Engineer, Project, Skill, Task
from app.services.loadcalc import build_calendar, compute_load, holidays_set, task_remaining

OPEN = lambda t: t.status not in ("done", "cancelled")  # noqa: E731


class PMContext:
    """Усе, що потрібно для розрахунків, зібране один раз на запит."""

    def __init__(self, db: Session, settings: dict, today: date | None = None):
        self.db, self.s = db, settings
        self.today = today or date.today()
        self.holidays = holidays_set(db)
        self.weekend = list(settings["weekend_days"])
        self.engineers = {e.id: e for e in db.query(Engineer).all()}
        self.cals = {i: build_calendar(e) for i, e in self.engineers.items()}
        self.tasks = {t.id: t for t in db.query(Task).all()}
        self.projects = {p.id: p for p in db.query(Project).all()}
        self.skills = {s.id: s.name for s in db.query(Skill).all()}
        self.load = compute_load(db, settings, today=self.today)
        self.week_u = {e["id"]: e["horizons"]["week"]["u"] for e in self.load["engineers"]}
        self._cap: dict[tuple, float] = {}
        default_daily = float(settings["default_hours_per_day"]) * float(settings["default_focus"])
        self.default_daily = default_daily
        self.cpm = self._run_cpm()

    def cap(self, eid: int | None, d: date) -> float:
        key = (eid, d)
        if key not in self._cap:
            if eid is None or eid not in self.cals:
                wd = d.weekday() not in self.weekend and d not in self.holidays
                self._cap[key] = self.default_daily if wd else 0.0
            else:
                self._cap[key] = day_capacity(self.cals[eid], d, self.holidays, self.weekend).value
        return self._cap[key]

    def cap_between(self, eid: int | None, a: date, b: date) -> float:
        return sum(self.cap(eid, a + timedelta(days=i)) for i in range((b - a).days + 1)) if b >= a else 0.0

    def _run_cpm(self):
        ct = {}
        for t in self.tasks.values():
            if t.status == "cancelled":
                continue
            ct[t.id] = CpmTask(
                id=t.id, remaining=task_remaining(t, self.s), start=t.start_date,
                deps=[d.depends_on_id for d in t.dependencies if d.depends_on_id in self.tasks
                      and self.tasks[d.depends_on_id].status != "cancelled"],
                assignee_id=t.assignee_id, done=t.status == "done", completed_at=t.completed_at, deadline=t.deadline,
            )
        self.cpm_tasks = ct
        res = forward(ct, self.today, self.cap)
        self.project_end = {}
        for pid in list(self.projects) + [None]:
            ids = {i for i in ct if self.tasks[i].project_id == pid}
            if ids:
                self.project_end[pid] = backward(ct, res, ids)
        return res

    # ---------- проєкти ----------
    def project_summary(self, p: Project, visible: set[int] | None = None) -> dict:
        ts = [t for t in self.tasks.values() if t.project_id == p.id and t.status != "cancelled"]
        open_ = [t for t in ts if OPEN(t)]
        done = [t for t in ts if t.status == "done"]
        rem = sum(task_remaining(t, self.s) or 0 for t in open_)
        act = sum(t.actual_hours or 0 for t in ts)
        overdue = [t for t in open_ if t.deadline and t.deadline < self.today]
        blocked = [t for t in open_ if t.status == "blocked" or any(b.active for b in t.blockers)]
        ends = [self.cpm[t.id].ef for t in open_ if self.cpm.get(t.id) and self.cpm[t.id].ef]
        forecast = max(ends) if ends else None
        crit_over = []
        for t in open_:
            r = self.cpm.get(t.id)
            if r and r.critical and t.assignee_id and (self.week_u.get(t.assignee_id) or 0) > 1.0:
                crit_over.append((t.id, t.title, self.engineers[t.assignee_id].name))
        hi = HealthInput(
            start=p.start_date, deadline=p.deadline, actual_hours=act, remaining_hours=rem, forecast_finish=forecast,
            overdue=[(t.id, t.title, t.priority) for t in overdue], blocked=[(t.id, t.title) for t in blocked],
            critical_overloaded=crit_over,
            no_estimate=sum(1 for t in open_ if task_remaining(t, self.s) is None),
            unassigned=sum(1 for t in open_ if t.assignee_id is None),
        )
        health = assess(hi, self.today, float(self.s["health_sv_amber"]), float(self.s["health_sv_red"]))
        if p.status == "done":
            health.rag = "done"
        members = sorted({t.assignee_id for t in ts if t.assignee_id})
        critical = [t.id for t in open_ if self.cpm.get(t.id) and self.cpm[t.id].critical]
        return {
            "id": p.id, "name": p.name, "color": p.color, "status": p.status,
            "status_label": PROJECT_STATUS_LABELS.get(p.status, p.status),
            "description": p.description, "department_id": p.department_id, "owner_id": p.owner_id,
            "start_date": iso(p.start_date), "deadline": iso(p.deadline), "priority": p.priority,
            "tasks_total": len(ts), "tasks_done": len(done), "tasks_open": len(open_),
            "overdue": len(overdue), "blocked": len(blocked), "members": members,
            "hours_actual": round(act, 1), "hours_remaining": round(rem, 1),
            "forecast_finish": iso(forecast), "critical_task_ids": critical,
            "health": health.as_dict(),
            "health_formula": {
                "formula": (f"Прогрес = {act:.0f} / ({act:.0f} + {rem:.0f}) = "
                            f"{(health.progress or 0) * 100:.0f}%; минуло часу {((health.elapsed or 0) * 100):.0f}%"),
                "inputs": {"фактичні години": round(act, 1), "залишок годин": round(rem, 1),
                           "старт": iso(p.start_date), "дедлайн": iso(p.deadline), "прогноз завершення": iso(forecast)},
                "note": "Прогноз — оптимістичний (без черги задач у людини): нижня межа дати.",
            },
        }

    def gantt_rows(self, project_ids: set[int | None] | None, visible: set[int] | None) -> list[dict]:
        rows = []
        for t in sorted(self.tasks.values(), key=lambda x: (x.project_id or 0, x.start_date or self.today, x.id)):
            if t.status == "cancelled":
                continue
            if project_ids is not None and t.project_id not in project_ids:
                continue
            if visible is not None and t.id not in visible:
                continue
            r = self.cpm.get(t.id)
            rows.append({
                "id": t.id, "title": t.title, "project_id": t.project_id, "assignee_id": t.assignee_id,
                "status": t.status, "priority": t.priority,
                "start_date": iso(t.start_date), "deadline": iso(t.deadline),
                "es": iso(r.es) if r else None, "ef": iso(r.ef) if r else None,
                "ls": iso(r.ls) if r else None, "lf": iso(r.lf) if r else None,
                "float_days": r.float_days if r else None, "critical": bool(r and r.critical),
                "driver": r.driver if r else None, "flags": r.flags if r else [],
                "deps": [d.depends_on_id for d in t.dependencies],
                "remaining": task_remaining(t, self.s), "actual_hours": t.actual_hours,
                "late_forecast": bool(r and r.ef and t.deadline and r.ef > t.deadline and OPEN(t)),
            })
        return rows

    # ---------- сигнали для втручання ----------
    def signals(self) -> list[dict]:
        out: list[dict] = []
        hot = int(self.s["hot_days"])
        free_u = float(self.s["free_u"])
        name = lambda eid: self.engineers[eid].name if eid in self.engineers else "—"  # noqa: E731

        # 1) не встигає: залишок більший за ємність виконавця до дедлайну
        for t in self.tasks.values():
            if not OPEN(t) or not t.deadline or t.deadline < self.today:
                continue
            rem = task_remaining(t, self.s)
            if rem is None or rem <= 0:
                continue
            avail = self.cap_between(t.assignee_id, max(self.today, t.start_date or self.today), t.deadline)
            if rem > avail + 1e-9:
                out.append(self._sig(
                    "red" if t.priority <= 2 else "amber", "deadline",
                    f"#{t.id} «{t.title}» не встигає: потрібно {rem:.0f} год, а в {name(t.assignee_id)} до "
                    f"{t.deadline:%d.%m} лише {avail:.0f} год ємності (навіть без інших задач)",
                    "Перенесіть дедлайн, дайте помічника або зменште обсяг", [t.id],
                    {"formula": f"{rem:.1f} год > {avail:.1f} год",
                     "inputs": {"залишок": rem, "ємність до дедлайну": round(avail, 1)}}))

        # 2) прострочені
        for t in self.tasks.values():
            if OPEN(t) and t.deadline and t.deadline < self.today:
                late = (self.today - t.deadline).days
                crit = self.cpm.get(t.id) and self.cpm[t.id].critical
                out.append(self._sig(
                    "red", "overdue",
                    f"#{t.id} «{t.title}» прострочена на {late} дн. ({name(t.assignee_id)})"
                    + (" — на критичному шляху проєкту" if crit else ""),
                    "Узгодьте нову дату з виконавцем і оновіть задачу", [t.id]))

        # 3) блокери на критичному шляху
        for t in self.tasks.values():
            if not OPEN(t):
                continue
            r = self.cpm.get(t.id)
            if (t.status == "blocked" or any(b.active for b in t.blockers)) and r:
                lvl = "red" if r.critical else "amber"
                owners = ", ".join(b.owner for b in t.blockers if b.active and b.owner) or "не призначено"
                out.append(self._sig(lvl, "blocked",
                                     f"#{t.id} «{t.title}» заблокована" + (" і лежить на критичному шляху" if r.critical else ""),
                                     f"Зніміть блокер (відповідальний: {owners})", [t.id]))

        # 4) перевантажені люди → кому передати
        for e in self.load["engineers"]:
            u = e["horizons"]["week"]["u"]
            if u is None or u <= 1.0:
                continue
            cand = self._reassign_candidate(e["id"], free_u)
            if cand:
                t, c, cu, lvl = cand
                out.append(self._sig(
                    "amber", "overload",
                    f"{e['name']}: тиждень {u * 100:.0f}%. Кандидат на передачу — #{t.id} «{t.title}» "
                    f"({task_remaining(t, self.s) or 0:.0f} год)",
                    f"Передати → {self.engineers[c].name} (тиждень {cu * 100:.0f}%, навичка {lvl})", [t.id],
                    {"formula": f"U тижня {e['name']} = {u * 100:.0f}% > 100%",
                     "inputs": {"кандидат": self.engineers[c].name, "U кандидата": f"{cu * 100:.0f}%",
                                "критерій": f"U < {free_u * 100:.0f}% і рівень навичок ≥ потрібного"}},
                    suggest={"task_id": t.id, "assignee_id": c}))
            else:
                out.append(self._sig("amber", "overload",
                                     f"{e['name']}: тиждень {u * 100:.0f}%, вільного кандидата з потрібними навичками немає",
                                     "Перенесіть дедлайн некритичної задачі або плануйте найм/навчання", []))

        # 5) термінові без виконавця
        for t in self.tasks.values():
            if OPEN(t) and t.assignee_id is None and t.deadline and (t.deadline - self.today).days <= 14:
                out.append(self._sig("amber", "unassigned",
                                     f"#{t.id} «{t.title}» без виконавця, дедлайн {t.deadline:%d.%m}",
                                     "Призначте виконавця", [t.id]))

        order = {"red": 0, "amber": 1, "green": 2}
        out.sort(key=lambda x: (order[x["level"]], x["kind"]))
        return out

    def _reassign_candidate(self, eid: int, free_u: float):
        tasks = [t for t in self.tasks.values() if t.assignee_id == eid and t.status in ("planned", "backlog")]
        tasks.sort(key=lambda t: (-t.priority, -(t.deadline or self.today).toordinal()))
        for t in tasks:
            if self.cpm.get(t.id) and self.cpm[t.id].critical:
                continue
            req = {s.skill_id: s.min_level for s in t.skills}
            best = None
            for cid, ce in self.engineers.items():
                if cid == eid or not ce.active:
                    continue
                cu = self.week_u.get(cid)
                if cu is None or cu >= free_u:
                    continue
                lv = {s.skill_id: s.level for s in ce.skills}
                if all(lv.get(sid, 0) >= ml for sid, ml in req.items()):
                    if best is None or cu < best[2]:
                        weakest = min((lv.get(sid, 0) for sid in req), default=None)
                        best = (t, cid, cu, f"≥ {weakest}" if weakest is not None else "не потрібна")
            if best:
                return best
        return None

    @staticmethod
    def _sig(level, kind, text, action, task_ids, explain=None, suggest=None):
        return {"level": level, "kind": kind, "text": text, "action": action, "task_ids": task_ids,
                "explain": explain, "suggest": suggest}


def iso(d):
    return d.isoformat() if d else None
