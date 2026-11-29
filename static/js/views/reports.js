import { api, esc, fmtDate, num, pct, track, weekday } from "../ui.js";
import { state } from "../app.js";
import { delta, lineChart } from "../charts.js";

let days = 30;
const RAG_T = { green: "У графіку", amber: "Є ризики", red: "Потрібне втручання", done: "Завершено" };
const zoneOf = (u, z) => u === null || u === undefined ? "unavailable" : u < z[0] ? "reserve" : u <= z[1] ? "normal" : u <= z[2] ? "edge" : u <= z[3] ? "over" : "critical";

export async function render(main) {
  const [a, po, sig] = await Promise.all([api(`/api/analytics?days=${days}`), api("/api/projects/overview"), api("/api/signals")]);
  const k = a.kpi, z = state.load.zones;
  const perLabel = { 7: "тиждень", 30: "місяць", 90: "квартал" }[days];
  const kpis = [
    ["✅ Задач виконано", k.done, "c-green", delta(k.done, k.done_prev, {}), "за " + perLabel],
    ["⏰ Прострочено зараз", k.overdue_open, k.overdue_open ? "c-red" : "c-green", "", "потребують уваги"],
    ["🎯 Вчасно", k.on_time === null ? "—" : pct(k.on_time), "c-blue", delta(k.on_time, k.on_time_prev, { pct: true }), `вибірка ${k.on_time_n}`],
    ["⏱ Годин витрачено", num(k.actual_hours, 0), "", "", "на завершені за період"],
    ["📁 Активних проєктів", k.active_projects, "c-blue", "", `з ${k.projects_total} загальних`],
    ["🔁 Переробки", k.rework_share === null ? "—" : pct(k.rework_share), k.rework_share > 0.1 ? "c-orange" : "c-green", "", `${num(k.rework_hours)} год`],
  ];
  const wk = (w) => fmtDate(w).slice(0, 5);

  main.innerHTML = `<div class="page-head"><h2>Звіт за ${perLabel}</h2><span class="muted small">${fmtDate(a.period_from)} — ${fmtDate(a.today)}</span>
      <span class="spacer"></span>
      <div class="seg no-print">${[[7, "Тиждень"], [30, "Місяць"], [90, "Квартал"]].map(([d, l]) => `<button data-d="${d}" class="${d === days ? "active" : ""}">${l}</button>`).join("")}</div>
      <button class="btn no-print" id="pdf">🖨 PDF / друк</button><a class="btn no-print" href="/api/export/tasks?fmt=xlsx">⬇ Excel</a></div>

    <div class="kpi-row">${kpis.map(([l, v, c, d, s]) => `<div class="kpi"><div class="kpi-lbl">${l}</div><div class="kpi-val ${c}">${v}</div>
      <div class="kpi-sub">${d || esc(s)}</div></div>`).join("")}</div>

    <div class="g2">
      <div class="card"><div class="card-title">Виконання по відділах</div>
        <table class="t"><thead><tr><th>Відділ</th><th class="num">Відкритих</th><th class="num">Виконання</th><th>Завантаження</th><th>Прогноз розчистки</th></tr></thead><tbody>
        ${a.departments.map((d) => { const zz = zoneOf(d.u_week, z); return `<tr><td><b>${esc(d.icon)} ${esc(d.name)}</b></td><td class="num">${d.open_tasks}</td>
          <td class="num">${num(d.done_per_week)}/тиж</td><td style="min-width:120px"><div class="row" style="gap:6px;flex-wrap:nowrap"><div style="flex:1">${track(d.u_week, zz)}</div><b class="t-${zz} small">${d.u_week === null ? "—" : pct(d.u_week)}</b></div></td>
          <td>${d.weeks_to_clear === null ? "—" : num(d.weeks_to_clear) + " тиж."}</td></tr>`; }).join("")}</tbody></table>
        <p class="small muted" style="margin:8px 0 0">Виконання — середнє за 4 тижні. Прогноз розчистки — ${esc(a.formulas.weeks_to_clear)}.</p></div>
      <div class="card"><div class="card-title">Динаміка: створено vs виконано (по тижнях)</div>
        ${lineChart(a.trend.map((t) => wk(t.week)), [
          { name: "Створено", color: "var(--accent)", values: a.trend.map((t) => t.created) },
          { name: "Виконано", color: "var(--accent2)", values: a.trend.map((t) => t.done) }])}</div>
    </div>

    <div class="card" style="margin-bottom:14px"><div class="card-title">Активність за поточний тиждень</div>
      <table class="t"><thead><tr><th>День</th>${a.week_days.map((d) => `<th class="num">${weekday(d.date)} ${d.date.slice(8)}</th>`).join("")}<th class="num">Всього</th></tr></thead><tbody>
      ${[["Створено", "created", "c-blue"], ["Виконано", "done", "c-green"], ["Прострочено (дедлайн минув у цей день)", "overdue", "c-red"]].map(([l, key, c]) =>
        `<tr><td>${l}</td>${a.week_days.map((d) => `<td class="num ${d.future ? "muted" : ""}">${d.future ? "·" : d[key]}</td>`).join("")}
         <td class="num"><b class="${c}">${a.week_days.reduce((s, d) => s + d[key], 0)}</b></td></tr>`).join("")}</tbody></table></div>

    <div class="g2">
      <div class="card"><div class="card-title">Статус проєктів</div>
        <table class="t"><thead><tr><th>Проєкт</th><th>Статус</th><th class="num">Прогрес</th><th>Дедлайн</th><th>Прогноз</th></tr></thead><tbody>
        ${po.projects.map((p) => `<tr><td><a href="#/projects/${p.id}"><b>${esc(p.name)}</b></a><span class="sub">${esc(p.health.reasons[0]?.text || "")}</span></td>
          <td><span class="rag rag-${p.health.rag}">${RAG_T[p.health.rag]}</span></td><td class="num">${pct(p.health.progress ?? 0)}</td>
          <td>${fmtDate(p.deadline)}</td><td class="${p.forecast_finish > (p.deadline || "9") ? "danger-t" : ""}">${fmtDate(p.forecast_finish)}</td></tr>`).join("")}</tbody></table></div>
      <div class="card"><div class="card-title">Що горить і пропозиції</div>
        ${sig.signals.slice(0, 8).map((s) => `<div class="sig sig-${s.level}"><span class="ico">${s.level === "red" ? "🔴" : "🟡"}</span>
          <div class="txt">${esc(s.text)}<div class="act">→ ${esc(s.action)}</div></div></div>`).join("") || '<p class="muted">Нічого критичного 🎉</p>'}</div>
    </div>
    <p class="small muted">Звіт сформовано ${fmtDate(a.today)} автоматично з даних системи. Час циклу: ${a.kpi.cycle_days ?? "—"} дн. (n=${a.kpi.cycle_n}). Точність оцінок: ×${a.kpi.estimate_ratio ?? "—"} (n=${a.kpi.estimate_n}).</p>`;

  main.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => { days = +b.dataset.d; render(main); });
  main.querySelector("#pdf").onclick = () => window.print();
}

