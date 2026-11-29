import { api, avatar, esc, fmtDate, formData, modal, num, opt, pct, plural, prioPill, showExplain, statusPill, toast, track, WD } from "../ui.js";
import { deptName, isManager, projName, state, statusLabel } from "../app.js";

export async function render(main, args) {
  if (args[0]) return profile(main, +args[0]);
  const mgr = isManager();
  if (!mgr && state.me.engineer_id) return profile(main, state.me.engineer_id);
  const load = state.load;
  const byId = Object.fromEntries(load.engineers.map((e) => [e.id, e]));
  const openCount = (id) => state.tasks.filter((t) => t.assignee_id === id && !["done", "cancelled"].includes(t.status)).length;
  const sorted = [...load.engineers].sort((a, b) => (b.horizons.week.u ?? -1) - (a.horizons.week.u ?? -1));

  main.innerHTML = `<div class="page-head"><h2>Команда</h2><span class="spacer"></span>
      <button class="btn primary" id="new">+ Інженер</button></div>
    <div class="grid-cards" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">
      ${state.engineers.map((e) => { const w = byId[e.id]?.horizons.week; const n = openCount(e.id); return `<div class="card person" data-go="${e.id}">
        <div class="row" style="align-items:flex-start">${avatar(e.name, e.id)}<span class="spacer"></span>
          <button class="btn small" data-edit="${e.id}">Змінити</button></div>
        <div class="name">${esc(e.name)}${e.active ? "" : ' <span class="pill">неактивний</span>'}</div><div class="role">${esc(e.role_title)}</div>
        <div class="meta"><span>🏢 ${esc(deptName(e.department_id))}</span><span>📋 ${n} ${plural(n, "задача", "задачі", "задач")}</span><span>💰 ${num(e.hourly_rate, 0)} ${esc(state.meta.currency)}/год</span></div>
        ${w ? `<div class="barrow">${track(w.u, w.zone)}<b class="t-${w.zone}">${w.u === null ? "—" : pct(w.u)}</b></div>` : '<div class="muted small">неактивний — не входить у розрахунок</div>'}
      </div>`; }).join("")}
    </div>
    <div class="g2" style="margin-top:14px">
      <div class="card"><div class="card-title">Завантаження команди (тиждень)</div>
        ${sorted.map((e) => { const w = e.horizons.week; return `<div class="lbar" data-go="${e.id}"><div class="who">${esc(e.name)}<small>${esc(e.role_title)}</small></div>
          ${track(w.u, w.zone)}<div class="pct t-${w.zone}">${w.u === null ? "—" : pct(w.u)}</div></div>`; }).join("")}</div>
      <div class="card table-card"><div class="card-title" style="padding:12px 10px 0">Параметри ємності та вартості</div><table class="t"><thead><tr>
        <th>Ім'я</th><th class="num">Год/день</th><th class="num">Фокус</th><th class="num">Ставка</th><th class="num">Понаднорм.</th><th class="num">WIP</th><th>Логін</th></tr></thead><tbody>
        ${state.engineers.map((e) => `<tr data-edit="${e.id}" style="cursor:pointer"><td><b>${esc(e.name)}</b></td><td class="num">${num(e.hours_per_day)}</td>
          <td class="num">${num(e.focus, 2)}</td><td class="num">${num(e.hourly_rate, 0)}</td><td class="num">×${num(e.overtime_mult, 2)}</td>
          <td class="num">${e.wip_limit ?? "—"}</td><td class="muted">${esc(e.login ?? "—")}</td></tr>`).join("")}</tbody></table></div>
    </div>`;
  main.querySelector("#new").onclick = () => editEngineer(null);
  main.querySelectorAll("[data-go]").forEach((c) => c.onclick = () => { location.hash = `#/engineers/${c.dataset.go}`; });
  main.querySelectorAll("[data-edit]").forEach((b) => b.onclick = (ev) => {
    ev.stopPropagation();
    editEngineer(state.engineers.find((e) => e.id === +b.dataset.edit));
  });
}

async function profile(main, id) {
  const mgr = isManager();
  const [e, load, tasks] = await Promise.all([api(`/api/engineers/${id}`), api("/api/load"), api(`/api/tasks?assignee_id=${id}`)]);
  const le = load.engineers.find((x) => x.id === id);
  const skills = state.skills.map((s) => `<span class="chip lvl-${e.skills[s.id] ?? 0}">${esc(s.name)}: ${e.skills[s.id] ?? 0}</span>`).join(" ");
  const hz = le ? Object.entries(le.horizons).map(([k, h]) =>
    `<div class="h z-${h.zone}" data-hz="${k}"><div class="v">${h.u === null ? "—" : pct(h.u)}</div><div class="l">${esc(h.label)}</div></div>`).join("") : "";
  const open = tasks.filter((t) => !["done", "cancelled"].includes(t.status));

  main.innerHTML = `<div class="card row" style="margin-bottom:14px">${avatar(e.name, e.id, "lg")}
      <div><h2 style="margin:0">${esc(e.name)}</h2><div class="muted">${esc(e.role_title)} · 🏢 ${esc(deptName(e.department_id))}</div></div><span class="spacer"></span>
      ${mgr ? `<a class="btn" href="#/engineers">← Команда</a><button class="btn primary" id="edit">Змінити</button>` : ""}</div>
    <div class="grid-cards">
      <div class="panel"><div class="card-title">Завантаженість</div><div class="horizons">${hz}</div>
        <div class="small muted">Робочих год/день: ${num(e.hours_per_day)} · фокус ${num(e.focus, 2)} · WIP ${le?.active_tasks ?? 0}/${le?.wip_limit ?? "—"}
        ${mgr ? `<br>Ставка: ${num(e.hourly_rate, 0)} ${esc(state.meta.currency)}/год · понаднормові × ${num(e.overtime_mult, 2)}` : ""}</div>
        ${le?.overload_streak_days ? `<p class="warn small">Перевантаження ${le.overload_streak_days} робочих днів поспіль — сигнал для планування.</p>` : ""}
      </div>
      <div class="panel"><div class="card-title">Навички</div><div class="row" style="gap:6px">${skills}</div></div>
    </div>
    <h2>Відкриті задачі (${open.length})</h2>
    <div class="card table-card"><table class="t"><thead><tr><th>ID</th><th>Задача</th><th>Пріоритет</th><th>Статус</th><th class="num">Залишок</th><th>Дедлайн</th></tr></thead><tbody>
      ${open.map((t) => `<tr data-open="${t.id}" style="cursor:pointer"><td><span class="tid">#${t.id}</span></td><td><b>${esc(t.title)}</b><span class="sub">${esc(projName(t.project_id))}</span></td>
        <td>${prioPill(t.priority)}</td><td>${statusPill(t.status, statusLabel(t.status))}</td>
        <td class="num">${num(t.remaining_effective)}</td><td>${fmtDate(t.deadline)}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Немає</td></tr>'}</tbody></table></div>
    <div class="grid-cards" style="margin-top:12px">
      <div class="panel"><div class="row card-title"><span>Відпустки та відсутності</span><span class="spacer"></span>${mgr ? `<button class="btn small" id="addAbs">+ Додати</button>` : ""}</div>
        <ul class="plain">${e.absences.map((a) => `<li>${fmtDate(a.date_from)} – ${fmtDate(a.date_to)}: ${esc(a.kind)}${a.hours_per_day ? ` (${num(a.hours_per_day)} год/день)` : " (увесь день)"} ${esc(a.note)}
          ${mgr ? `<button class="btn small danger" data-delabs="${a.id}">×</button>` : ""}</li>`).join("") || '<li class="muted">Немає</li>'}</ul></div>
      <div class="panel"><div class="row card-title"><span>Регулярні наради</span><span class="spacer"></span>${mgr ? `<button class="btn small" id="addMeet">+ Додати</button>` : ""}</div>
        <ul class="plain">${e.meetings.map((m) => `<li>${esc(m.title)}: ${m.weekdays.map((d) => WD[d]).join(", ")} · ${num(m.hours, 2)} год
          ${mgr ? `<button class="btn small danger" data-delmeet="${m.id}">×</button>` : ""}</li>`).join("") || '<li class="muted">Немає</li>'}</ul></div>
    </div>
    ${!mgr ? `<h2>Пароль</h2><div class="panel"><form class="row" id="pw"><input type="password" name="old_password" placeholder="Старий пароль">
      <input type="password" name="new_password" placeholder="Новий пароль (≥4)"><button class="btn">Змінити пароль</button></form></div>` : ""}`;

  main.querySelectorAll("[data-open]").forEach((r) => r.onclick = () => window.openTask(+r.dataset.open));
  main.querySelectorAll("[data-hz]").forEach((el) => el.onclick = () => {
    const h = le.horizons[el.dataset.hz];
    showExplain(`${e.name} — ${h.label}`, [["Завантаженість", h.explain]]);
  });
  main.querySelector("#edit")?.addEventListener("click", () => editEngineer({ ...e, login: state.engineers.find((x) => x.id === id)?.login }));
  main.querySelector("#addAbs")?.addEventListener("click", () => addAbsence(id));
  main.querySelector("#addMeet")?.addEventListener("click", () => addMeeting(id));
  main.querySelectorAll("[data-delabs]").forEach((b) => b.onclick = () => del(`/api/absences/${b.dataset.delabs}`));
  main.querySelectorAll("[data-delmeet]").forEach((b) => b.onclick = () => del(`/api/meetings/${b.dataset.delmeet}`));
  main.querySelector("#pw")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try { await api("/api/auth/password", { method: "POST", body: formData(ev.target) }); toast("Пароль змінено"); ev.target.reset(); }
    catch (err) { toast(err.message, true); }
  });
}

async function del(url) {
  if (!confirm("Видалити?")) return;
  try { await api(url, { method: "DELETE" }); } catch (e) { toast(e.message, true); }
}

function editEngineer(e) {
  const v = e || { hours_per_day: 8, focus: 0.8, hourly_rate: 0, overtime_mult: 1.5, active: true };
  modal(`<h2>${e ? esc(e.name) : "Новий інженер"}</h2><form id="ef" class="form-grid">
      <label class="f">Ім'я<input name="name" value="${esc(v.name)}" required></label>
      <label class="f">Роль<input name="role_title" value="${esc(v.role_title)}"></label>
      <label class="f">Відділ<select name="department_id" data-type="int"><option value="">—</option>${state.departments.map((d) => opt(d.id, d.icon + " " + d.name, v.department_id)).join("")}</select></label>
      <label class="f">Робочих год/день<input type="number" step="0.5" min="0" max="24" name="hours_per_day" value="${v.hours_per_day}"></label>
      <label class="f" title="Частка часу на задачі (0–1)">Фокус<input type="number" step="0.05" min="0" max="1" name="focus" value="${v.focus}"></label>
      <label class="f">Вартість години, ${esc(state.meta.currency)}<input type="number" min="0" name="hourly_rate" value="${v.hourly_rate}"></label>
      <label class="f">Множник понаднормових<input type="number" step="0.1" min="1" name="overtime_mult" value="${v.overtime_mult}"></label>
      <label class="f" title="Порожньо = з налаштувань">WIP-ліміт<input type="number" min="1" name="wip_limit" value="${v.wip_limit ?? ""}"></label>
      <label class="f">Активний<input type="checkbox" name="active" ${v.active ? "checked" : ""}></label>
      <label class="f">Логін для входу<input name="login" value="${esc(v.login ?? "")}" autocomplete="off"></label>
      <label class="f">Новий пароль<input type="password" name="password" autocomplete="new-password" placeholder="${e ? "не змінювати" : ""}"></label>
    </form>
    <div class="row" style="margin-top:12px">${e ? `<button class="btn danger" id="del">Видалити</button>` : ""}<span class="spacer"></span>
      <button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Зберегти</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      const d = formData(m.querySelector("#ef"));
      if (!d.login) d.login = null;
      if (!d.password) d.password = null;
      try {
        await api(e ? `/api/engineers/${e.id}` : "/api/engineers", { method: e ? "PUT" : "POST", body: d });
        close(); toast("Збережено");
      } catch (err) { toast(err.message, true); }
    };
    m.querySelector("#del")?.addEventListener("click", async () => {
      if (!confirm(`Видалити ${e.name}? Його задачі залишаться без виконавця.`)) return;
      try { await api(`/api/engineers/${e.id}`, { method: "DELETE" }); close(); location.hash = "#/engineers"; } catch (err) { toast(err.message, true); }
    });
  });
}

function addAbsence(id) {
  modal(`<h2>Відсутність</h2><form id="af" class="form-grid">
      <label class="f">З<input type="date" name="date_from" required></label>
      <label class="f">По<input type="date" name="date_to" required></label>
      <label class="f">Тип<select name="kind">${["відпустка", "лікарняний", "відрядження", "навчання", "інше"].map((k) => opt(k, k)).join("")}</select></label>
      <label class="f" title="Порожньо = увесь день">Годин на день (частково)<input type="number" step="0.5" min="0" name="hours_per_day"></label>
      <label class="f" style="grid-column:1/-1">Примітка<input name="note"></label></form>
    <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Додати</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      try { await api(`/api/engineers/${id}/absences`, { method: "POST", body: formData(m.querySelector("#af")) }); close(); }
      catch (e) { toast(e.message, true); }
    };
  });
}

function addMeeting(id) {
  modal(`<h2>Регулярна нарада</h2><form id="mf" class="form-grid">
      <label class="f">Назва<input name="title" value="Нарада"></label>
      <label class="f">Тривалість, год<input type="number" step="0.25" min="0.25" name="hours" value="1"></label>
      <label class="f">Діє з<input type="date" name="valid_from"></label>
      <label class="f">Діє по<input type="date" name="valid_to"></label></form>
      <div class="row" style="margin-top:8px">${WD.map((d, i) => `<label class="row small"><input type="checkbox" data-wd="${i}" ${i === 0 ? "checked" : ""}>${d}</label>`).join("")}</div>
    <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Додати</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      const d = formData(m.querySelector("#mf"));
      d.weekdays = [...m.querySelectorAll("[data-wd]")].filter((c) => c.checked).map((c) => +c.dataset.wd);
      try { await api(`/api/engineers/${id}/meetings`, { method: "POST", body: d }); close(); }
      catch (e) { toast(e.message, true); }
    };
  });
}
