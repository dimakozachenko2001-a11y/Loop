"""API: ролі перевіряються на сервері, валідація, історія, імпорт/експорт, WebSocket."""
import io

from openpyxl import load_workbook

from tests.conftest import login

PRIVATE = ("hourly_rate", "overtime_mult", "delay_cost_per_day")


def _task_body(**kw):
    b = {"title": "Нова", "est_opt": 2, "est_real": 4, "est_pess": 8, "status": "planned"}
    b.update(kw)
    return b


def test_requires_login(client):
    assert client.get("/api/tasks").status_code == 401
    assert client.get("/api/load").status_code == 401


def test_bad_password(client):
    assert client.post("/api/auth/login", json={"login": "admin", "password": "x"}).status_code == 401


def test_manager_sees_private_fields(client):
    login(client)
    engs = client.get("/api/engineers").json()
    assert len(engs) == 6 and "hourly_rate" in engs[0]
    tasks = client.get("/api/tasks").json()
    assert len([t for t in tasks if t["status"] != "done"]) == 25 and "delay_cost_per_day" in tasks[0]


def test_engineer_does_not_receive_private_fields(client):
    me = login(client, "olena")
    engs = client.get("/api/engineers").json()
    assert [e["id"] for e in engs] == [me["engineer_id"]]
    tasks = client.get("/api/tasks").json()
    assert tasks and all(t["assignee_id"] == me["engineer_id"] for t in tasks)
    raw = client.get("/api/engineers").text + client.get("/api/tasks").text + client.get("/api/load").text
    for f in PRIVATE:
        assert f not in raw


def test_engineer_forbidden_actions(client):
    me = login(client, "olena")
    other = [i for i in range(1, 7) if i != me["engineer_id"]][0]
    assert client.get(f"/api/engineers/{other}").status_code == 403
    assert client.get("/api/settings").status_code == 403
    assert client.put("/api/settings/default_focus", json={"value": 0.5}).status_code == 403
    assert client.post("/api/tasks", json=_task_body()).status_code == 403
    assert client.put("/api/tasks/1", json=_task_body()).status_code == 403
    assert client.get("/api/export/engineers").status_code == 403
    assert client.get("/api/export/tasks").status_code == 403
    assert client.get("/api/changelog").status_code == 403
    # Чужа задача — не можна навіть оновити прогрес
    client.post("/api/auth/logout")
    login(client)
    foreign = next(t for t in client.get("/api/tasks").json() if t["assignee_id"] not in (None, me["engineer_id"]))
    client.post("/api/auth/logout")
    login(client, "olena")
    assert client.patch(f"/api/tasks/{foreign['id']}/progress", json={"status": "done"}).status_code == 403
    assert client.get(f"/api/tasks/{foreign['id']}").status_code == 403


def test_engineer_updates_own_progress(client):
    me = login(client, "olena")
    t = client.get("/api/tasks").json()[0]
    r = client.patch(f"/api/tasks/{t['id']}/progress", json={"status": "done", "actual_hours": 20})
    assert r.status_code == 200 and r.json()["remaining_hours"] == 0
    assert "delay_cost_per_day" not in r.json()
    assert me["engineer_id"] == t["assignee_id"]


def test_engineer_load_only_self(client):
    me = login(client, "andrii")
    j = client.get("/api/load").json()
    assert [e["id"] for e in j["engineers"]] == [me["engineer_id"]]
    assert j["unassigned"] == []


def test_load_structure_and_zero_capacity(client):
    login(client)
    j = client.get("/api/load").json()
    assert len(j["engineers"]) == 6
    e = j["engineers"][0]
    assert set(e["horizons"]) == {"today", "week", "two_weeks", "month"}
    for d in e["days"]:
        if d["capacity"] == 0:
            assert d["u"] is None and d["zone"] in ("unavailable", "idle")
        assert "formula" in d["explain"]["capacity"] and "formula" in d["explain"]["u"]


def test_sanity_new_task_does_not_reduce_utilization(client):
    login(client)
    before = client.get("/api/load?today=2026-11-30").json()
    eid = before["engineers"][1]["id"]
    r = client.post("/api/tasks", json=_task_body(assignee_id=eid, start_date="2026-11-30", deadline="2026-12-10"))
    assert r.status_code == 200
    after = client.get("/api/load?today=2026-11-30").json()
    b = next(e for e in before["engineers"] if e["id"] == eid)
    a = next(e for e in after["engineers"] if e["id"] == eid)
    for k in b["horizons"]:
        assert a["horizons"][k]["load"] >= b["horizons"][k]["load"]
    assert a["horizons"]["two_weeks"]["load"] > b["horizons"]["two_weeks"]["load"]


def test_cycle_rejected(client):
    login(client)
    t1 = client.post("/api/tasks", json=_task_body(title="A")).json()
    t2 = client.post("/api/tasks", json=_task_body(title="B", depends_on=[t1["id"]])).json()
    r = client.put(f"/api/tasks/{t1['id']}", json=_task_body(title="A", depends_on=[t2["id"]]))
    assert r.status_code == 400 and "Циклічна" in r.json()["detail"]
    r = client.put(f"/api/tasks/{t1['id']}", json=_task_body(title="A", depends_on=[t1["id"]]))
    assert r.status_code == 400


def test_estimate_validation(client):
    login(client)
    assert client.post("/api/tasks", json=_task_body(est_opt=10, est_real=4, est_pess=8)).status_code == 422
    r = client.post("/api/tasks", json={"title": "Без оцінки"})
    assert r.status_code == 200
    t = client.get(f"/api/tasks/{r.json()['id']}").json()
    assert t["needs_estimate"] is True


def test_settings_validation_and_changelog(client):
    login(client)
    assert client.put("/api/settings/zones", json={"value": [0.9, 0.8, 1, 1.2]}).status_code == 400
    assert client.put("/api/settings/k_load", json={"value": [[1, 0]]}).status_code == 400
    assert client.put("/api/settings/unknown", json={"value": 1}).status_code == 400
    assert client.put("/api/settings/zones", json={"value": [0.6, 0.8, 1.0, 1.3]}).status_code == 200
    s = {x["key"]: x for x in client.get("/api/settings").json()}
    assert s["zones"]["value"] == [0.6, 0.8, 1.0, 1.3] and s["zones"]["default"] == [0.7, 0.85, 1.0, 1.2]
    assert client.get("/api/load").json()["zones"] == [0.6, 0.8, 1.0, 1.3]
    log = client.get("/api/changelog?entity=setting").json()
    assert log and log[0]["field"] == "zones"
    assert client.post("/api/settings/zones/reset").status_code == 200


def test_export_import_roundtrip_xlsx(client):
    login(client)
    r = client.get("/api/export/tasks?fmt=xlsx")
    assert r.status_code == 200
    wb = load_workbook(io.BytesIO(r.content))
    ws = wb.active
    header = [c.value for c in ws[1]]
    title_col = header.index("Назва") + 1
    ws.cell(row=2, column=title_col, value="Перейменована")
    buf = io.BytesIO()
    wb.save(buf)
    total = len(client.get("/api/tasks").json())
    r = client.post("/api/import/tasks", files={"file": ("t.xlsx", buf.getvalue())})
    assert r.status_code == 200, r.text
    assert r.json() == {"created": 0, "updated": total}
    assert client.get("/api/tasks/1").json()["title"] == "Перейменована"
    assert len(client.get("/api/tasks/1").json()["depends_on"]) == 0
    assert client.get("/api/tasks/2").json()["depends_on"] == [1]


def test_import_csv_bad_row_changes_nothing(client):
    login(client)
    csv = "Назва;Оцінка оптимістична;Оцінка реальна;Оцінка песимістична;Виконавець\n" \
          "Добра;1;2;3;Олена Коваль\nПогана;5;2;1;Олена Коваль\n"
    total = len(client.get("/api/tasks").json())
    r = client.post("/api/import/tasks", files={"file": ("t.csv", csv.encode("utf-8"))})
    assert r.status_code == 400
    assert len(client.get("/api/tasks").json()) == total
    r = client.post("/api/import/tasks", files={"file": ("t.csv", csv.split("Погана")[0].encode("utf-8"))})
    assert r.status_code == 200 and r.json()["created"] == 1


def test_export_import_engineers_csv(client):
    login(client)
    r = client.get("/api/export/engineers?fmt=csv")
    assert r.status_code == 200 and "Навичка: Прошивка" in r.text
    r = client.post("/api/import/engineers", files={"file": ("e.csv", r.content)})
    assert r.status_code == 200 and r.json() == {"created": 0, "updated": 6}


def test_websocket_broadcast(client):
    login(client)
    with client.websocket_connect("/ws") as ws:
        client.patch("/api/tasks/1/progress", json={"actual_hours": 9})
        msg = ws.receive_json()
        assert msg == {"entity": "task", "action": "updated", "id": 1}


def test_websocket_requires_login(client):
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws") as ws:
            ws.receive_text()


def test_backup(client):
    login(client)
    r = client.post("/api/backups")
    assert r.status_code == 200
    assert any(b["file"] == r.json()["file"] for b in client.get("/api/backups").json())


# ---------------- PM: проєкти, Gantt, сигнали, аналітика, відділи ----------------
def test_projects_overview_and_gantt(client):
    login(client)
    po = client.get("/api/projects/overview").json()
    assert len(po["projects"]) == 4
    p = po["projects"][0]
    assert p["health"]["rag"] in ("green", "amber", "red") and p["health"]["reasons"]
    assert "formula" in p["health_formula"]
    g = client.get("/api/gantt?project_id=1").json()
    assert g["rows"] and all(r["project_id"] == 1 for r in g["rows"])
    assert any(r["critical"] for r in g["rows"])
    assert all(r["ef"] is None or r["es"] <= r["ef"] for r in g["rows"])
    assert "budget" in client.get("/api/projects").json()[0]


def test_engineer_pm_restrictions(client):
    me = login(client, "iryna")
    po = client.get("/api/projects/overview").json()
    assert all(p.get("my_tasks", 0) > 0 for p in po["projects"])
    rows = client.get("/api/gantt").json()["rows"]
    assert rows and all(r["assignee_id"] == me["engineer_id"] for r in rows)
    for url in ("/api/signals", "/api/analytics", "/api/activity"):
        assert client.get(url).status_code == 403
    assert client.patch("/api/tasks/1/quick", json={"priority": 1}).status_code == 403
    assert client.post("/api/departments", json={"name": "X"}).status_code == 403
    raw = client.get("/api/projects").text + client.get("/api/departments").text
    assert "budget" not in raw
    foreign = 1  # задача Олени
    assert client.get(f"/api/tasks/{foreign}/context").status_code == 403


def test_signals_and_analytics(client):
    login(client)
    s = client.get("/api/signals").json()["signals"]
    assert s and all(x["level"] in ("red", "amber") and x["text"] and x["action"] for x in s)
    assert s[0]["level"] == "red"   # спершу найгірші
    a = client.get("/api/analytics?days=30").json()
    k = a["kpi"]
    assert k["done"] >= 1 and 0 <= k["on_time"] <= 1 and k["estimate_n"] >= 5
    assert {"trend", "week_days", "departments", "estimate_by_type"} <= set(a)
    assert len(a["trend"]) == 12 and len(a["week_days"]) == 7
    assert client.get("/api/analytics?days=0").status_code == 400


def test_quick_update_completed_at_and_activity(client):
    login(client)
    r = client.patch("/api/tasks/2/quick", json={"start_date": "2026-12-01", "deadline": "2026-12-20", "fields": ["start_date", "deadline"]})
    assert r.status_code == 200 and r.json()["deadline"] == "2026-12-20"
    assert client.patch("/api/tasks/2/quick", json={"start_date": "2026-12-21", "fields": ["start_date"]}).status_code == 400
    assert client.patch("/api/tasks/2/quick", json={"fields": ["title"]}).status_code == 400
    r = client.patch("/api/tasks/2/quick", json={"status": "done", "fields": ["status"]}).json()
    assert r["completed_at"] and r["remaining_hours"] == 0
    r = client.patch("/api/tasks/2/quick", json={"status": "in_progress", "fields": ["status"]}).json()
    assert r["completed_at"] is None
    r = client.patch("/api/tasks/2/quick", json={"assignee_id": None, "fields": ["assignee_id"]}).json()
    assert r["assignee_id"] is None
    feed = client.get("/api/activity").json()
    assert feed and "#2" in feed[0]["text"]
    ctx = client.get("/api/tasks/9/context").json()
    assert {"forecast", "predecessors", "successors", "history"} <= set(ctx)
    assert [p["id"] for p in ctx["predecessors"]] == [3, 4]


def test_departments_crud(client):
    login(client)
    r = client.post("/api/departments", json={"name": "Логістика", "icon": "🚚", "budget": 1000, "head_id": 1})
    assert r.status_code == 200
    did = r.json()["id"]
    assert client.post("/api/departments", json={"name": "Логістика"}).status_code == 400
    assert client.put(f"/api/departments/{did}", json={"name": "Логістика", "head_id": 999}).status_code == 400
    eng = client.get("/api/engineers/2").json()
    body = {k: eng[k] for k in ("name", "role_title", "hours_per_day", "focus", "hourly_rate", "overtime_mult", "wip_limit", "active")}
    assert client.put("/api/engineers/2", json={**body, "department_id": did}).status_code == 200
    assert client.delete(f"/api/departments/{did}").status_code == 200
    assert client.get("/api/engineers/2").json()["department_id"] is None
