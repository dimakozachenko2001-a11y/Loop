import { api, esc, fmtDate, formData, modal, num, opt, toast } from "../ui.js";
import { engName, isManager, projName, state, statusLabel } from "../app.js";

let mode = "table";
const filters = { q: "", project: "", assignee: "", status: "" };
const KANBAN = ["backlog", "planned", "in_progress", "blocked", "review", "done"];

export async function render(main) {
  const tasks = await api("/api/tasks");
  const mgr = isManager();
  const cur = state.meta.currency;

  const list = tasks.filter((t) =>
    (!filters.q || t.title.toLowerCase().includes(filters.q.toLowerCase())) &&
    (!filters.project || String(t.project_id) === filters.project) &&
    (!filters.assignee || String(t.assignee_id ?? "none") === filters.assignee) &&
    (!filters.status || t.status === filters.status));

  main.innerHTML = `<div class="row"><h1>Задачі</h1><span class="spacer"></span>
      <div class="tabs" style="margin:0">
        <button data-mode="table" class="${mode === "table" ? "active" : ""}">Таблиця</button>
        <button data-mode="kanban" class="${mode === "kanban" ? "active" : ""}">Канбан</button></div>
      ${mgr ? `<button class="btn primary" id="new">+ Задача</button>` : ""}</div>
    <div class="row" style="margin-bottom:10px">
      <input id="fq" placeholder="Пошук за назвою" value="${esc(filters.q)}">
      <select id="fp"><option value="">Усі проєкти</option>${state.projects.map((p) => opt(p.id, p.name, filters.project)).join("")}</select>
      ${mgr ? `<select id="fa"><option value="">Усі виконавці</option>${opt("none", "— без виконавця —", filters.assignee)}${state.engineers.map((e) => opt(e.id, e.name, filters.assignee)).join("")}</select>` : ""}
      <select id="fs"><option value="">Усі статуси</option>${state.meta.statuses.map((s) => opt(s.key, s.label, filters.status)).join("")}</select>
      <span class="muted small">${list.length} з ${tasks.length}</span>
    </div>
    <div id="body"></div>`;

  const body = main.querySelector("#body");
  if (mode === "table") {
    body.innerHTML = `<div class="panel" style="padding:0;overflow-x:auto"><table class="t"><thead><tr>
      <th>#</th><th>Назва</th><th>Проєкт</th><th>Пр.</th><th>Виконавець</th><th>Статус</th>
      <th class="num">О / Р / П</th><th class="num">Залишок</th><th class="num">Факт</th><th>Старт</th><th>Дедлайн</th>
      ${mgr ? `<th class="num">Затримка/день</th>` : ""}<th>Залежить від</th></tr></thead><tbody>
      ${list.map((t) => `<tr data-id="${t.id}" style="cursor:pointer">
        <td class="muted">${t.id}</td><td>${esc(t.title)}${t.needs_estimate ? ` <span class="chip z-edge">потрібна оцінка</span>` : ""}</td>
        <td>${esc(projName(t.project_id))}</td><td><span class="prio prio-${t.priority}">P${t.priority}</span></td>
        <td>${esc(engName(t.assignee_id))}</td><td>${esc(statusLabel(t.status))}</td>
        <td class="num">${num(t.est_opt)} / ${num(t.est_real)} / ${num(t.est_pess)}</td>
        <td class="num">${num(t.remaining_effective)}</td><td class="num">${num(t.actual_hours)}</td>
        <td>${fmtDate(t.start_date)}</td><td class="${isLate(t) ? "danger-t" : ""}">${fmtDate(t.deadline)}</td>
        ${mgr ? `<td class="num">${num(t.delay_cost_per_day, 0)} ${esc(cur)}</td>` : ""}
        <td class="muted">${t.depends_on.map((d) => "#" + d).join(", ")}</td></tr>`).join("")}
      </tbody></table></div>`;
  } else {
    body.innerHTML = `<div class="kanban">${KANBAN.map((st) => `<div class="col" data-st="${st}">
      <h4>${esc(statusLabel(st))} <span class="muted">${list.filter((t) => t.status === st).length}</span></h4>
      ${list.filter((t) => t.status === st).map((t) => `<div class="kc" data-id="${t.id}" draggable="true">
        <span class="prio prio-${t.priority}">P${t.priority}</span> ${esc(t.title)}
        <div class="small muted">${esc(engName(t.assignee_id))} · ${num(t.remaining_effective)} год · ${fmtDate(t.deadline)}</div></div>`).join("")}
    </div>`).join("")}</div>
    <p class="small muted">Перетягніть картку в іншу колонку, щоб змінити статус.</p>`;
    body.querySelectorAll(".kc").forEach((c) => c.addEventListener("dragstart", (e) => e.dataTransfer.setData("id", c.dataset.id)));
    body.querySelectorAll(".col").forEach((col) => {
      col.addEventListener("dragover", (e) => e.preventDefault());
      col.addEventListener("drop", async (e) => {
        e.preventDefault();
        const id = +e.dataTransfer.getData("id");
        try {
          await api(`/api/tasks/${id}/progress`, { method: "PATCH", body: { status: col.dataset.st } });
        } catch (err) { toast(err.message, true); }
      });
    });
  }

  body.querySelectorAll("[data-id]").forEach((r) => r.addEventListener("click", () => {
    const t = tasks.find((x) => x.id === +r.dataset.id);
    mgr ? editTask(t, tasks) : progress(t);
  }));
  main.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => { mode = b.dataset.mode; render(main); });
  const bind = (id, key) => { const el = main.querySelector(id); if (el) el.oninput = () => { filters[key] = el.value; render(main).then(() => { const n = main.querySelector(id); n.focus(); if (n.setSelectionRange && n.type !== "select-one") n.setSelectionRange(n.value.length, n.value.length); }); }; };
  bind("#fq", "q"); bind("#fp", "project"); bind("#fa", "assignee"); bind("#fs", "status");
  main.querySelector("#new")?.addEventListener("click", () => editTask(null, tasks));
}

function isLate(t) {
  return t.deadline && t.deadline < new Date().toISOString().slice(0, 10) && !["done", "cancelled"].includes(t.status);
}

// Інженер: швидке оновлення статусу і годин.
function progress(t) {
  modal(`<h2>${esc(t.title)}</h2>
    <form class="form-grid" id="pf">
      <label class="f">Статус<select name="status">${state.meta.statuses.map((s) => opt(s.key, s.label, t.status)).join("")}</select></label>
      <label class="f">Залишок, год<input type="number" step="0.5" min="0" name="remaining_hours" value="${t.remaining_hours ?? ""}"></label>
      <label class="f">Фактично витрачено, год<input type="number" step="0.5" min="0" name="actual_hours" value="${t.actual_hours}"></label>
      <label class="f">З них переробки, год<input type="number" step="0.5" min="0" name="rework_hours" value="${t.rework_hours}"></label>
    </form>
    <p class="small muted">Дедлайн: ${fmtDate(t.deadline)} · оцінка ${num(t.est_opt)} / ${num(t.est_real)} / ${num(t.est_pess)} год</p>
    <div class="row"><span class="spacer"></span><button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Зберегти</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      const d = formData(m.querySelector("#pf"));
      try {
        await api(`/api/tasks/${t.id}/progress`, { method: "PATCH", body: d });
        close(); toast("Збережено");
      } catch (e) { toast(e.message, true); }
    };
  });
}

// Керівник: повна форма задачі.
function editTask(t, all) {
  const v = t || { priority: 3, complexity: 3, novelty: 1, clarity: 4, status: "planned", skills: [], depends_on: [], actual_hours: 0, rework_hours: 0, delay_cost_per_day: 0 };
  const engOpts = (sel) => `<option value="">—</option>${state.engineers.map((e) => opt(e.id, e.name, sel)).join("")}`;
  const lvl = (sel) => [0, 1, 2, 3, 4, 5].map((l) => opt(l, l, sel)).join("");
  const skillRows = state.skills.map((s) => {
    const cur = v.skills.find((x) => x.skill_id === s.id);
    return `<label class="row small"><input type="checkbox" data-skill="${s.id}" ${cur ? "checked" : ""}> ${esc(s.name)}
      <select data-lvl="${s.id}">${lvl(cur?.min_level ?? 3)}</select></label>`;
  }).join("");
  const depOpts = all.filter((x) => !t || x.id !== t.id)
    .map((x) => `<option value="${x.id}" ${v.depends_on.includes(x.id) ? "selected" : ""}>#${x.id} ${esc(x.title)}</option>`).join("");
  const scale = (name, label, help) => `<label class="f" title="${esc(help)}">${label}<select name="${name}" data-type="int">${[1, 2, 3, 4, 5].map((n) => opt(n, n, v[name])).join("")}</select></label>`;

  modal(`<h2>${t ? `Задача #${t.id}` : "Нова задача"}</h2>
    <form id="tf">
      <div class="form-grid">
        <label class="f" style="grid-column:1/-1">Назва<input name="title" value="${esc(v.title)}" required></label>
        <label class="f">Проєкт<select name="project_id" data-type="int"><option value="">—</option>${state.projects.map((p) => opt(p.id, p.name, v.project_id)).join("")}</select></label>
        <label class="f">Тип<input name="task_type" value="${esc(v.task_type)}" list="ttypes"></label>
        <label class="f">Пріоритет<select name="priority" data-type="int">${[[1, "P1 критичний"], [2, "P2 високий"], [3, "P3 звичайний"], [4, "P4 низький"]].map(([k, l]) => opt(k, l, v.priority)).join("")}</select></label>
        <label class="f">Статус<select name="status">${state.meta.statuses.map((s) => opt(s.key, s.label, v.status)).join("")}</select></label>
        <label class="f">Оптимістична, год<input type="number" step="0.5" min="0" name="est_opt" value="${v.est_opt ?? ""}"></label>
        <label class="f">Реальна, год<input type="number" step="0.5" min="0" name="est_real" value="${v.est_real ?? ""}"></label>
        <label class="f">Песимістична, год<input type="number" step="0.5" min="0" name="est_pess" value="${v.est_pess ?? ""}"></label>
        <label class="f" title="Порожньо = база мінус фактичні години">Залишок, год<input type="number" step="0.5" min="0" name="remaining_hours" value="${v.remaining_hours ?? ""}"></label>
        <label class="f">Старт<input type="date" name="start_date" value="${v.start_date ?? ""}"></label>
        <label class="f">Дедлайн<input type="date" name="deadline" value="${v.deadline ?? ""}"></label>
        <label class="f">Виконавець<select name="assignee_id" data-type="int">${engOpts(v.assignee_id)}</select></label>
        <label class="f">Резервний виконавець<select name="backup_id" data-type="int">${engOpts(v.backup_id)}</select></label>
        <label class="f">Вартість дня затримки, ${esc(state.meta.currency)}<input type="number" min="0" name="delay_cost_per_day" value="${v.delay_cost_per_day ?? 0}"></label>
        ${scale("complexity", "Складність 1–5", "1 = проста, 5 = дуже складна")}
        ${scale("novelty", "Новизна 1–5", "1 = робили багато разів, 5 = вперше")}
        ${scale("clarity", "Чіткість вимог 1–5", "1 = незрозуміло, 5 = все чітко")}
        <label class="f">Фактично, год<input type="number" step="0.5" min="0" name="actual_hours" value="${v.actual_hours ?? 0}"></label>
        <label class="f">Переробки, год<input type="number" step="0.5" min="0" name="rework_hours" value="${v.rework_hours ?? 0}"></label>
      </div>
      <datalist id="ttypes">${["розробка", "прошивка", "перевірка", "виробництво", "документація", "ПЗ", "дослідження"].map((x) => `<option value="${x}">`).join("")}</datalist>
      <h3>Потрібні навички (мінімальний рівень)</h3><div class="form-grid">${skillRows}</div>
      <h3>Залежить від (Ctrl+клік для кількох)</h3>
      <select multiple id="deps" size="6" style="width:100%">${depOpts}</select>
      ${t?.blockers?.length ? `<h3>Блокери</h3><ul class="plain">${t.blockers.map((b) => `<li>${esc(b.kind)}: ${esc(b.description)} ${b.active ? '<span class="chip z-over">діє</span>' : ""}</li>`).join("")}</ul>` : ""}
    </form>
    <div class="row" style="margin-top:12px">${t ? `<button class="btn danger" id="del">Видалити</button>` : ""}<span class="spacer"></span>
      <button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Зберегти</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      const d = formData(m.querySelector("#tf"));
      delete d.undefined;
      d.skills = [...m.querySelectorAll("[data-skill]")].filter((c) => c.checked)
        .map((c) => ({ skill_id: +c.dataset.skill, min_level: +m.querySelector(`[data-lvl="${c.dataset.skill}"]`).value }));
      d.depends_on = [...m.querySelector("#deps").selectedOptions].map((o) => +o.value);
      Object.keys(d).forEach((k) => { if (k.startsWith("skill") || k.startsWith("lvl")) delete d[k]; });
      try {
        await api(t ? `/api/tasks/${t.id}` : "/api/tasks", { method: t ? "PUT" : "POST", body: d });
        close(); toast("Збережено");
      } catch (e) { toast(e.message, true); }
    };
    m.querySelector("#del")?.addEventListener("click", async () => {
      if (!confirm(`Видалити задачу «${t.title}»?`)) return;
      try { await api(`/api/tasks/${t.id}`, { method: "DELETE" }); close(); toast("Видалено"); } catch (e) { toast(e.message, true); }
    });
  });
}
