import { avatar, esc, explainHTML, fmtDate, modal, num, pct, weekday } from "../ui.js";
import { state } from "../app.js";

export async function render(main) {
  const load = state.load;
  const zl = load.zone_labels;
  const z = load.zones.map((x) => Math.round(x * 100));
  const legend = [
    ["reserve", `< ${z[0]}%`], ["normal", `${z[0]}–${z[1]}%`], ["edge", `${z[1]}–${z[2]}%`],
    ["over", `${z[2]}–${z[3]}%`], ["critical", `> ${z[3]}%`], ["unavailable", "немає ємності"],
  ].map(([k, t]) => `<span class="pill z-${k}">${esc(zl[k])}: ${t}</span>`).join("");

  const head = load.days.map((d) => {
    const wd = weekday(d);
    return `<th class="${["Сб", "Нд"].includes(wd) ? "we" : ""}">${wd}<b>${d.slice(8)}</b>${d.slice(5, 7)}</th>`;
  }).join("");
  const rows = load.engineers.map((e) => `<tr><th class="name"><a href="#/engineers/${e.id}">${avatar(e.name, e.id, "sm")}${esc(e.name)}</a></th>${
    e.days.map((d, i) => {
      const label = d.zone === "idle" ? (d.capacity ? "" : "·") : d.u === null ? (d.load ? "!" : "—") : pct(d.u);
      const tip = `${fmtDate(d.date)}: ${zl[d.zone]}${d.reason ? " (" + d.reason + ")" : ""} · C=${num(d.capacity)} год · L=${num(d.load)} год`;
      return `<td class="z z-${d.zone} ${d.date === load.today ? "today" : ""}" data-e="${e.id}" data-i="${i}" title="${esc(tip)}">${label}</td>`;
    }).join("")}</tr>`).join("");

  main.innerHTML = `<div class="page-head"><h2>Інженери × дні</h2><span class="muted small">${load.days.length} днів від сьогодні · клік по клітинці — розрахунок</span></div>
    <div class="card heat-wrap"><div class="legend" style="margin-bottom:10px">${legend}</div><table class="heat"><thead><tr><th class="name"></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="small muted">«!» — на день без ємності припали години (наприклад, задача у вікні відпустки). ${esc(load.method)}</p>`;

  main.querySelectorAll("td[data-e]").forEach((td) => td.addEventListener("click", () => {
    const e = load.engineers.find((x) => x.id === +td.dataset.e);
    const d = e.days[+td.dataset.i];
    const tasks = d.tasks.length
      ? `<table class="t"><tr><th>Задача</th><th class="num">Год цього дня</th></tr>${d.tasks.map((t) =>
        `<tr><td>${esc(t.title)}</td><td class="num">${num(t.hours, 2)}</td></tr>`).join("")}</table>`
      : `<span class="muted">Задач на цей день немає</span>`;
    modal(`<h2>${esc(e.name)} — ${weekday(d.date)} ${fmtDate(d.date)}</h2>
      <p><span class="pill z-${d.zone}">${esc(zl[d.zone])}</span></p>
      ${explainHTML(d.explain.capacity, "Ємність дня")}<hr>${explainHTML(d.explain.u, "Завантаженість")}
      <h3>З чого складається навантаження</h3>${tasks}
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`);
  }));
}
