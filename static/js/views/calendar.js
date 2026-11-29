import { addDays, api, esc, fmtDate, modal } from "../ui.js";
import { engName, isManager, projColor, state } from "../app.js";
import { openTask } from "../drawer.js";
import { editTask } from "./tasks.js";

const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
let cursor = null; // "YYYY-MM"
const show = { tasks: true, projects: true, absences: true };

export async function render(main) {
  const today = state.load.today;
  cursor = cursor || today.slice(0, 7);
  const [y, m] = cursor.split("-").map(Number);
  const first = `${cursor}-01`;
  const dow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const start = addDays(first, -dow);
  const holidays = await api("/api/holidays");
  const hol = Object.fromEntries(holidays.map((h) => [h.date, h.name]));
  const projects = state.projects;

  const evs = {}; // date → [{html, order}]
  const push = (d, e) => { (evs[d] ||= []).push(e); };
  if (show.tasks) state.tasks.filter((t) => t.deadline && t.status !== "cancelled").forEach((t) => {
    const late = t.deadline < today && t.status !== "done";
    const c = t.status === "done" ? "var(--ok)" : late ? "var(--danger)" : projColor(t.project_id);
    push(t.deadline, { o: late ? 0 : 2, html: `<div class="ev" data-open="${t.id}" style="border-left-color:${c};background:color-mix(in srgb, ${c} 14%, transparent);color:${c}"
      title="#${t.id} ${esc(t.title)} — ${esc(engName(t.assignee_id))}">${t.status === "done" ? "✓ " : late ? "⏰ " : ""}${esc(t.title)}</div>` });
  });
  if (show.projects) projects.filter((p) => p.deadline).forEach((p) => push(p.deadline, { o: 1, html: `<div class="ev" data-proj="${p.id}"
    style="border-left-color:${p.color};background:color-mix(in srgb, ${p.color} 22%, transparent);color:${p.color}" title="Дедлайн проєкту">◆ ${esc(p.name)}</div>` }));
  if (show.absences) state.engineers.forEach((e) => e.absences.forEach((a) => {
    for (let d = a.date_from; d <= a.date_to; d = addDays(d, 1)) {
      push(d, { o: 3, html: `<div class="ev abs" title="${esc(a.kind)}${a.hours_per_day ? ` (${a.hours_per_day} год)` : ""}">🌴 ${esc(e.name.split(" ")[0])} · ${esc(a.kind)}</div>` });
    }
  }));

  let cells = "";
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    const list = (evs[d] || []).sort((a, b) => a.o - b.o);
    const we = i % 7 >= 5;
    cells += `<div class="cell ${d.slice(0, 7) !== cursor ? "out" : ""} ${we ? "we" : ""} ${d === today ? "today" : ""}" data-day="${d}">
      <div class="dn"><span>${+d.slice(8)}</span>${hol[d] ? `<span class="small danger-t" title="${esc(hol[d])}">🎉</span>` : ""}</div>
      ${list.slice(0, 4).map((e) => e.html).join("")}${list.length > 4 ? `<div class="more" data-more="${d}">ще ${list.length - 4}…</div>` : ""}</div>`;
  }

  main.innerHTML = `<div class="page-head"><h2>${MONTHS[m - 1]} ${y}</h2>
      <button class="btn small" id="prev">‹ Попер.</button><button class="btn small" id="tod">Сьогодні</button><button class="btn small" id="next">Наст. ›</button>
      <span class="spacer"></span>
      ${[["tasks", "Дедлайни задач"], ["projects", "Віхи проєктів"], ["absences", "Відсутності"]].map(([k, l]) =>
        `<label class="row small"><input type="checkbox" data-show="${k}" ${show[k] ? "checked" : ""}> ${l}</label>`).join("")}
      ${isManager() ? `<button class="btn primary" id="newt">+ Нова задача</button>` : ""}</div>
    <div class="card"><div class="cal">${["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"].map((d) => `<div class="dow">${d}</div>`).join("")}${cells}</div></div>
    <p class="small muted">⏰ — прострочено, ✓ — виконано, ◆ — дедлайн проєкту, 🌴 — відсутність. Клік по задачі — повний контекст.</p>`;

  const shift = (k) => { const [yy, mm] = cursor.split("-").map(Number); const dt = new Date(Date.UTC(yy, mm - 1 + k, 1)); cursor = dt.toISOString().slice(0, 7); render(main); };
  main.querySelector("#prev").onclick = () => shift(-1);
  main.querySelector("#next").onclick = () => shift(1);
  main.querySelector("#tod").onclick = () => { cursor = today.slice(0, 7); render(main); };
  main.querySelectorAll("[data-show]").forEach((c) => c.onchange = () => { show[c.dataset.show] = c.checked; render(main); });
  main.querySelectorAll("[data-open]").forEach((e) => e.onclick = (ev) => { ev.stopPropagation(); openTask(+e.dataset.open); });
  main.querySelectorAll("[data-proj]").forEach((e) => e.onclick = (ev) => { ev.stopPropagation(); location.hash = `#/projects/${e.dataset.proj}`; });
  main.querySelectorAll("[data-more]").forEach((e) => e.onclick = (ev) => {
    ev.stopPropagation();
    const d = e.dataset.more;
    modal(`<h2>${fmtDate(d)}</h2><div class="cal" style="display:block">${(evs[d] || []).map((x) => x.html).join("")}</div>
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`, (mm, close) => {
      mm.querySelectorAll("[data-open]").forEach((x) => x.onclick = () => { close(); openTask(+x.dataset.open); });
    });
  });
  main.querySelector("#newt")?.addEventListener("click", () => editTask(null, state.tasks));
}
