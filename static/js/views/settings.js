import { api, esc, fmtDate, formData, num, toast } from "../ui.js";
import { state } from "../app.js";

let tab = "coef";
const TABS = [["coef", "Коефіцієнти"], ["projects", "Проєкти"], ["holidays", "Свята"], ["io", "Імпорт / експорт"],
  ["backup", "Бекап"], ["log", "Історія змін"], ["password", "Мій пароль"]];

export async function render(main) {
  main.innerHTML = `<h1>Налаштування</h1>
    <div class="tabs">${TABS.map(([k, t]) => `<button data-tab="${k}" class="${k === tab ? "active" : ""}">${t}</button>`).join("")}</div>
    <div id="tb"></div>`;
  main.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(main); });
  const tb = main.querySelector("#tb");
  await ({ coef, projects, holidays, io, backup, log, password })[tab](tb);
}

// ---------- коефіцієнти: форма генерується з опису налаштувань ----------
function editor(s) {
  const v = s.value;
  switch (s.type) {
    case "number": return `<input type="number" step="any" data-k="${s.key}" value="${v}">`;
    case "string": return `<input data-k="${s.key}" value="${esc(v)}">`;
    case "choice": return `<select data-k="${s.key}">${s.choices.map((c) => `<option ${c === v ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`;
    case "number_list": return `<input data-k="${s.key}" data-t="nlist" value="${v.join(", ")}" style="width:260px">`;
    case "string_list": return `<input data-k="${s.key}" data-t="slist" value="${esc(v.join(", "))}" style="width:420px">`;
    case "number_map": return `<span class="pairs" data-k="${s.key}" data-t="map">${Object.entries(v).map(([k, x]) =>
      `<label class="small">${esc(k)}: <input type="number" step="any" data-mk="${esc(k)}" value="${x ?? ""}" placeholder="—"></label>`).join(" ")}</span>`;
    case "pairs": return `<span class="pairs" data-k="${s.key}" data-t="pairs">${v.map(([a, b], i) =>
      `<span class="chip"><input type="number" step="any" data-pi="${i}" data-pj="0" value="${a}"> → <input type="number" step="any" data-pi="${i}" data-pj="1" value="${b}"></span>`).join(" ")}</span>`;
    default: return `<code>${esc(JSON.stringify(v))}</code>`;
  }
}

function readEditor(root, s) {
  const el = root.querySelector(`[data-k="${s.key}"]`);
  const t = el.dataset.t;
  if (s.type === "number") return el.value === "" ? null : +el.value;
  if (t === "nlist") return el.value.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (t === "slist") return el.value.split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
  if (t === "map") return Object.fromEntries([...el.querySelectorAll("[data-mk]")].map((i) => [i.dataset.mk, i.value === "" ? null : +i.value]));
  if (t === "pairs") {
    const out = [];
    el.querySelectorAll("[data-pi]").forEach((i) => { (out[+i.dataset.pi] ||= [])[+i.dataset.pj] = +i.value; });
    return out;
  }
  return el.value;
}

async function coef(tb) {
  const list = await api("/api/settings");
  const groups = [...new Set(list.map((s) => s.group))];
  tb.innerHTML = `<p class="small muted">Стартові значення — припущення, які треба калібрувати на ваших даних.
      Зміни застосовуються одразу для всіх відкритих вікон і пишуться в історію.</p>
    ${groups.map((g) => `<div class="panel" style="margin-bottom:12px"><h2 style="margin-top:0">${esc(g)}</h2>
      ${list.filter((s) => s.group === g).map((s) => `<div class="setting" data-key="${s.key}">
        <div class="row"><b>${esc(s.label)}</b><span class="spacer"></span>
          <button class="btn small" data-save="${s.key}">Зберегти</button>
          <button class="btn small" data-reset="${s.key}" title="Повернути: ${esc(JSON.stringify(s.default))}">За замовчуванням</button></div>
        <div style="margin:6px 0">${editor(s)}</div>
        <div class="help">${esc(s.help)}</div></div>`).join("")}</div>`).join("")}`;
  tb.querySelectorAll("[data-save]").forEach((b) => b.onclick = async () => {
    const s = list.find((x) => x.key === b.dataset.save);
    try {
      await api(`/api/settings/${s.key}`, { method: "PUT", body: { value: readEditor(tb, s) } });
      toast("Збережено");
    } catch (e) { toast(e.message, true); }
  });
  tb.querySelectorAll("[data-reset]").forEach((b) => b.onclick = async () => {
    try { await api(`/api/settings/${b.dataset.reset}/reset`, { method: "POST" }); toast("Повернуто"); }
    catch (e) { toast(e.message, true); }
  });
}

// ---------- проєкти ----------
async function projects(tb) {
  tb.innerHTML = `<div class="panel"><table class="t"><tr><th>Назва</th><th>Колір</th><th>Активний</th><th></th></tr>
    ${state.projects.map((p) => `<tr data-p="${p.id}"><td><input data-f="name" value="${esc(p.name)}"></td>
      <td><input type="color" data-f="color" value="${esc(p.color)}"></td><td><input type="checkbox" data-f="active" ${p.active ? "checked" : ""}></td>
      <td><button class="btn small" data-savep="${p.id}">Зберегти</button> <button class="btn small danger" data-delp="${p.id}">×</button></td></tr>`).join("")}
    <tr><td><input id="pn" placeholder="Новий проєкт"></td><td><input type="color" id="pc" value="#4f7cff"></td><td></td>
      <td><button class="btn small primary" id="addp">Додати</button></td></tr></table></div>`;
  const row = (id) => tb.querySelector(`[data-p="${id}"]`);
  tb.querySelectorAll("[data-savep]").forEach((b) => b.onclick = async () => {
    const r = row(b.dataset.savep);
    try {
      await api(`/api/projects/${b.dataset.savep}`, { method: "PUT", body: {
        name: r.querySelector('[data-f="name"]').value, color: r.querySelector('[data-f="color"]').value,
        active: r.querySelector('[data-f="active"]').checked } });
      toast("Збережено");
    } catch (e) { toast(e.message, true); }
  });
  tb.querySelectorAll("[data-delp]").forEach((b) => b.onclick = async () => {
    if (!confirm("Видалити проєкт? Задачі залишаться без проєкту.")) return;
    try { await api(`/api/projects/${b.dataset.delp}`, { method: "DELETE" }); } catch (e) { toast(e.message, true); }
  });
  tb.querySelector("#addp").onclick = async () => {
    try { await api("/api/projects", { method: "POST", body: { name: tb.querySelector("#pn").value, color: tb.querySelector("#pc").value } }); }
    catch (e) { toast(e.message, true); }
  };
}

// ---------- свята ----------
async function holidays(tb) {
  const hs = await api("/api/holidays");
  tb.innerHTML = `<div class="panel"><p class="small muted">Святкові неробочі дні (C = 0 для всіх). Під час воєнного стану
      державні свята в Україні є робочими днями, тому список порожній за замовчуванням.</p>
    <ul class="plain">${hs.map((h) => `<li>${fmtDate(h.date)} — ${esc(h.name)} <button class="btn small danger" data-delh="${h.date}">×</button></li>`).join("") || '<li class="muted">Немає</li>'}</ul>
    <div class="row" style="margin-top:8px"><input type="date" id="hd"><input id="hn" placeholder="Назва"><button class="btn" id="addh">Додати</button></div></div>`;
  tb.querySelector("#addh").onclick = async () => {
    try { await api("/api/holidays", { method: "POST", body: { date: tb.querySelector("#hd").value, name: tb.querySelector("#hn").value } }); }
    catch (e) { toast(e.message, true); }
  };
  tb.querySelectorAll("[data-delh]").forEach((b) => b.onclick = async () => {
    try { await api(`/api/holidays/${b.dataset.delh}`, { method: "DELETE" }); } catch (e) { toast(e.message, true); }
  });
}

// ---------- імпорт / експорт ----------
async function io(tb) {
  const ent = [["tasks", "Задачі"], ["engineers", "Інженери"]];
  tb.innerHTML = `<div class="grid-cards">${ent.map(([k, t]) => `<div class="panel"><h2 style="margin-top:0">${t}</h2>
      <div class="row"><a class="btn" href="/api/export/${k}?fmt=xlsx">Експорт XLSX</a><a class="btn" href="/api/export/${k}?fmt=csv">Експорт CSV</a></div>
      <div class="row" style="margin-top:10px"><input type="file" accept=".csv,.xlsx" id="f-${k}"><button class="btn primary" data-imp="${k}">Імпорт</button></div>
      <p class="small muted">Формат — як у файлі експорту. Рядки з ID оновлюють наявні записи, без ID — створюють нові.
        Якщо хоч один рядок з помилкою — нічого не змінюється.</p></div>`).join("")}</div>`;
  tb.querySelectorAll("[data-imp]").forEach((b) => b.onclick = async () => {
    const f = tb.querySelector(`#f-${b.dataset.imp}`).files[0];
    if (!f) return toast("Оберіть файл", true);
    const fd = new FormData();
    fd.append("file", f);
    try {
      const r = await api(`/api/import/${b.dataset.imp}`, { method: "POST", body: fd });
      toast(`Імпортовано: створено ${r.created}, оновлено ${r.updated}`);
    } catch (e) { toast(e.message, true); }
  });
}

// ---------- бекап ----------
async function backup(tb) {
  const list = await api("/api/backups");
  tb.innerHTML = `<div class="panel"><div class="row"><b>Резервні копії бази</b><span class="spacer"></span>
      <button class="btn primary" id="bk">Зробити бекап зараз</button></div>
    <p class="small muted">Автоматично раз на день (година — у «Коефіцієнти → Бекап»). Файли: папка <code>data\\backups</code>.
      Щоб відновити: зупиніть сервер і скопіюйте потрібний файл замість <code>data\\app.db</code>.</p>
    <table class="t"><tr><th>Файл</th><th>Створено</th><th class="num">Розмір, КБ</th></tr>
      ${list.map((b) => `<tr><td>${esc(b.file)}</td><td>${esc(b.created.replace("T", " "))}</td><td class="num">${num(b.size_kb)}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">Ще немає</td></tr>'}</table></div>`;
  tb.querySelector("#bk").onclick = async () => {
    try { const r = await api("/api/backups", { method: "POST" }); toast(`Бекап: ${r.file}`); backup(tb); } catch (e) { toast(e.message, true); }
  };
}

// ---------- історія ----------
async function log(tb) {
  const rows = await api("/api/changelog?limit=300");
  tb.innerHTML = `<div class="panel" style="padding:0;overflow-x:auto"><table class="t"><tr><th>Коли</th><th>Хто</th><th>Що</th><th>Поле</th><th>Було</th><th>Стало</th></tr>
    ${rows.map((r) => `<tr><td class="small">${esc((r.ts || "").replace("T", " "))}</td><td>${esc(r.user)}</td>
      <td>${esc(r.entity)}${r.entity_id ? " #" + r.entity_id : ""}</td><td>${esc(r.field)}</td>
      <td class="small muted">${esc(r.old).slice(0, 120)}</td><td class="small">${esc(r.new).slice(0, 120)}</td></tr>`).join("")}</table></div>`;
}

// ---------- пароль керівника ----------
async function password(tb) {
  tb.innerHTML = `<div class="panel"><form class="row" id="pw">
    <input type="password" name="old_password" placeholder="Старий пароль" autocomplete="current-password">
    <input type="password" name="new_password" placeholder="Новий пароль (≥4)" autocomplete="new-password">
    <button class="btn primary">Змінити пароль</button></form></div>`;
  tb.querySelector("#pw").onsubmit = async (ev) => {
    ev.preventDefault();
    try { await api("/api/auth/password", { method: "POST", body: formData(ev.target) }); toast("Пароль змінено"); ev.target.reset(); }
    catch (e) { toast(e.message, true); }
  };
}
