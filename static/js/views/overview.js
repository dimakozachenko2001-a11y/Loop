import { api, avatar, daysBetween, esc, explainHTML, fmtDate, modal, num, pct, plural, prioPill, showExplain, toast, track } from "../ui.js";
import { engName, isManager, state, statusLabel } from "../app.js";
import { openTask } from "../drawer.js";
import { LEVEL_COLOR, attentionItems } from "../attention.js";

let hz = "week";
const OPEN = (t) => !["done", "cancelled"].includes(t.status);
const ACTIVE = ["in_progress", "blocked", "review"];
const ST_COLORS = {
  in_progress: "var(--accent)", review: "var(--accent2)", planned: "#8fa2c7", backlog: "var(--z-unavailable)",
  blocked: "var(--danger)", done: "var(--ok)",
};

const RAG_T = { green: "у графіку", amber: "ризики", red: "втручання", done: "завершено" };

export async function render(main) {
  const { load, tasks } = state;
  const mgr = isManager();
  const [po, sg, feed] = mgr ? await Promise.all([api("/api/projects/overview"), api("/api/signals"), api("/api/activity?limit=15")]) : [null, null, null];
  const today = load.today;
  const zl = load.zone_labels;

  const open = tasks.filter(OPEN);
  const active = tasks.filter((t) => ACTIVE.includes(t.status));
  const overdue = open.filter((t) => t.deadline && t.deadline < today);
  const blocked = open.filter((t) => t.status === "blocked" || t.blockers.some((b) => b.active));
  const capW = load.engineers.reduce((s, e) => s + e.horizons.week.capacity, 0);
  const ldW = load.engineers.reduce((s, e) => s + e.horizons.week.load, 0);
  const uW = capW > 0 ? ldW / capW : null;
  const overloaded = load.engineers.filter((e) => (e.horizons.week.u ?? 0) > 1 || e.days.some((d) => d.zone === "critical"));
  const hours = open.filter((t) => t.assignee_id).reduce((s, t) => s + (t.remaining_effective || 0), 0);
  const zoneOf = (u) => u === null ? "unavailable" : u < load.zones[0] ? "reserve" : u <= load.zones[1] ? "normal" : u <= load.zones[2] ? "edge" : u <= load.zones[3] ? "over" : "critical";

  const kpis = [
    ["🟢 Активних задач", active.length, "c-blue", `з ${open.length} відкритих`, "active"],
    ["🔴 Прострочених", overdue.length, overdue.length ? "c-red" : "c-green", overdue.length ? "дедлайн уже минув" : "все вчасно", "overdue"],
    ["🟡 Заблокованих", blocked.length, blocked.length ? "c-orange" : "c-green", "статус або діючий блокер", "blocked"],
    ["📊 Завантаження", uW === null ? "—" : pct(uW), `t-${zoneOf(uW)}`, `команда, тиждень · ${num(ldW, 0)} / ${num(capW, 0)} год`, "load"],
    ["🔥 Перевантажені", overloaded.length, overloaded.length ? "c-red" : "c-green", `з ${load.engineers.length} ${plural(load.engineers.length, "інженера", "інженерів", "інженерів")}`, "over"],
    ["⏱ Годин у черзі", num(hours, 0), "c-blue", `без оцінки: ${load.no_estimate.length} · без виконавця: ${load.unassigned.length}`, "hours"],
  ];

  // ---- смуги завантаження ----
  const hzLabels = { today: "Сьогодні", week: "Тиждень", two_weeks: "2 тижні", month: "Місяць" };
  const sorted = [...load.engineers].sort((a, b) => (b.horizons[hz].u ?? -1) - (a.horizons[hz].u ?? -1));
  const bars = sorted.map((e) => {
    const h = e.horizons[hz];
    return `<div class="lbar" data-eng="${e.id}">
      <div class="who">${esc(e.name)}<small>${esc(zl[h.zone])}${h.peak && hz !== "today" ? ` · пік ${pct(h.peak.u)}` : ""}</small></div>
      ${track(h.u, h.zone)}<div class="pct t-${h.zone}">${h.u === null ? "—" : pct(h.u)}</div></div>`;
  }).join("");

  // ---- кругова діаграма статусів ----
  const shown = tasks.filter((t) => t.status !== "cancelled");
  const counts = Object.keys(ST_COLORS).map((k) => [k, shown.filter((t) => t.status === k).length]).filter(([, n]) => n);
  const total = shown.length || 1, C = 2 * Math.PI * 52;
  let acc = 0;
  const segs = counts.map(([k, n]) => {
    const len = (n / total) * C;
    const s = `<circle cx="66" cy="66" r="52" fill="none" stroke="${ST_COLORS[k]}" stroke-width="18"
      stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}"><title>${esc(statusLabel(k))}: ${n}</title></circle>`;
    acc += len;
    return s;
  }).join("");

  // ---- прострочені й термінові ----
  const hot = open.filter((t) => t.deadline && daysBetween(today, t.deadline) <= 3)
    .sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 7);
  const items = attentionItems(load, tasks, engName);

  main.innerHTML = `
    <div class="kpi-row">${kpis.map(([l, v, c, s, k]) => `<div class="kpi" data-kpi="${k}">
      <div class="kpi-lbl">${l}</div><div class="kpi-val ${c}">${v}</div><div class="kpi-sub">${esc(s)}</div></div>`).join("")}</div>

    ${mgr ? `<div class="g32">
      <div class="card"><div class="card-title">🚨 Сигнали для втручання<span class="spacer"></span><span class="pill ${sg.signals.some((x) => x.level === "red") ? "z-critical" : ""}">${sg.signals.length}</span></div>
        <div style="max-height:360px;overflow-y:auto">${sg.signals.map((x, i) => `<div class="sig sig-${x.level}"><span class="ico">${x.level === "red" ? "🔴" : "🟡"}</span>
          <div class="txt">${esc(x.text)}<div class="act">→ ${esc(x.action)}</div>
          <div class="btns">${x.task_ids.slice(0, 3).map((t) => `<button class="btn small" data-open="${t}">Відкрити #${t}</button>`).join("")}
            ${x.suggest ? `<button class="btn small primary" data-apply="${i}">Застосувати пропозицію</button>` : ""}
            ${x.explain ? `<button class="btn small" data-sx="${i}">Чому?</button>` : ""}</div></div></div>`).join("") || '<p class="muted">Втручання не потрібне 🎉</p>'}</div></div>
      <div class="card"><div class="card-title">🩺 Здоров'я проєктів<span class="spacer"></span><a href="#/projects" class="small">Всі →</a></div>
        ${po.projects.map((p) => `<div class="lbar" data-proj="${p.id}" style="grid-template-columns:1fr 110px 92px">
          <div class="who">${esc(p.name)}<small>${p.tasks_done}/${p.tasks_total} · прогноз <span class="${p.forecast_finish > (p.deadline || "9") ? "danger-t" : ""}">${fmtDate(p.forecast_finish).slice(0, 5)}</span> · дедлайн ${fmtDate(p.deadline).slice(0, 5)}</small></div>
          <div class="track dual"><i style="width:${Math.round((p.health.progress ?? 0) * 100)}%;background:${p.color}"></i>${p.health.elapsed !== null ? `<span class="elapsed" style="left:${Math.round(p.health.elapsed * 100)}%"></span>` : ""}</div>
          <div style="text-align:right"><span class="rag rag-${p.health.rag}">${RAG_T[p.health.rag]}</span></div></div>`).join("")}
        <p class="small muted" style="margin:8px 0 0">Смуга — виконано за годинами, риска — скільки часу проєкту минуло. Риска правіше за смугу = відставання.</p></div>
    </div>` : ""}

    <div class="g32">
      <div class="card"><div class="card-title">Завантаження команди<span class="spacer"></span>
        <div class="seg">${Object.entries(hzLabels).map(([k, l]) => `<button data-hz="${k}" class="${k === hz ? "active" : ""}">${l}</button>`).join("")}</div></div>
        ${bars}
        <p class="small muted" style="margin:10px 0 0">Клік по рядку — формула розрахунку. 100% = уся доступна ємність з урахуванням фокусу, нарад і відсутностей.</p></div>
      <div class="card"><div class="card-title">Розподіл задач за статусами</div>
        <div class="donut-wrap"><div class="donut"><svg width="132" height="132" viewBox="0 0 132 132">
          <circle cx="66" cy="66" r="52" fill="none" stroke="var(--card-2)" stroke-width="18"/>${segs}</svg>
          <div class="center"><div><b>${shown.length}</b><span>усього</span></div></div></div>
        <div class="legend-list">${counts.map(([k, n]) => `<a class="li" href="#/tasks" data-st="${k}" style="color:inherit;text-decoration:none">
          <span class="dot" style="margin:0;background:${ST_COLORS[k]}"></span>${esc(statusLabel(k))}<b>${n}</b><span class="p">${Math.round((n / total) * 100)}%</span></a>`).join("")}</div></div></div>
    </div>

    <div class="g2">
      <div class="card"><div class="card-title">Прострочені й термінові (≤ 3 дні)<span class="spacer"></span><a href="#/tasks" class="small">Всі →</a></div>
        ${hot.length ? `<table class="t"><thead><tr><th>Задача</th><th>Відповідальний</th><th>Дедлайн</th><th></th></tr></thead><tbody>
          ${hot.map((t) => { const d = daysBetween(today, t.deadline); return `<tr>
            <td data-open="${t.id}" style="cursor:pointer"><span class="tid">#${t.id}</span> ${esc(t.title)}<span class="sub">${prioPill(t.priority)}</span></td>
            <td>${esc(engName(t.assignee_id))}</td><td>${fmtDate(t.deadline)}</td>
            <td>${d < 0 ? `<span class="pill z-critical">${-d} ${plural(-d, "день", "дні", "днів")} прострочено</span>`
              : `<span class="pill z-edge">${d === 0 ? "сьогодні" : `через ${d} ${plural(d, "день", "дні", "днів")}`}</span>`}</td></tr>`; }).join("")}
          </tbody></table>` : `<p class="muted">Нічого не горить 🎉</p>`}</div>
      ${mgr ? `<div class="card"><div class="card-title">🕑 Стрічка подій<span class="spacer"></span><span class="small muted">хто що змінив</span></div>
        <div style="max-height:300px;overflow-y:auto">${feed.map((f) => `<div class="feed-item" ${f.entity === "task" && f.entity_id ? `data-open="${f.entity_id}" style="cursor:pointer"` : ""}>
          <span class="when">${esc((f.ts || "").slice(5, 16).replace("T", " "))}</span><span><b>${esc(f.user)}</b> · ${esc(f.text)}</span></div>`).join("") || '<p class="muted">Поки змін немає</p>'}</div></div>`
      : `<div class="card"><div class="card-title">Що потребує уваги сьогодні<span class="spacer"></span><span class="pill">${items.length}</span></div>
        <div style="max-height:300px;overflow-y:auto">${items.map((i) => `<a href="${i.href}" class="drop-item click" style="color:inherit;text-decoration:none;padding:8px 4px">
          <span class="dot" style="background:${LEVEL_COLOR[i.level]}"></span><span>${esc(i.text)}</span></a>`).join("") || `<p class="muted">Нічого термінового</p>`}</div></div>`}
    </div>

    <div class="page-head"><h2>Команда</h2><span class="muted small">сьогодні · тиждень · 2 тижні · місяць — клік по плитці показує розрахунок</span></div>
    <div class="grid-cards">${load.engineers.map((e) => personCard(e, zl, tasks)).join("")}</div>

    <div class="card" style="margin-top:14px"><div class="card-title">💸 Прогноз втрат і ризики</div>
      <p class="muted" style="margin:0">Втрати годин і грошей, ймовірність встигнути і рекомендації виконавця з'являться на етапах 2–3
        (планувальник по днях і Monte Carlo). Зараз показано номінальну завантаженість. ${esc(load.method)}</p></div>`;

  // ---- події ----
  main.querySelectorAll("[data-open]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); openTask(+b.dataset.open); });
  main.querySelectorAll("[data-proj]").forEach((b) => b.onclick = () => { location.hash = `#/projects/${b.dataset.proj}`; });
  main.querySelectorAll("[data-sx]").forEach((b) => b.onclick = () => {
    const x = sg.signals[+b.dataset.sx];
    modal(`<h2>Чому цей сигнал</h2>${explainHTML(x.explain)}<div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`);
  });
  main.querySelectorAll("[data-apply]").forEach((b) => b.onclick = async () => {
    const x = sg.signals[+b.dataset.apply];
    const t = state.tasks.find((q) => q.id === x.suggest.task_id);
    if (!confirm(`Передати #${t.id} «${t.title}» від ${engName(t.assignee_id)} до ${engName(x.suggest.assignee_id)}?\n\nЗміна запишеться в історію, її можна відкотити.`)) return;
    try {
      await api(`/api/tasks/${t.id}/quick`, { method: "PATCH", body: { assignee_id: x.suggest.assignee_id, fields: ["assignee_id"] } });
      toast("Задачу передано");
    } catch (e) { toast(e.message, true); }
  });
  main.querySelectorAll("[data-hz]").forEach((b) => b.onclick = () => { hz = b.dataset.hz; render(main); });
  main.querySelectorAll(".lbar[data-eng]").forEach((el) => el.onclick = () => {
    const e = load.engineers.find((x) => x.id === +el.dataset.eng);
    const h = e.horizons[hz];
    showExplain(`${e.name} — ${h.label}`, [["Завантаженість", h.explain]]);
  });
  main.querySelectorAll("[data-tile]").forEach((el) => el.onclick = (ev) => {
    ev.stopPropagation();
    const e = load.engineers.find((x) => x.id === +el.dataset.eng);
    const h = e.horizons[el.dataset.tile];
    showExplain(`${e.name} — ${h.label}`, [["Завантаженість", h.explain]]);
  });
  main.querySelectorAll(".person").forEach((el) => el.onclick = () => { location.hash = `#/engineers/${el.dataset.eng}`; });
  main.querySelectorAll("[data-kpi]").forEach((el) => el.onclick = () => kpiDetails(el.dataset.kpi, { active, overdue, blocked, overloaded, capW, ldW, uW, open }));
  main.querySelectorAll("[data-st]").forEach((el) => el.onclick = () => sessionStorage.setItem("taskStatus", el.dataset.st));
}

function personCard(e, zl, tasks) {
  const w = e.horizons.week;
  const n = tasks.filter((t) => t.assignee_id === e.id && !["done", "cancelled"].includes(t.status)).length;
  return `<div class="card person" data-eng="${e.id}">
    <div class="row" style="align-items:flex-start">${avatar(e.name, e.id)}<span class="spacer"></span>
      <span class="pill ${e.active_tasks > e.wip_limit ? "z-over" : ""}" title="Активних задач / WIP-ліміт">WIP ${e.active_tasks}/${e.wip_limit}</span></div>
    <div class="name">${esc(e.name)}</div><div class="role">${esc(e.role_title)}</div>
    <div class="meta"><span>📋 ${n} ${plural(n, "задача", "задачі", "задач")}</span><span>⏱ ${num(w.load, 0)} / ${num(w.capacity, 0)} год за тиждень</span></div>
    <div class="barrow">${track(w.u, w.zone)}<b class="t-${w.zone}">${w.u === null ? "—" : pct(w.u)}</b></div>
    <div class="horizons">${Object.entries(e.horizons).map(([k, h]) => `<div class="h z-${h.zone}" data-tile="${k}" data-eng="${e.id}" title="${esc(zl[h.zone])}">
      <div class="v">${h.u === null ? "—" : pct(h.u)}</div><div class="l">${esc(h.label)}</div></div>`).join("")}</div>
    ${e.overload_streak_days ? `<div class="small warn">⚠ Перевантаження ${e.overload_streak_days} ${plural(e.overload_streak_days, "день", "дні", "днів")} поспіль</div>` : ""}
    ${e.warnings.filter((x) => !x.startsWith("Перевантаження")).slice(0, 2).map((x) => `<div class="small warn">⚠ ${esc(x)}</div>`).join("")}
  </div>`;
}

function kpiDetails(k, d) {
  const list = (arr) => arr.length ? `<table class="t"><thead><tr><th>Задача</th><th>Відповідальний</th><th>Статус</th><th>Дедлайн</th></tr></thead><tbody>${
    arr.map((t) => `<tr><td><span class="tid">#${t.id}</span> ${esc(t.title)}</td><td>${esc(engName(t.assignee_id))}</td>
      <td>${esc(statusLabel(t.status))}</td><td>${fmtDate(t.deadline)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Немає</p>`;
  const close = `<div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`;
  if (k === "load") {
    return modal(`<h2>Завантаження команди за тиждень</h2>${explainHTML({
      formula: `U = ${num(d.ldW, 1)} / ${num(d.capW, 1)} = ${d.uW === null ? "—" : pct(d.uW)}`,
      inputs: { "навантаження команди, год": d.ldW, "ємність команди, год": d.capW },
      note: "Сума годин задач, що припадають на 7 днів, поділена на сумарну ємність усіх інженерів за ці дні." })}${close}`);
  }
  if (k === "over") {
    return modal(`<h2>Перевантажені інженери</h2><p class="muted small">U тижня > 100% або є дні в зоні «критично».</p>
      <ul class="plain">${d.overloaded.map((e) => `<li>${esc(e.name)} — тиждень ${pct(e.horizons.week.u)}, критичних днів: ${e.days.filter((x) => x.zone === "critical").length}</li>`).join("") || "<li class='muted'>Немає</li>"}</ul>${close}`);
  }
  const map = { active: ["Активні задачі", d.active], overdue: ["Прострочені задачі", d.overdue], blocked: ["Заблоковані задачі", d.blocked],
    hours: ["Відкриті задачі в черзі", d.open] };
  const [title, arr] = map[k];
  modal(`<h2>${title}</h2>${list(arr)}${close}`);
}
