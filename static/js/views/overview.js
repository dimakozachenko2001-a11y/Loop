import { addDays, api, esc, fmtDate, num, pct, showExplain } from "../ui.js";
import { engName } from "../app.js";

export async function render(main) {
  const [load, tasks] = await Promise.all([api("/api/load"), api("/api/tasks")]);
  const zl = load.zone_labels;
  const today = load.today;

  const overdue = tasks.filter((t) => t.deadline && t.deadline < today && !["done", "cancelled"].includes(t.status));
  const dueSoon = tasks.filter((t) => t.deadline && t.deadline >= today && t.deadline <= addDays(today, 3)
    && !["done", "cancelled"].includes(t.status));
  const blocked = tasks.filter((t) => t.status === "blocked" || t.blockers.some((b) => b.active));

  const attention = [];
  overdue.forEach((t) => attention.push(["danger-t", `Прострочено: «${t.title}» (дедлайн ${fmtDate(t.deadline)}, ${engName(t.assignee_id)})`]));
  dueSoon.forEach((t) => attention.push(["warn", `Дедлайн ≤ 3 дні: «${t.title}» — ${fmtDate(t.deadline)}, ${engName(t.assignee_id)}`]));
  blocked.forEach((t) => attention.push(["warn", `Заблоковано: «${t.title}»`]));
  load.engineers.forEach((e) => {
    const crit = e.days.filter((d) => d.zone === "critical").length;
    if (crit) attention.push(["danger-t", `${e.name}: ${crit} дн. з критичною завантаженістю (>${Math.round(load.zones[3] * 100)}%) за ${load.days.length} днів`]);
    e.warnings.forEach((w) => attention.push(["warn", `${e.name}: ${w}`]));
  });
  load.unassigned.forEach((t) => attention.push(["muted", `Без виконавця: «${t.title}»${t.deadline ? `, дедлайн ${fmtDate(t.deadline)}` : ""}`]));

  main.innerHTML = `
    <div class="row"><h1>Огляд</h1><span class="spacer"></span>
      <span class="muted small">Сьогодні ${fmtDate(today)} · клікніть на будь-яку цифру, щоб побачити розрахунок</span></div>
    <div class="grid-cards">${load.engineers.map((e) => card(e, zl)).join("")}</div>
    <h2>Що потребує уваги сьогодні</h2>
    <div class="panel">${attention.length ? `<ul class="plain">${attention.map(([c, t]) => `<li class="${c}">• ${esc(t)}</li>`).join("")}</ul>` : `<span class="muted">Нічого термінового</span>`}</div>
    <h2>Прогноз втрат і ризики</h2>
    <div class="panel muted">Розрахунок втрат часу/грошей і ймовірності встигнути з'явиться на етапах 2–3
      (планувальник по днях і Monte Carlo). Зараз показано лише номінальну завантаженість.</div>
    <p class="small muted">${esc(load.method)}</p>`;

  main.querySelectorAll("[data-hz]").forEach((el) => el.addEventListener("click", () => {
    const e = load.engineers.find((x) => x.id === +el.dataset.eng);
    const h = e.horizons[el.dataset.hz];
    showExplain(`${e.name} — ${h.label}`, [["Завантаженість", h.explain]]);
  }));
}

function card(e, zl) {
  const hz = Object.entries(e.horizons).map(([k, h]) => `
    <div class="h z z-${h.zone}" data-hz="${k}" data-eng="${e.id}" title="${esc(zl[h.zone])}">
      <div class="v">${h.u === null ? "—" : pct(h.u)}</div>
      <div class="l">${esc(h.label)}</div>
    </div>`).join("");
  const week = e.horizons.week;
  const peak = week?.peak ? `пік тижня: ${pct(week.peak.u)} (${fmtDate(week.peak.date)})` : "";
  return `<div class="panel card">
    <div class="row"><h3><a href="#/engineers/${e.id}">${esc(e.name)}</a></h3><span class="spacer"></span>
      <span class="chip ${e.active_tasks > e.wip_limit ? "z-over" : ""}" title="Активних задач / WIP-ліміт">WIP ${e.active_tasks}/${e.wip_limit}</span></div>
    <div class="role">${esc(e.role_title)}</div>
    <div class="horizons">${hz}</div>
    <div class="small muted">${esc(peak)}${e.overload_streak_days ? ` · <span class="warn">перевантаження ${e.overload_streak_days} дн. поспіль</span>` : ""}</div>
    ${e.warnings.length ? `<ul class="plain small warn" style="margin-top:6px">${e.warnings.slice(0, 4).map((w) => `<li>⚠ ${esc(w)}</li>`).join("")}</ul>` : ""}
    <div class="small muted" style="margin-top:6px">Ємність тижня: ${num(week?.capacity)} год · навантаження: ${num(week?.load)} год</div>
  </div>`;
}

