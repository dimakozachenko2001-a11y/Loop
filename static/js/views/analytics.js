import { api, esc, fmtDate, modal, explainHTML, num, pct, track } from "../ui.js";
import { state } from "../app.js";
import { barChart, delta, lineChart } from "../charts.js";
import { openTask } from "../drawer.js";

let days = 30;

export async function render(main) {
  const [a, sig, po] = await Promise.all([api(`/api/analytics?days=${days}`), api("/api/signals"), api("/api/projects/overview")]);
  const k = a.kpi, weeks = days / 7;
  const thr = k.done / weeks, thrPrev = k.done_prev / weeks;
  const ratio = k.estimate_ratio;
  const kpis = [
    ["🚀 Пропускна здатність", `${num(thr)} /тиж`, "c-green", delta(thr, thrPrev), "throughput",
      { formula: `${k.done} задач / ${num(weeks)} тиж = ${num(thr)}`, inputs: { "завершено за період": k.done, "тижнів у періоді": num(weeks) } }],
    ["⏱ Час циклу", k.cycle_days === null ? "—" : `${k.cycle_days} дн.`, "", delta(k.cycle_days, k.cycle_prev, { invert: true, unit: " дн." }), "cycle",
      { formula: a.formulas.cycle, inputs: { "вибірка": k.cycle_n } }],
    ["🎯 Виконання в строк", k.on_time === null ? "—" : pct(k.on_time), "c-blue", delta(k.on_time, k.on_time_prev, { pct: true }), "ontime",
      { formula: a.formulas.on_time, inputs: { "вибірка": k.on_time_n } }],
    ["📏 Точність оцінок", ratio === null ? "—" : `×${ratio}`, ratio && Math.abs(ratio - 1) > 0.15 ? "c-orange" : "c-green",
      ratio === null ? "" : `<span class="muted">${ratio > 1 ? `недооцінюємо на ${Math.round((ratio - 1) * 100)}%` : ratio < 1 ? `переоцінюємо на ${Math.round((1 - ratio) * 100)}%` : "точно"} · n=${k.estimate_n}</span>`, "est",
      { formula: a.formulas.estimate_ratio, inputs: { "вибірка": k.estimate_n } }],
    ["📊 Завантаження", k.team_u_week === null ? "—" : pct(k.team_u_week), "c-orange", `<span class="muted">команда, поточний тиждень</span>`, "load", null],
    ["🔁 Переробки", k.rework_share === null ? "—" : pct(k.rework_share), k.rework_share > 0.1 ? "c-red" : "c-green", `<span class="muted">${num(k.rework_hours)} год за період</span>`, "rework",
      { formula: a.formulas.rework_share, inputs: { "переробки, год": k.rework_hours, "фактичні, год": k.actual_hours } }],
  ];
  const risks = [
    ...po.projects.filter((p) => p.health.rag === "red").map((p) => ({ level: "red", text: `Проєкт «${p.name}»: ${p.health.reasons[0]?.text}`, action: p.health.reasons[0]?.action, href: `#/projects/${p.id}` })),
    ...sig.signals.slice(0, 8),
  ].slice(0, 8);
  const estTable = (rows, title) => `<div><div class="small muted" style="font-weight:700;margin:4px 0 6px">${title}</div>
    <table class="t"><thead><tr><th></th><th class="num">Факт / оцінка</th><th class="num">n</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.key)}</td><td class="num"><b class="${Math.abs(r.median - 1) > 0.15 ? "warn" : "ok-t"}">×${r.median}</b></td><td class="num">${r.n}</td>
      <td>${r.calibrated ? '<span class="pill z-normal">достатньо даних</span>' : `<span class="pill">мало даних (&lt;${a.min_sample})</span>`}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">Ще немає завершених задач з оцінкою</td></tr>'}</tbody></table></div>`;
  const ph = a.project_hours.filter((p) => p.actual + p.remaining > 0);
  const maxH = Math.max(1, ...ph.map((p) => p.actual + p.remaining));

  main.innerHTML = `<div class="page-head"><h2>Аналітика</h2><span class="muted small">клік по показнику — як рахується</span><span class="spacer"></span>
      <div class="seg">${[[7, "Тиждень"], [30, "Місяць"], [90, "Квартал"]].map(([d, l]) => `<button data-d="${d}" class="${d === days ? "active" : ""}">${l}</button>`).join("")}</div></div>
    <div class="kpi-row">${kpis.map(([l, v, c, d, key]) => `<div class="kpi" data-k="${key}"><div class="kpi-lbl">${l}</div><div class="kpi-val ${c}">${v}</div><div class="kpi-sub">${d}</div></div>`).join("")}</div>

    <div class="g2">
      <div class="card"><div class="card-title">Завантаження по співробітниках (тиждень)</div>
        ${[...state.load.engineers].sort((x, y) => (y.horizons.week.u ?? -1) - (x.horizons.week.u ?? -1)).map((e) => { const h = e.horizons.week; return `<div class="lbar" data-eng="${e.id}">
          <div class="who">${esc(e.name)}</div>${track(h.u, h.zone)}<div class="pct t-${h.zone}">${h.u === null ? "—" : pct(h.u)}</div></div>`; }).join("")}</div>
      <div class="card"><div class="card-title">Ризики та проблеми</div>
        ${risks.map((r) => `<div class="sig sig-${r.level}" ${r.task_ids?.length ? `data-open="${r.task_ids[0]}"` : r.href ? `data-href="${r.href}"` : ""} style="cursor:pointer">
          <span class="ico">${r.level === "red" ? "🔴" : "🟡"}</span><div class="txt">${esc(r.text)}${r.action ? `<div class="act">→ ${esc(r.action)}</div>` : ""}</div></div>`).join("") || '<p class="muted">Ризиків не виявлено 🎉</p>'}</div>
    </div>

    <div class="g2">
      <div class="card"><div class="card-title">Пропускна здатність: виконано задач по тижнях</div>
        ${barChart(a.trend.map((t) => ({ label: fmtDate(t.week).slice(0, 5), value: t.done, color: "var(--accent2)" })))}</div>
      <div class="card"><div class="card-title">Години по проєктах: виконано / залишилось</div>
        ${ph.map((p) => `<div class="hbar"><span><b>${esc(p.name)}</b></span>
          <div class="stack" style="width:${Math.round(((p.actual + p.remaining) / maxH) * 100)}%"><i style="width:${(p.actual / (p.actual + p.remaining)) * 100}%;background:${p.color}"></i><i style="flex:1;background:color-mix(in srgb, ${p.color} 30%, transparent)"></i></div>
          <span class="small muted num">${num(p.actual, 0)} / ${num(p.remaining, 0)} год</span></div>`).join("")}
        <div class="legend-row"><span style="--c:var(--accent)">виконано (факт)</span><span style="--c:color-mix(in srgb, var(--accent) 30%, transparent)">залишилось</span></div></div>
    </div>

    <div class="g2">
      <div class="card"><div class="card-title">Точність оцінок (медіана факт / базова оцінка)</div>
        <div class="g2" style="margin:0">${estTable(a.estimate_by_type, "За типом задачі")}${estTable(a.estimate_by_engineer, "За виконавцем")}</div>
        <p class="small muted" style="margin:8px 0 0">×1.20 = задачі тривають на 20% довше за оцінку. Висновки робіть лише там, де вибірка ≥ ${a.min_sample}. Калібрування коефіцієнтів — етап 5.</p></div>
      <div class="card"><div class="card-title">Тренд завантаження команди (щоденні знімки)</div>
        ${a.load_trend.length >= 2 ? lineChart(a.load_trend.map((x) => fmtDate(x.date).slice(0, 5)), [{ name: "U тижня, команда", color: "var(--warn)", values: a.load_trend.map((x) => x.u) }], { pct: true })
          : `<p class="muted">Знімки завантаження робляться автоматично раз на день разом із бекапом. Зараз точок: ${a.load_trend.length}. Графік з'явиться, щойно накопичиться хоча б 2 дні.</p>`}</div>
    </div>`;

  main.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => { days = +b.dataset.d; render(main); });
  main.querySelectorAll("[data-eng]").forEach((b) => b.onclick = () => { location.hash = `#/engineers/${b.dataset.eng}`; });
  main.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => openTask(+b.dataset.open));
  main.querySelectorAll("[data-href]").forEach((b) => b.onclick = () => { location.hash = b.dataset.href; });
  main.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => {
    const x = kpis.find((q) => q[4] === b.dataset.k);
    if (!x[5]) return;
    modal(`<h2>${esc(x[0])}</h2>${explainHTML(x[5])}<div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`);
  });
}
