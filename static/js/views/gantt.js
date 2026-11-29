// Gantt: план (старт→дедлайн), прогноз (тонка смуга), залежності, критичний шлях, перетягування.
import { addDays, api, avatar, daysBetween, esc, fmtDate, toast, weekday } from "../ui.js";
import { engName, isManager, projColor, state } from "../app.js";
import { openTask } from "../drawer.js";

const opts = { zoom: 26, critOnly: false, showDone: false };
const RAG_T = { green: "у графіку", amber: "ризики", red: "втручання", done: "завершено" };
const MONTHS = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"];

export async function render(main, args) {
  const pid = args?.[0] ? +args[0] : null;
  const data = await api(`/api/gantt${pid ? `?project_id=${pid}` : ""}`);
  main.innerHTML = `<div class="page-head no-print"><h2>${pid ? esc(state.projects.find((p) => p.id === pid)?.name ?? "Проєкт") : "Усі проєкти"}</h2>
      <select id="gp"><option value="">Усі проєкти</option>${state.projects.map((p) => `<option value="${p.id}" ${p.id === pid ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
      <span class="spacer"></span>
      <label class="row small"><input type="checkbox" id="gcrit" ${opts.critOnly ? "checked" : ""}> лише критичний шлях</label>
      <label class="row small"><input type="checkbox" id="gdone" ${opts.showDone ? "checked" : ""}> показати завершені</label>
      <div class="seg">${[[14, "Квартал"], [26, "Місяць"], [44, "Тиждень"]].map(([z, l]) => `<button data-z="${z}" class="${opts.zoom === z ? "active" : ""}">${l}</button>`).join("")}</div></div>
    <div id="gwrap"></div>
    <p class="small muted" style="margin-top:10px">${esc(data.method)}${isManager() ? " Перетягніть смугу, щоб зсунути задачу; потягніть за край, щоб змінити старт чи дедлайн." : ""}</p>`;
  main.querySelector("#gp").onchange = (e) => { location.hash = `#/gantt/${e.target.value}`; };
  main.querySelector("#gcrit").onchange = (e) => { opts.critOnly = e.target.checked; render(main, args); };
  main.querySelector("#gdone").onchange = (e) => { opts.showDone = e.target.checked; render(main, args); };
  main.querySelectorAll("[data-z]").forEach((b) => b.onclick = () => { opts.zoom = +b.dataset.z; render(main, args); });
  drawGantt(main.querySelector("#gwrap"), data, { group: !pid });
}

export function drawGantt(el, data, { group = true } = {}) {
  const today = data.today;
  let rows = data.rows.filter((r) => (opts.showDone || r.status !== "done") && (!opts.critOnly || r.critical));
  if (!rows.length) { el.innerHTML = `<div class="card muted">Немає задач для показу</div>`; return; }
  // межі шкали
  const dates = [today];
  rows.forEach((r) => [r.start_date, r.deadline, r.es, r.ef].forEach((d) => d && dates.push(d)));
  data.projects.forEach((p) => [p.start_date, p.deadline, p.forecast_finish].forEach((d) => d && dates.push(d)));
  dates.sort();
  const from = addDays(dates[0], -3), to = addDays(dates[dates.length - 1], 7);
  const nDays = daysBetween(from, to) + 1, Z = opts.zoom, W = nDays * Z;
  const X = (d) => daysBetween(from, d) * Z;

  // рядки: заголовок проєкту + його задачі
  const lines = [];
  const pmap = Object.fromEntries(data.projects.map((p) => [p.id, p]));
  const pids = [...new Set(rows.map((r) => r.project_id))];
  pids.forEach((pid) => {
    if (group || pids.length > 1 || pmap[pid]) lines.push({ type: "proj", p: pmap[pid] ?? { id: null, name: "Без проєкту", color: "#8a9bb5" } });
    rows.filter((r) => r.project_id === pid).forEach((r) => lines.push({ type: "task", r }));
  });

  // шкала
  let head = "", grid = "";
  for (let i = 0; i < nDays; i++) {
    const d = addDays(from, i), wd = weekday(d), we = wd === "Сб" || wd === "Нд";
    if (we) grid += `<div class="g-day we" style="left:${i * Z}px;width:${Z}px"></div>`;
    else if (Z >= 20 || wd === "Пн") grid += `<div class="g-day" style="left:${i * Z}px"></div>`;
    if (d.endsWith("-01") || i === 0) head += `<div class="g-month" style="left:${i * Z}px">${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}</div>`;
    if (Z >= 20 || wd === "Пн") head += `<div class="g-dnum ${we ? "we" : ""}" style="left:${i * Z}px;width:${Z >= 20 ? Z : Z * 7}px">${Z >= 20 ? d.slice(8) : fmtDate(d).slice(0, 5)}</div>`;
  }

  const H = 34;
  const left = lines.map((l) => l.type === "proj"
    ? `<div class="g-row proj" data-proj="${l.p.id ?? ""}"><span class="dot" style="margin:0;background:${l.p.color}"></span><span class="ttl">${esc(l.p.name)}</span>
        ${l.p.health ? `<span class="rag rag-${l.p.health.rag}">${RAG_T[l.p.health.rag]}</span>` : ""}</div>`
    : `<div class="g-row" data-open="${l.r.id}" title="${esc(l.r.title)}"><span class="tid small">#${l.r.id}</span><span class="ttl">${esc(l.r.title)}</span>
        ${l.r.assignee_id ? avatar(engName(l.r.assignee_id), l.r.assignee_id, "sm") : '<span class="small danger-t">—</span>'}</div>`).join("");

  const pos = {};
  const bars = lines.map((l, i) => {
    const top = i * H;
    if (l.type === "proj") {
      const p = l.p;
      if (!p.start_date && !p.deadline) return "";
      const s = p.start_date || today, e = p.deadline || p.forecast_finish || today;
      const prog = p.health?.progress ?? 0;
      return `<div style="position:absolute;top:${top}px;left:0;right:0;height:${H}px">
        <div class="pbar" style="left:${X(s)}px;width:${Math.max(Z, X(e) - X(s) + Z)}px;background:${p.color}"></div>
        <div class="pdone" style="left:${X(s)}px;width:${Math.max(0, (X(e) - X(s) + Z) * prog)}px;background:${p.color}" title="Виконано ${Math.round(prog * 100)}% за годинами"></div>
        ${p.deadline ? `<div class="milestone" style="left:${X(p.deadline) + Z / 2 - 6}px;background:${p.color}" title="Дедлайн проєкту ${fmtDate(p.deadline)}"></div>` : ""}
        ${p.forecast_finish ? `<div class="milestone" style="left:${X(p.forecast_finish) + Z / 2 - 6}px;background:transparent;border:2px dashed ${p.forecast_finish > (p.deadline || "9999") ? "var(--danger)" : p.color}" title="Прогноз завершення ${fmtDate(p.forecast_finish)}"></div>` : ""}</div>`;
    }
    const r = l.r;
    const s = r.start_date || r.es || today;
    const e = r.status === "done" ? (r.ef || r.deadline || s) : (r.deadline || r.ef || s);
    const left = X(s), width = Math.max(Z, X(e) - X(s) + Z);
    pos[r.id] = { x1: left, x2: left + width, y: top + H / 2 };
    const color = r.status === "done" ? "var(--ok)" : projColor(r.project_id);
    const fc = r.es && r.ef && r.status !== "done"
      ? `<div class="fc ${r.late_forecast ? "late" : ""}" style="top:${top + 29}px;left:${X(r.es)}px;width:${Math.max(4, X(r.ef) - X(r.es) + Z)}px"></div>` : "";
    const tip = `#${r.id} ${r.title}\nплан: ${fmtDate(r.start_date)} → ${fmtDate(r.deadline)}\nпрогноз: ${fmtDate(r.es)} → ${fmtDate(r.ef)}${r.float_days !== null ? `\nрезерв: ${r.float_days} дн.` : ""}${r.critical ? "\n🔥 критичний шлях" : ""}${r.late_forecast ? "\n⚠ прогноз пізніше дедлайну" : ""}`;
    return `<div class="bar ${r.critical ? "crit" : ""} ${r.status === "done" ? "done" : ""} ${r.deadline ? "" : "nodl"}" data-bar="${r.id}"
        style="top:${top + 7}px;left:${left}px;width:${width}px;background:${color}" title="${esc(tip)}">
        ${isManager() && r.status !== "done" ? `<span class="h l" data-h="l"></span><span class="h r" data-h="r"></span>` : ""}
        ${width > 60 ? esc(r.title) : ""}</div>${fc}`;
  }).join("");

  // стрілки залежностей (від кінця попередника до початку наступника)
  const arrows = rows.flatMap((r) => r.deps.filter((d) => pos[d] && pos[r.id]).map((d) => {
    const a = pos[d], b = pos[r.id];
    const x1 = a.x2, y1 = a.y, x2 = b.x1, y2 = b.y, mx = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 12));
    const crit = r.critical && rows.find((x) => x.id === d)?.critical;
    const col = crit ? "var(--danger)" : "var(--text2)";
    return `<path d="M${x1},${y1} H${mx} V${y2} H${x2 - 2}" fill="none" stroke="${col}" stroke-width="1.4" opacity=".75" marker-end="url(#ah${crit ? "c" : ""})"/>`;
  })).join("");

  const totalH = lines.length * H;
  el.innerHTML = `<div class="gantt">
    <div class="g-left"><div class="g-head">Задача · виконавець</div>${left}</div>
    <div class="g-right" id="gright"><div style="width:${W}px">
      <div class="g-head" style="position:relative">${head}</div>
      <div class="g-canvas" style="height:${totalH}px">${grid}
        ${lines.map((_, i) => `<div style="position:absolute;left:0;right:0;top:${(i + 1) * H - 1}px;border-top:1px solid var(--border)"></div>`).join("")}
        <svg class="g-arrows" width="${W}" height="${totalH}"><defs>
          <marker id="ah" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="var(--text2)"/></marker>
          <marker id="ahc" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="var(--danger)"/></marker>
        </defs>${arrows}</svg>
        ${bars}
        <div class="g-today" style="left:${X(today) + Z / 2}px"></div>
      </div></div></div></div>`;

  // прокрутка до «сьогодні»
  const gr = el.querySelector("#gright");
  gr.scrollLeft = Math.max(0, X(today) - 200);
  el.querySelectorAll("[data-open]").forEach((r) => r.onclick = () => openTask(+r.dataset.open));
  el.querySelectorAll("[data-proj]").forEach((r) => r.onclick = () => { if (r.dataset.proj) location.hash = `#/projects/${r.dataset.proj}`; });
  bindDrag(el, rows, Z, today);
}

function bindDrag(el, rows, Z, today) {
  el.querySelectorAll("[data-bar]").forEach((bar) => {
    const r = rows.find((x) => x.id === +bar.dataset.bar);
    if (!isManager() || r.status === "done") { bar.onclick = () => openTask(r.id); return; }
    bar.addEventListener("pointerdown", (ev) => {
      if (!isManager() || r.status === "done") return;
      const mode = ev.target.dataset.h || "move";
      const startX = ev.clientX, left0 = bar.offsetLeft, w0 = bar.offsetWidth;
      let moved = false, dd = 0;
      const tip = document.createElement("div");
      tip.className = "g-tip";
      bar.setPointerCapture(ev.pointerId);
      document.body.classList.add("dragging");
      const s0 = r.start_date || r.es || today, e0 = r.deadline || r.ef || s0;
      const onMove = (e) => {
        dd = Math.round((e.clientX - startX) / Z);
        if (Math.abs(e.clientX - startX) > 3) moved = true;
        if (!moved) return;
        if (!tip.isConnected) document.body.appendChild(tip);
        let ns = s0, ne = e0;
        if (mode === "move") { ns = addDays(s0, dd); ne = addDays(e0, dd); bar.style.left = `${left0 + dd * Z}px`; }
        if (mode === "r") { ne = addDays(e0, dd); if (ne < s0) ne = s0; bar.style.width = `${Math.max(Z, w0 + dd * Z)}px`; }
        if (mode === "l") { ns = addDays(s0, dd); if (ns > e0) ns = e0; bar.style.left = `${left0 + dd * Z}px`; bar.style.width = `${Math.max(Z, w0 - dd * Z)}px`; }
        tip.textContent = `${fmtDate(ns)} → ${fmtDate(ne)}`;
        tip.style.left = `${e.clientX + 12}px`;
        tip.style.top = `${e.clientY + 12}px`;
        bar._new = { ns, ne };
      };
      const onUp = async () => {
        bar.removeEventListener("pointermove", onMove);
        bar.removeEventListener("pointerup", onUp);
        tip.remove();
        document.body.classList.remove("dragging");
        if (!moved) { openTask(r.id); return; }
        if (!dd) return;
        const { ns, ne } = bar._new;
        const fields = mode === "move" ? ["start_date", "deadline"] : mode === "r" ? ["deadline"] : ["start_date"];
        try {
          await api(`/api/tasks/${r.id}/quick`, { method: "PATCH", body: { start_date: ns, deadline: ne, fields } });
          toast(`#${r.id}: ${fmtDate(ns)} → ${fmtDate(ne)}`);
        } catch (e) { toast(e.message, true); bar.style.left = `${left0}px`; bar.style.width = `${w0}px`; }
      };
      bar.addEventListener("pointermove", onMove);
      bar.addEventListener("pointerup", onUp);
    });
  });
}
