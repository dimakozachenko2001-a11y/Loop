import { api, daysBetween, esc, explainHTML, fmtDate, formData, modal, num, opt, pct, plural, prioPill, statusPill, toast } from "../ui.js";
import { deptName, engName, isManager, state, statusLabel } from "../app.js";
import { openTask } from "../drawer.js";
import { drawGantt } from "./gantt.js";

const RAG_T = { green: "У графіку", amber: "Є ризики", red: "Потрібне втручання", done: "Завершено" };
const PS = { planning: "Планування", active: "В роботі", on_hold: "Призупинено", done: "Завершено" };
const filt = { st: "", q: "" };

export async function render(main, args) {
  if (args[0]) return detail(main, +args[0]);
  const { projects, today } = await api("/api/projects/overview");
  const list = projects.filter((p) => (!filt.st || p.status === filt.st) && (!filt.q || p.name.toLowerCase().includes(filt.q.toLowerCase())));
  const cnt = (k) => projects.filter((p) => p.status === k).length;
  const red = projects.filter((p) => p.health.rag === "red").length, amber = projects.filter((p) => p.health.rag === "amber").length;

  main.innerHTML = `<div class="page-head"><h2>Проєкти</h2>
      <span class="rag rag-red">${red} потребують втручання</span><span class="rag rag-amber">${amber} з ризиками</span>
      <span class="spacer"></span><div class="search"><input id="pq" placeholder="Пошук проєкту…" value="${esc(filt.q)}"></div>
      ${isManager() ? `<button class="btn primary" id="newp">+ Новий проєкт</button>` : ""}</div>
    <div class="pills">${[["", "Усі", projects.length], ...Object.entries(PS).map(([k, l]) => [k, l, cnt(k)])].map(([k, l, n]) =>
      `<button data-st="${k}" class="${filt.st === k ? "active" : ""}">${l} (${n})</button>`).join("")}</div>
    <div class="g2" style="grid-template-columns:repeat(auto-fill,minmax(440px,1fr))">${list.map((p) => card(p, today)).join("") || '<div class="muted">Немає проєктів</div>'}</div>`;
  main.querySelectorAll("[data-st]").forEach((b) => b.onclick = () => { filt.st = b.dataset.st; render(main, args); });
  const q = main.querySelector("#pq");
  q.oninput = () => { filt.q = q.value; render(main, args).then(() => { const n = main.querySelector("#pq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); };
  main.querySelectorAll("[data-p]").forEach((c) => c.onclick = () => { location.hash = `#/projects/${c.dataset.p}`; });
  main.querySelector("#newp")?.addEventListener("click", () => editProject(null));
}

function card(p, today) {
  const h = p.health, prog = h.progress ?? 0;
  const late = p.forecast_finish && p.deadline && p.forecast_finish > p.deadline;
  return `<div class="card proj-card" data-p="${p.id}" style="--pc:${p.color}">
    <div class="row"><h3>${esc(p.name)}</h3><span class="spacer"></span><span class="pill ps-${p.status}">${PS[p.status]}</span>
      <span class="rag rag-${h.rag}">${RAG_T[h.rag]}</span></div>
    <div class="small muted" style="margin-top:3px">${esc(deptName(p.department_id))} · відповідальний ${esc(engName(p.owner_id))} · старт ${fmtDate(p.start_date)}</div>
    <div class="prog-row"><span>Прогрес (за годинами)</span><span>${pct(prog)}${h.elapsed !== null ? ` <span class="muted">/ минуло часу ${pct(h.elapsed)}</span>` : ""}</span></div>
    <div class="track dual"><i style="width:${Math.round(prog * 100)}%;background:${p.color}"></i>
      ${h.elapsed !== null ? `<span class="elapsed" style="left:${Math.round(h.elapsed * 100)}%" title="Скільки часу проєкту минуло"></span>` : ""}</div>
    <div class="proj-meta">
      <span>📋 <b>${p.tasks_done}/${p.tasks_total}</b> задач</span><span>👥 <b>${p.members.length}</b> ${plural(p.members.length, "учасник", "учасники", "учасників")}</span>
      <span>📅 до <b>${fmtDate(p.deadline)}</b></span>
      <span>🔮 прогноз <b class="${late ? "danger-t" : ""}">${fmtDate(p.forecast_finish)}</b></span>
      ${p.overdue ? `<span class="danger-t">⚠️ ${p.overdue} ${plural(p.overdue, "прострочена", "прострочені", "прострочених")}</span>` : ""}
      ${p.blocked ? `<span class="warn">⛔ ${p.blocked} заблоковано</span>` : ""}
      ${!p.overdue && !p.blocked && h.rag === "green" ? `<span class="ok-t">✅ В графіку</span>` : ""}</div>
    ${h.rag !== "green" && h.rag !== "done" ? `<div class="small" style="margin-top:10px;color:var(--text2)">→ ${esc(h.reasons[0]?.text || "")}</div>` : ""}
  </div>`;
}

async function detail(main, id) {
  const [{ projects, today }, gantt] = await Promise.all([api("/api/projects/overview"), api(`/api/gantt?project_id=${id}`)]);
  const p = projects.find((x) => x.id === id);
  if (!p) { main.innerHTML = `<div class="card">Проєкт не знайдено або немає доступу</div>`; return; }
  const h = p.health;
  const tasks = state.tasks.filter((t) => t.project_id === id).sort((a, b) => (a.status === "done") - (b.status === "done") || (a.deadline || "9").localeCompare(b.deadline || "9"));
  const late = p.forecast_finish && p.deadline && p.forecast_finish > p.deadline;
  const left = p.deadline ? daysBetween(today, p.deadline) : null;
  const members = p.members.map((mid) => state.load.engineers.find((e) => e.id === mid)).filter(Boolean);

  main.innerHTML = `<div class="card row" style="border-left:5px solid ${p.color};margin-bottom:14px">
      <div style="flex:1;min-width:240px"><div class="row"><h2 style="margin:0;font-size:19px">${esc(p.name)}</h2>
        <span class="pill ps-${p.status}">${PS[p.status]}</span><span class="rag rag-${h.rag}">${RAG_T[h.rag]}</span>${prioPill(p.priority)}</div>
        <div class="muted small" style="margin-top:4px">${esc(p.description || "")}</div>
        <div class="small muted" style="margin-top:4px">${esc(deptName(p.department_id))} · відповідальний <b>${esc(engName(p.owner_id))}</b></div></div>
      <a class="btn" href="#/projects">← Усі проєкти</a><a class="btn" href="#/gantt/${p.id}">📐 Повний Gantt</a>
      ${isManager() ? `<button class="btn primary" id="editp">Змінити</button>` : ""}</div>

    <div class="kpi-row">
      <div class="kpi" id="kProg"><div class="kpi-lbl">📈 Прогрес</div><div class="kpi-val c-blue">${pct(h.progress ?? 0)}</div><div class="kpi-sub">минуло часу ${h.elapsed === null ? "—" : pct(h.elapsed)}</div></div>
      <div class="kpi"><div class="kpi-lbl">✅ Задачі</div><div class="kpi-val">${p.tasks_done}/${p.tasks_total}</div><div class="kpi-sub">${p.tasks_open} відкритих</div></div>
      <div class="kpi"><div class="kpi-lbl">📅 Дедлайн</div><div class="kpi-val ${left !== null && left < 0 ? "c-red" : ""}" style="font-size:20px">${fmtDate(p.deadline)}</div><div class="kpi-sub">${left === null ? "" : left >= 0 ? `залишилось ${left} дн.` : `минув ${-left} дн. тому`}</div></div>
      <div class="kpi"><div class="kpi-lbl">🔮 Прогноз завершення</div><div class="kpi-val ${late ? "c-red" : "c-green"}" style="font-size:20px">${fmtDate(p.forecast_finish)}</div><div class="kpi-sub">${late ? `на ${daysBetween(p.deadline, p.forecast_finish)} дн. пізніше` : "встигаємо (оптимістично)"}</div></div>
      <div class="kpi"><div class="kpi-lbl">⏱ Години</div><div class="kpi-val">${num(p.hours_actual, 0)}</div><div class="kpi-sub">виконано · ще ${num(p.hours_remaining, 0)} год</div></div>
      <div class="kpi"><div class="kpi-lbl">🔥 Критичний шлях</div><div class="kpi-val c-orange">${p.critical_task_ids.length}</div><div class="kpi-sub">задач без резерву часу</div></div>
    </div>

    <div class="g32">
      <div class="card"><div class="card-title">Чому такий статус і що робити</div>
        ${h.reasons.map((r) => `<div class="sig sig-${r.level}"><span class="ico">${r.level === "red" ? "🔴" : r.level === "amber" ? "🟡" : "🟢"}</span>
          <div class="txt">${esc(r.text)}${r.action ? `<div class="act">→ ${esc(r.action)}</div>` : ""}
          ${r.task_ids.length ? `<div class="btns">${r.task_ids.slice(0, 6).map((t) => `<button class="btn small" data-open="${t}">#${t}</button>`).join("")}</div>` : ""}</div></div>`).join("")}</div>
      <div class="card"><div class="card-title">Команда проєкту</div>
        ${members.map((e) => `<div class="lbar" data-eng="${e.id}"><div class="who">${esc(e.name)}<small>${tasks.filter((t) => t.assignee_id === e.id && !["done", "cancelled"].includes(t.status)).length} відкритих задач тут</small></div>
          <div class="track"><i class="f-${e.horizons.week.zone}" style="width:${Math.min(100, Math.round((e.horizons.week.u ?? 0) * 100))}%"></i></div>
          <div class="pct t-${e.horizons.week.zone}">${pct(e.horizons.week.u)}</div></div>`).join("") || '<p class="muted">Нікого не призначено</p>'}
        <p class="small muted" style="margin:8px 0 0">Завантаження на тиждень з урахуванням усіх проєктів людини.</p></div>
    </div>

    <div class="card" style="margin-bottom:14px"><div class="card-title">Графік (Gantt)<span class="spacer"></span><span class="small muted">клік по задачі — деталі</span></div><div id="pg"></div></div>

    <div class="card table-card"><div class="card-title" style="padding:12px 10px 0">Задачі проєкту</div><table class="t"><thead><tr>
      <th>ID</th><th>Задача</th><th>Виконавець</th><th>Статус</th><th>Пріоритет</th><th>Дедлайн</th><th>Прогноз</th><th class="num">Залишок</th></tr></thead><tbody>
      ${tasks.map((t) => { const g = gantt.rows.find((r) => r.id === t.id); return `<tr data-open="${t.id}" style="cursor:pointer">
        <td><span class="tid">#${t.id}</span></td><td><b>${esc(t.title)}</b>${g?.critical ? ' <span class="pill z-critical">критичний</span>' : ""}</td>
        <td>${esc(engName(t.assignee_id))}</td><td>${statusPill(t.status, statusLabel(t.status))}</td><td>${prioPill(t.priority)}</td>
        <td class="${t.deadline && t.deadline < today && t.status !== "done" ? "danger-t" : ""}">${fmtDate(t.deadline)}</td>
        <td class="${g?.late_forecast ? "danger-t" : ""}">${t.status === "done" ? "✓ " + fmtDate(t.completed_at) : fmtDate(g?.ef)}</td>
        <td class="num">${num(t.remaining_effective)}</td></tr>`; }).join("")}</tbody></table></div>`;

  drawGantt(main.querySelector("#pg"), gantt, { group: false });
  main.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => openTask(+b.dataset.open));
  main.querySelectorAll("[data-eng]").forEach((b) => b.onclick = () => { location.hash = `#/engineers/${b.dataset.eng}`; });
  main.querySelector("#kProg").onclick = () => modal(`<h2>Прогрес проєкту</h2>${explainHTML(p.health_formula)}
    <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`);
  main.querySelector("#editp")?.addEventListener("click", () => editProject(state.projects.find((x) => x.id === id)));
}

export function editProject(p) {
  const v = p || { color: "#3b6cf8", status: "active", priority: 3, budget: 0, active: true };
  modal(`<h2>${p ? esc(p.name) : "Новий проєкт"}</h2><form id="pf" class="form-grid">
      <label class="f" style="grid-column:1/-1">Назва<input name="name" value="${esc(v.name)}" required></label>
      <label class="f">Статус<select name="status">${Object.entries(PS).map(([k, l]) => opt(k, l, v.status)).join("")}</select></label>
      <label class="f">Пріоритет<select name="priority" data-type="int">${[[1, "Критичний"], [2, "Високий"], [3, "Середній"], [4, "Низький"]].map(([k, l]) => opt(k, l, v.priority)).join("")}</select></label>
      <label class="f">Відділ<select name="department_id" data-type="int"><option value="">—</option>${state.departments.map((d) => opt(d.id, d.name, v.department_id)).join("")}</select></label>
      <label class="f">Відповідальний<select name="owner_id" data-type="int"><option value="">—</option>${state.engineers.map((e) => opt(e.id, e.name, v.owner_id)).join("")}</select></label>
      <label class="f">Старт<input type="date" name="start_date" value="${v.start_date ?? ""}"></label>
      <label class="f">Дедлайн<input type="date" name="deadline" value="${v.deadline ?? ""}"></label>
      <label class="f">Бюджет, ${esc(state.meta.currency)}<input type="number" min="0" name="budget" value="${v.budget ?? 0}"></label>
      <label class="f">Колір<input type="color" name="color" value="${esc(v.color)}"></label>
      <label class="f" style="grid-column:1/-1">Опис<textarea name="description" rows="2">${esc(v.description ?? "")}</textarea></label>
      <input type="hidden" name="active" value="1"></form>
    <div class="row" style="margin-top:12px">${p ? `<button class="btn danger" id="del">Видалити</button>` : ""}<span class="spacer"></span>
      <button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Зберегти</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      const d = formData(m.querySelector("#pf"));
      d.active = d.status !== "done";
      try {
        const r = await api(p ? `/api/projects/${p.id}` : "/api/projects", { method: p ? "PUT" : "POST", body: d });
        close(); toast("Збережено");
        if (!p && r.id) location.hash = `#/projects/${r.id}`;
      } catch (e) { toast(e.message, true); }
    };
    m.querySelector("#del")?.addEventListener("click", async () => {
      if (!confirm(`Видалити проєкт «${p.name}»? Задачі залишаться без проєкту.`)) return;
      try { await api(`/api/projects/${p.id}`, { method: "DELETE" }); close(); location.hash = "#/projects"; } catch (e) { toast(e.message, true); }
    });
  });
}

