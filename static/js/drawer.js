// Бокова панель задачі: увесь контекст за секунду + швидкі дії керівника.
import { api, avatar, esc, fmtDate, num, opt, pct, prioPill, PRIO, statusPill, toast, track, daysBetween } from "./ui.js";
import { engName, isManager, projName, state, statusLabel } from "./app.js";
import { editTask, progress } from "./views/tasks.js";

let closeCurrent = null;
const RAG_LABEL = { green: "у графіку", amber: "є ризики", red: "потрібне втручання", done: "завершено" };

export async function openTask(id) {
  closeCurrent?.();
  const t = state.tasks.find((x) => x.id === id) || await api(`/api/tasks/${id}`).catch(() => null);
  if (!t) return toast("Задачу не знайдено або немає доступу", true);
  let ctx;
  try { ctx = await api(`/api/tasks/${id}/context`); } catch (e) { return toast(e.message, true); }
  const mgr = isManager();
  const f = ctx.forecast;
  const today = ctx.today;
  const lateFc = f.ef && t.deadline && f.ef > t.deadline && !["done", "cancelled"].includes(t.status);
  const overdue = t.deadline && t.deadline < today && !["done", "cancelled"].includes(t.status);
  const rem = t.remaining_effective;
  const avail = ctx.capacity_to_deadline;
  const al = ctx.assignee_load;
  const engOpts = state.engineers.map((e) => {
    const le = state.load.engineers.find((x) => x.id === e.id);
    const u = le?.horizons.week.u;
    return opt(e.id, `${e.name} — тиждень ${u === null || u === undefined ? "—" : pct(u)}`, t.assignee_id);
  }).join("");
  const linkRows = (arr) => arr.map((x) => `<div class="linkrow" data-open="${x.id}">
      <span class="tid">#${x.id}</span><span style="flex:1">${esc(x.title)}</span>${statusPill(x.status, statusLabel(x.status))}
      ${x.critical ? '<span class="pill z-critical">критичний</span>' : ""}<span class="small muted">${x.ef ? "прогноз " + fmtDate(x.ef) : ""}</span></div>`).join("")
    || '<div class="muted small">немає</div>';

  const bg = document.createElement("div");
  bg.className = "drawer-bg";
  const dr = document.createElement("aside");
  dr.className = "drawer";
  dr.innerHTML = `
    <div class="row"><span class="tid">#${t.id}</span>${statusPill(t.status, statusLabel(t.status))}${prioPill(t.priority)}
      ${f.critical ? '<span class="pill z-critical" title="Затримка зсуває завершення проєкту">🔥 критичний шлях</span>' : ""}
      <span class="spacer"></span><button class="btn small" id="dclose">✕</button></div>
    <h2>${esc(t.title)}</h2>
    <div class="row small muted">${esc(projName(t.project_id))}${ctx.project ? ` · <span class="rag rag-${ctx.project.health}">${RAG_LABEL[ctx.project.health]}</span>` : ""}
      ${t.task_type ? " · " + esc(t.task_type) : ""}</div>

    ${overdue ? `<div class="sig sig-red" style="margin-top:12px"><span class="ico">⏰</span><div class="txt">Прострочено на ${-daysBetween(t.deadline, today)} дн.</div></div>` : ""}
    ${!overdue && lateFc ? `<div class="sig sig-amber" style="margin-top:12px"><span class="ico">⚠️</span><div class="txt">Прогноз ${fmtDate(f.ef)} — пізніше дедлайну ${fmtDate(t.deadline)}
      <div class="act">Навіть якщо виконавець займеться лише нею.</div></div></div>` : ""}

    <div class="sec"><div class="sec-t">Ключове</div><div class="kv">
      <span>Виконавець</span><span class="row" style="gap:6px">${t.assignee_id ? avatar(engName(t.assignee_id), t.assignee_id, "sm") + esc(engName(t.assignee_id)) : '<span class="danger-t">не призначено</span>'}
        ${al ? `<span class="pill z-${al.week.zone}">тиждень ${al.week.u === null ? "—" : pct(al.week.u)}</span><span class="pill ${al.active_tasks > al.wip_limit ? "z-over" : ""}">WIP ${al.active_tasks}/${al.wip_limit}</span>` : ""}</span>
      <span>План</span><span>${fmtDate(t.start_date)} → <b class="${overdue ? "danger-t" : ""}">${fmtDate(t.deadline)}</b></span>
      <span>Прогноз виконання</span><span>${f.es ? `${fmtDate(f.es)} → <b class="${lateFc ? "danger-t" : "ok-t"}">${fmtDate(f.ef)}</b>` : "—"}
        ${f.flags.length ? `<span class="small warn"> ${esc(f.flags.join(", "))}</span>` : ""}</span>
      <span>Резерв часу</span><span>${f.float_days === null ? "—" : `${f.float_days} дн.`} ${f.driver ? `<span class="small muted">· чекає на #${f.driver}</span>` : ""}</span>
      <span>Залишок / ємність до дедлайну</span><span>${avail === null ? `${num(rem)} год` : `<div class="row" style="gap:8px;flex-wrap:nowrap"><div style="flex:1">${track(avail > 0 ? rem / avail : 2, avail > 0 && rem / avail <= 0.85 ? "normal" : avail > 0 && rem / avail <= 1 ? "edge" : "critical")}</div>
        <b>${num(rem)} / ${num(avail)} год</b></div>`}</span>
      <span>Оцінка О / Р / П</span><span>${num(t.est_opt)} / ${num(t.est_real)} / ${num(t.est_pess)} год</span>
      <span>Факт / переробки</span><span>${num(t.actual_hours)} / ${num(t.rework_hours)} год</span>
      ${mgr ? `<span>Вартість дня затримки</span><span>${num(t.delay_cost_per_day, 0)} ${esc(state.meta.currency)}</span>` : ""}
    </div><p class="small muted" style="margin:8px 0 0">Прогноз оптимістичний: виконавець працює лише над цією задачею з урахуванням відпусток і нарад. Черга задач — етап 2.</p></div>

    ${mgr ? `<div class="sec"><div class="sec-t">Швидкі дії</div><div class="form-grid">
      <label class="f">Статус<select id="qStatus">${state.meta.statuses.map((s) => opt(s.key, s.label, t.status)).join("")}</select></label>
      <label class="f">Пріоритет<select id="qPrio">${[1, 2, 3, 4].map((p) => opt(p, PRIO[p], t.priority)).join("")}</select></label>
      <label class="f" style="grid-column:1/-1">Виконавець (з завантаженням на тиждень)<select id="qAssignee"><option value="">— не призначено —</option>${engOpts}</select></label>
      <label class="f">Старт<input type="date" id="qStart" value="${t.start_date ?? ""}"></label>
      <label class="f">Дедлайн<input type="date" id="qDeadline" value="${t.deadline ?? ""}"></label></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="qFull">✏️ Повна форма</button><button class="btn" id="qGantt">📊 На Gantt</button></div></div>`
    : `<div class="sec"><button class="btn primary" id="qProgress">Оновити статус і години</button></div>`}

    <div class="sec"><div class="sec-t">Чекає на (попередники)</div>${linkRows(ctx.predecessors)}</div>
    <div class="sec"><div class="sec-t">Від неї залежать</div>${linkRows(ctx.successors)}</div>
    ${t.blockers.length ? `<div class="sec"><div class="sec-t">Блокери</div>${t.blockers.map((b) => `<div class="small">• ${esc(b.kind)}: ${esc(b.description)} ${b.active ? '<span class="pill z-critical">діє</span>' : '<span class="pill">ризик</span>'} ${b.owner ? "· " + esc(b.owner) : ""}</div>`).join("")}</div>` : ""}
    ${ctx.history.length ? `<div class="sec"><div class="sec-t">Історія</div>${ctx.history.map((h) => `<div class="feed-item"><span class="when">${esc((h.ts || "").slice(5, 16).replace("T", " "))}</span>
      <span><b>${esc(h.user)}</b> ${esc(h.field === "*" ? h.new || h.old : `${h.field}: ${h.old || "—"} → ${h.new || "—"}`)}</span></div>`).join("")}</div>` : ""}`;

  document.body.append(bg, dr);
  const close = () => { bg.remove(); dr.remove(); document.removeEventListener("keydown", onKey); closeCurrent = null; };
  const onKey = (e) => { if (e.key === "Escape" && !document.querySelector(".modal-bg")) close(); };
  closeCurrent = close;
  bg.onclick = close;
  document.addEventListener("keydown", onKey);
  dr.querySelector("#dclose").onclick = close;
  dr.querySelectorAll("[data-open]").forEach((r) => r.onclick = () => openTask(+r.dataset.open));

  const quick = async (fields, body) => {
    try {
      await api(`/api/tasks/${t.id}/quick`, { method: "PATCH", body: { ...body, fields } });
      toast("Збережено");
      close();
      openTask(t.id);
    } catch (e) { toast(e.message, true); }
  };
  if (mgr) {
    dr.querySelector("#qStatus").onchange = (e) => quick(["status"], { status: e.target.value });
    dr.querySelector("#qPrio").onchange = (e) => quick(["priority"], { priority: +e.target.value });
    dr.querySelector("#qAssignee").onchange = (e) => quick(["assignee_id"], { assignee_id: e.target.value ? +e.target.value : null });
    dr.querySelector("#qStart").onchange = (e) => quick(["start_date"], { start_date: e.target.value || null });
    dr.querySelector("#qDeadline").onchange = (e) => quick(["deadline"], { deadline: e.target.value || null });
    dr.querySelector("#qFull").onclick = () => { close(); editTask(t, state.tasks); };
    dr.querySelector("#qGantt").onclick = () => { close(); location.hash = `#/gantt/${t.project_id ?? ""}`; };
  } else {
    dr.querySelector("#qProgress").onclick = () => { close(); progress(t); };
  }
}
