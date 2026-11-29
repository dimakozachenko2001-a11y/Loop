import { api, avatar, esc, fmtDate, formData, modal, num, opt, prioPill, statusPill, toast } from "../ui.js";
import { engName, isManager, projName, state, statusLabel } from "../app.js";

let mode = "table";
const filters = { q: "", project: "", assignee: "", status: "" };
const KANBAN = ["backlog", "planned", "in_progress", "blocked", "review", "done"];

export async function render(main) {
  const tasks = state.tasks;
  const mgr = isManager();
  const cur = state.meta.currency;
  const st = sessionStorage.getItem("taskStatus");
  if (st !== null) { filters.status = st; sessionStorage.removeItem("taskStatus"); }

  const base = tasks.filter((t) =>
    (!filters.q || t.title.toLowerCase().includes(filters.q.toLowerCase()) || String(t.id) === filters.q.replace("#", "")) &&
    (!filters.project || String(t.project_id) === filters.project) &&
    (!filters.assignee || String(t.assignee_id ?? "none") === filters.assignee));
  const today = state.load.today;
  const overdueF = (t) => t.deadline && t.deadline < today && !["done", "cancelled"].includes(t.status);
  const list = base.filter((t) => !filters.status || (filters.status === "overdue" ? overdueF(t) : t.status === filters.status));
  const pills = [["", "Усі", base.length], ...state.meta.statuses.map((s) => [s.key, s.label, base.filter((t) => t.status === s.key).length]),
    ["overdue", "Прострочені", base.filter(overdueF).length]].filter(([k, , n]) => k === "" || n || filters.status === k);

  main.innerHTML = `<div class="page-head"><h2>Задачі</h2><span class="spacer"></span>
      <div class="search"><input id="fq" placeholder="Пошук за назвою або #ID" value="${esc(filters.q)}"></div>
      <div class="seg"><button data-mode="table" class="${mode === "table" ? "active" : ""}">☰ Таблиця</button>
        <button data-mode="kanban" class="${mode === "kanban" ? "active" : ""}">▦ Канбан</button></div>
      ${mgr ? `<button class="btn primary" id="new">+ Нова задача</button>` : ""}</div>
    <div class="row" style="margin-bottom:10px">
      <div class="pills" style="margin:0">${pills.map(([k, l, n]) => `<button data-st="${k}" class="${filters.status === k ? "active" : ""}">${esc(l)} (${n})</button>`).join("")}</div>
      <span class="spacer"></span>
      <select id="fp"><option value="">Усі проєкти</option>${state.projects.map((p) => opt(p.id, p.name, filters.project)).join("")}</select>
      ${mgr ? `<select id="fa"><option value="">Усі виконавці</option>${opt("none", "— без виконавця —", filters.assignee)}${state.engineers.map((e) => opt(e.id, e.name, filters.assignee)).join("")}</select>` : ""}
    </div>
    <div id="body"></div>`;

  const body = main.querySelector("#body");
  if (mode === "table") {
    body.innerHTML = `<div class="card table-card"><table class="t"><thead><tr>
      <th>ID</th><th>Назва</th><th>Відповідальний</th><th>Дедлайн</th><th>Пріоритет</th><th>Статус</th>
      <th class="num">Оцінка О/Р/П</th><th class="num">Залишок</th><th class="num">Факт</th>
      ${mgr ? `<th class="num">Затримка/день</th>` : ""}<th>Залежить</th></tr></thead><tbody>
      ${list.map((t) => `<tr data-id="${t.id}" style="cursor:pointer">
        <td><span class="tid">#${t.id}</span></td>
        <td><b>${esc(t.title)}</b>${t.needs_estimate ? ` <span class="pill z-edge">потрібна оцінка</span>` : ""}
          <span class="sub">${esc(projName(t.project_id))}${t.task_type ? " · " + esc(t.task_type) : ""}</span></td>
        <td>${t.assignee_id ? `<span class="row" style="gap:6px;flex-wrap:nowrap">${avatar(engName(t.assignee_id), t.assignee_id, "sm")}<span>${esc(engName(t.assignee_id))}</span></span>` : '<span class="muted">—</span>'}</td>
        <td class="${isLate(t) ? "danger-t" : ""}" style="white-space:nowrap">${fmtDate(t.deadline)}<span class="sub">старт ${fmtDate(t.start_date)}</span></td>
        <td>${prioPill(t.priority)}</td><td>${statusPill(t.status, statusLabel(t.status))}</td>
        <td class="num muted">${num(t.est_opt)} / ${num(t.est_real)} / ${num(t.est_pess)}</td>
        <td class="num"><b>${num(t.remaining_effective)}</b></td><td class="num">${num(t.actual_hours)}</td>
        ${mgr ? `<td class="num">${num(t.delay_cost_per_day, 0)} ${esc(cur)}</td>` : ""}
        <td class="muted">${t.depends_on.map((d) => "#" + d).join(", ")}</td></tr>`).join("") || `<tr><td colspan="11" class="muted">Нічого не знайдено</td></tr>`}
      </tbody></table></div>`;
  } else {
    body.innerHTML = `<div class="kanban">${KANBAN.map((st) => { const col = list.filter((t) => t.status === st); return `<div class="col" data-st-col="${st}">
      <h4>${statusPill(st, statusLabel(st))}<span class="muted">${col.length}</span></h4>
      ${col.map((t) => `<div class="kc" data-id="${t.id}" draggable="true">
        <div><span class="tid">#${t.id}</span> ${esc(t.title)}</div>
        <div class="meta">${prioPill(t.priority)}<span class="spacer"></span>${t.assignee_id ? avatar(engName(t.assignee_id), t.assignee_id, "sm") : ""}</div>
        <div class="meta">⏱ ${num(t.remaining_effective)} год · 📅 <span class="${isLate(t) ? "danger-t" : ""}">${fmtDate(t.deadline)}</span></div></div>`).join("")}
    </div>`; }).join("")}</div>
    <p class="small muted">Перетягніть картку в іншу колонку, щоб змінити статус.</p>`;
    body.querySelectorAll(".kc").forEach((c) => c.addEventListener("dragstart", (e) => e.dataTransfer.setData("id", c.dataset.id)));
    body.querySelectorAll("[data-st-col]").forEach((col) => {
      col.addEventListener("dragover", (e) => e.preventDefault());
      col.addEventListener("drop", async (e) => {
        e.preventDefault();
        const id = +e.dataTransfer.getData("id");
        try {
          await api(`/api/tasks/${id}/progress`, { method: "PATCH", body: { status: col.dataset.stCol } });
        } catch (err) { toast(err.message, true); }
      });
    });
  }

  body.querySelectorAll("[data-id]").forEach((r) => r.addEventListener("click", () => {
    const t = tasks.find((x) => x.id === +r.dataset.id);
    mgr ? editTask(t, tasks) : progress(t);
  }));
  main.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => { mode = b.dataset.mode; render(main); });
  main.querySelectorAll("[data-st]").forEach((b) => b.onclick = () => { filters.status = b.dataset.st; render(main); });
  const fq = main.querySelector("#fq");
  fq.oninput = () => { filters.q = fq.value; render(main).then(() => { const n = main.querySelector("#fq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); };
  for (const [id, key] of [["#fp", "project"], ["#fa", "assignee"]]) {
    const el = main.querySelector(id);
    if (el) el.onchange = () => { filters[key] = el.value; render(main); };
  }
  main.querySelector("#new")?.addEventListener("click", () => editTask(null, tasks));
}

function isLate(t) {
  return t.deadline && t.deadline < state.load.today && !["done", "cancelled"].includes(t.status);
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
        <label class="f">Пріоритет<select name="priority" data-type="int">${[[1, "Критичний"], [2, "Високий"], [3, "Середній"], [4, "Низький"]].map(([k, l]) => opt(k, l, v.priority)).join("")}</select></label>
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
