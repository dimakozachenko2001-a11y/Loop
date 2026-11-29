import { api, avatar, esc, explainHTML, formData, modal, num, opt, pct, toast, track } from "../ui.js";
import { engName, state } from "../app.js";

const zoneOf = (u, z) => u === null || u === undefined ? "unavailable" : u < z[0] ? "reserve" : u <= z[1] ? "normal" : u <= z[2] ? "edge" : u <= z[3] ? "over" : "critical";

export async function render(main) {
  const a = await api("/api/analytics?days=30");
  const z = state.load.zones, cur = state.meta.currency;
  const rows = a.departments;
  main.innerHTML = `<div class="page-head"><h2>Відділи</h2><span class="muted small">завантаження — на поточний тиждень; «вчасно» — по всіх завершених задачах відділу</span>
      <span class="spacer"></span><button class="btn primary" id="newd">+ Новий відділ</button></div>
    <div class="grid-cards" style="grid-template-columns:repeat(auto-fill,minmax(330px,1fr))">${rows.map((d) => {
      const zone = zoneOf(d.u_week, z);
      return `<div class="card">
        <div class="row" style="align-items:flex-start"><span class="dept-icon">${esc(d.icon)}</span><span class="spacer"></span>
          ${d.id ? `<button class="btn small" data-edit="${d.id}">Змінити</button>` : ""}</div>
        <div style="font-size:15px;font-weight:800;margin-top:8px">${esc(d.name)}</div>
        <div class="small muted">Керівник: ${d.head_id ? `<a href="#/engineers/${d.head_id}">${esc(engName(d.head_id))}</a>` : "—"}</div>
        <div class="stats3">
          <div class="stat-box"><b class="c-blue">${d.people}</b><span>Людей</span></div>
          <div class="stat-box"><b>${d.open_tasks}</b><span>Відкритих задач</span></div>
          <div class="stat-box" title="Частка завершених вчасно, вибірка ${d.on_time_n}"><b style="color:${d.on_time === null ? "var(--text2)" : d.on_time >= 0.85 ? "var(--accent2)" : d.on_time >= 0.7 ? "var(--warn)" : "var(--danger)"}">${d.on_time === null ? "—" : pct(d.on_time)}</b><span>Вчасно (n=${d.on_time_n})</span></div>
        </div>
        <div class="row small" style="justify-content:space-between;margin-bottom:5px"><span class="muted">Завантаження тижня</span><b class="t-${zone}">${d.u_week === null ? "—" : pct(d.u_week)}</b></div>
        ${track(d.u_week, zone)}
        <div class="proj-meta">
          <span>⏳ черга <b>${num(d.remaining_hours, 0)} год</b> ≈ <b data-ex="${d.id ?? "none"}" style="cursor:pointer;text-decoration:underline dotted">${d.weeks_to_clear === null ? "—" : num(d.weeks_to_clear) + " тиж."}</b></span>
          <span>🏁 ${num(d.done_per_week)} задач/тиж</span>
          ${d.overdue ? `<span class="danger-t">⚠️ ${d.overdue} простроч.</span>` : ""}
          ${d.id ? `<span>💰 Бюджет: <b>${num(d.budget / 1e6, 2)}M ${esc(cur)}</b></span>` : ""}</div>
        <div class="avatars" style="margin-top:12px">${d.people_ids.map((i) => `<a href="#/engineers/${i}" title="${esc(engName(i))}">${avatar(engName(i), i, "sm")}</a>`).join("")}</div>
      </div>`;
    }).join("")}</div>`;
  main.querySelector("#newd").onclick = () => editDept(null);
  main.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => editDept(state.departments.find((d) => d.id === +b.dataset.edit)));
  main.querySelectorAll("[data-ex]").forEach((b) => b.onclick = () => {
    const d = rows.find((x) => String(x.id ?? "none") === b.dataset.ex);
    modal(`<h2>${esc(d.name)}: розчистка черги</h2>${explainHTML({
      formula: `${num(d.remaining_hours, 1)} год / ${num(d.week_capacity, 1)} год на тиждень = ${d.weeks_to_clear === null ? "—" : num(d.weeks_to_clear)} тиж.`,
      inputs: { "залишок відкритих задач, год": d.remaining_hours, "ємність відділу на тиждень, год": d.week_capacity },
      note: "Скільки тижнів знадобиться відділу, щоб закрити всі поточні задачі, якщо нових не додавати." })}
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`);
  });
}

function editDept(d) {
  const v = d || { icon: "🏢", color: "#3b6cf8", budget: 0 };
  modal(`<h2>${d ? esc(d.name) : "Новий відділ"}</h2><form id="df" class="form-grid">
      <label class="f">Назва<input name="name" value="${esc(v.name)}" required></label>
      <label class="f">Іконка (емодзі)<input name="icon" value="${esc(v.icon)}" maxlength="4"></label>
      <label class="f">Керівник<select name="head_id" data-type="int"><option value="">—</option>${state.engineers.map((e) => opt(e.id, e.name, v.head_id)).join("")}</select></label>
      <label class="f">Бюджет, ${esc(state.meta.currency)}<input type="number" min="0" name="budget" value="${v.budget ?? 0}"></label>
      <label class="f">Колір<input type="color" name="color" value="${esc(v.color)}"></label>
      <label class="f" style="grid-column:1/-1">Опис<input name="description" value="${esc(v.description ?? "")}"></label></form>
    <p class="small muted">Людей у відділ додають у картці інженера (поле «Відділ»).</p>
    <div class="row" style="margin-top:12px">${d ? `<button class="btn danger" id="del">Видалити</button>` : ""}<span class="spacer"></span>
      <button class="btn" data-close>Скасувати</button><button class="btn primary" id="save">Зберегти</button></div>`,
  (m, close) => {
    m.querySelector("#save").onclick = async () => {
      try { await api(d ? `/api/departments/${d.id}` : "/api/departments", { method: d ? "PUT" : "POST", body: formData(m.querySelector("#df")) }); close(); toast("Збережено"); }
      catch (e) { toast(e.message, true); }
    };
    m.querySelector("#del")?.addEventListener("click", async () => {
      if (!confirm(`Видалити відділ «${d.name}»? Люди залишаться без відділу.`)) return;
      try { await api(`/api/departments/${d.id}`, { method: "DELETE" }); close(); } catch (e) { toast(e.message, true); }
    });
  });
}
