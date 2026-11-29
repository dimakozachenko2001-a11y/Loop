import { addDays, api, avatar, esc, fmtDate, toast } from "./ui.js";
import { LEVEL_COLOR, attentionItems } from "./attention.js";
import * as overview from "./views/overview.js";
import * as heatmap from "./views/heatmap.js";
import * as tasks from "./views/tasks.js";
import * as engineers from "./views/engineers.js";
import * as skills from "./views/skills.js";
import * as settings from "./views/settings.js";
import * as login from "./views/login.js";
import * as projects from "./views/projects.js";
import * as gantt from "./views/gantt.js";
import * as calendar from "./views/calendar.js";
import * as departments from "./views/departments.js";
import * as reports from "./views/reports.js";
import * as analytics from "./views/analytics.js";
import { initPalette, show as showPalette } from "./palette.js";
import { openTask } from "./drawer.js";

export const state = { me: null, meta: null, engineers: [], projects: [], skills: [], departments: [], load: null, tasks: [], wsOn: false };
export const isManager = () => state.me?.role === "manager";

export const ROUTES = {
  overview: { title: "Дашборд", sub: "Пульс команди і проєктів: що потребує втручання", icon: "📊", view: overview },
  projects: { title: "Проєкти", sub: "Здоров'я, прогрес, прогноз завершення", icon: "📁", view: projects },
  tasks: { title: "Задачі", sub: "Усі задачі, фільтри, канбан", icon: "✅", view: tasks },
  gantt: { title: "Gantt", sub: "Графік, залежності, критичний шлях", icon: "📐", view: gantt },
  calendar: { title: "Календар", sub: "Дедлайни, відсутності, віхи проєктів", icon: "📅", view: calendar },
  engineers: { title: "Команда", sub: "Інженери, ємність, відсутності", icon: "👥", view: engineers },
  departments: { title: "Відділи", sub: "Структура, завантаження, черга робіт", icon: "🏢", view: departments, manager: true },
  heatmap: { title: "Теплова карта", sub: "Завантаженість інженерів по днях", icon: "🔥", view: heatmap },
  skills: { title: "Матриця навичок", sub: "Хто що вміє і де вузькі місця", icon: "🧩", view: skills },
  reports: { title: "Звіти", sub: "Підсумки періоду для керівництва", icon: "📈", view: reports, manager: true },
  analytics: { title: "Аналітика", sub: "Ключові показники та їх динаміка", icon: "🔍", view: analytics, manager: true },
  settings: { title: "Налаштування", sub: "Коефіцієнти, довідники, бекап", icon: "⚙️", view: settings, manager: true },
};
const LATER = [["🧪", "Симулятор", 2], ["💸", "Ризики та гроші", 3]];

export async function loadCommon() {
  const [meta, engs, projects, sk, load, tasks, departments] = await Promise.all([
    api("/api/meta"), api("/api/engineers"), api("/api/projects"), api("/api/skills"), api("/api/load"), api("/api/tasks"),
    api("/api/departments"),
  ]);
  Object.assign(state, { meta, engineers: engs, projects, skills: sk, load, tasks, departments });
}

export const engName = (id) => state.engineers.find((e) => e.id === id)?.name ?? (id ? `#${id}` : "—");
export const projName = (id) => state.projects.find((p) => p.id === id)?.name ?? "—";
export const projColor = (id) => state.projects.find((p) => p.id === id)?.color ?? "#8a9bb5";
export const deptName = (id) => state.departments.find((d) => d.id === id)?.name ?? "—";
export const statusLabel = (k) => state.meta?.statuses.find((s) => s.key === k)?.label ?? k;

function parseHash() {
  const [route, ...rest] = (location.hash.replace(/^#\/?/, "") || "overview").split("/");
  return { route, args: rest };
}

function shell(active) {
  const r = ROUTES[active];
  const nav = Object.entries(ROUTES).filter(([, x]) => !x.manager || isManager()).map(([k, x]) =>
    `<a href="#/${k}" class="nb ${k === active ? "active" : ""}"><span class="nb-icon">${x.icon}</span>${x.title}</a>`).join("");
  const later = LATER.map(([i, t, s]) =>
    `<a class="nb disabled" title="З'явиться на етапі ${s}"><span class="nb-icon">${i}</span>${t}<span class="tag">етап ${s}</span></a>`).join("");
  const today = state.load.today;
  const items = attentionItems(state.load, state.tasks, engName);
  const urgent = items.filter((i) => i.level !== "info").length;
  const theme = document.documentElement.dataset.theme === "dark";
  return `<div class="layout">
    <aside class="sb">
      <div class="sb-logo"><span class="sb-logo-icon">L</span><div>Loop<small>завантаженість інженерів</small></div></div>
      <nav class="sb-nav">${nav}<div class="sb-sep">Наступні етапи</div>${later}</nav>
      <div class="sb-footer"><strong>Етап 1 з 5</strong><span class="ws ${state.wsOn ? "on" : ""}" id="wsdot"></span><span id="wstext">${state.wsOn ? "оновлення наживо" : "з'єднання…"}</span></div>
    </aside>
    <div class="maincol">
      <header class="topbar">
        <div><h1>${esc(r.title)}</h1><p>${esc(r.sub)}</p></div>
        <span class="spacer"></span>
        <button class="tb-btn hide-m" id="palBtn" title="Швидкий пошук">🔍 Пошук <span class="kbd">Ctrl K</span></button>
        <span class="tb-btn hide-m" title="Поточний тиждень">📅 ${fmtDate(today)} — ${fmtDate(addDays(today, 6))}</span>
        <button class="icon-btn" id="themeBtn" title="Світла / темна тема">${theme ? "☀️" : "🌙"}</button>
        <button class="icon-btn" id="bellBtn" title="Що потребує уваги">🔔${urgent ? `<span class="nbadge">${urgent}</span>` : ""}</button>
        <div class="user-chip" id="userBtn">${avatar(state.me.name, state.me.engineer_id ?? 7, "sm")}
          <div class="hide-m"><strong>${esc(state.me.name)}</strong><span>${isManager() ? "керівник" : "інженер"} · ${esc(state.me.login)}</span></div> ▾</div>
        <div class="drop" id="bellDrop"><div class="drop-head">Потребує уваги <span class="muted small">${items.length}</span></div>
          ${items.slice(0, 30).map((i) => `<a class="drop-item click" href="${i.href}" style="color:inherit;text-decoration:none">
            <span class="dot" style="background:${LEVEL_COLOR[i.level]}"></span><span>${esc(i.text)}</span></a>`).join("")
            || `<div class="drop-item muted">Нічого термінового</div>`}</div>
        <div class="drop small-drop" id="userDrop">
          ${state.me.engineer_id ? `<a class="drop-item click" href="#/engineers/${state.me.engineer_id}" style="color:inherit">👤 Мій профіль</a>` : ""}
          ${isManager() ? `<a class="drop-item click" href="#/settings" style="color:inherit">🔑 Змінити пароль</a>` : ""}
          <div class="drop-item click" id="logout">🚪 Вийти</div></div>
      </header>
      <section class="content" id="main"></section>
    </div>
  </div>`;
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  const { route, args } = parseHash();
  const root = document.getElementById("app");
  if (route === "login") return login.render(root);
  if (!state.me) {
    try { state.me = await api("/api/auth/me"); } catch { location.hash = "#/login"; return; }
  }
  const r = ROUTES[route] && (!ROUTES[route].manager || isManager()) ? route : "overview";
  try { await loadCommon(); } catch (e) { toast(e.message, true); return; }
  if (seq !== renderSeq) return;
  const scroll = document.getElementById("main")?.scrollTop ?? 0;
  root.innerHTML = shell(r);
  bindShell();
  const main = document.getElementById("main");
  try {
    await ROUTES[r].view.render(main, args);
    if (window.__lastRoute === location.hash) main.scrollTop = scroll;
    window.__lastRoute = location.hash;
  } catch (e) {
    main.innerHTML = `<div class="panel danger-t">${esc(e.message)}</div>`;
  }
  connectWS();
}

function bindShell() {
  const toggle = (id) => {
    document.querySelectorAll(".drop.open").forEach((d) => d.id !== id && d.classList.remove("open"));
    document.getElementById(id).classList.toggle("open");
  };
  document.getElementById("palBtn").onclick = () => showPalette(visibleRoutes());
  document.getElementById("bellBtn").onclick = (e) => { e.stopPropagation(); toggle("bellDrop"); };
  document.getElementById("userBtn").onclick = (e) => { e.stopPropagation(); toggle("userDrop"); };
  document.getElementById("themeBtn").onclick = (e) => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    e.currentTarget.textContent = t === "dark" ? "☀️" : "🌙";
    try { localStorage.setItem("theme", t); } catch { /* приватний режим */ }
  };
  document.getElementById("logout").onclick = async () => {
    await api("/api/auth/logout", { method: "POST" });
    state.me = null;
    ws?.close();
    location.hash = "#/login";
  };
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".drop")) document.querySelectorAll(".drop.open").forEach((d) => d.classList.remove("open"));
});

// ---- WebSocket: перемальовуємо поточний екран, коли хтось щось змінив ----
let ws = null, wsTimer = null, retry = 1000, pending = null;
function setWs(on) {
  state.wsOn = on;
  document.getElementById("wsdot")?.classList.toggle("on", on);
  const t = document.getElementById("wstext");
  if (t) t.textContent = on ? "оновлення наживо" : "з'єднання…";
}
function connectWS() {
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    setWs(true); retry = 1000;
    clearInterval(wsTimer);
    wsTimer = setInterval(() => ws.readyState === 1 && ws.send("ping"), 30000);
  };
  ws.onclose = () => {
    setWs(false);
    clearInterval(wsTimer);
    if (state.me) setTimeout(connectWS, retry = Math.min(retry * 2, 15000));
  };
  ws.onmessage = () => {
    // Якщо відкрита модалка чи меню — не заважаємо, оновимо після закриття.
    clearTimeout(pending);
    pending = setTimeout(function tick() {
      if (document.querySelector(".modal-bg, .drop.open, .drawer, .pal-bg, .dragging")) { pending = setTimeout(tick, 1000); return; }
      render();
    }, 300);
  };
}

const visibleRoutes = () => Object.fromEntries(Object.entries(ROUTES).filter(([, r]) => !r.manager || isManager()));
window.openTask = openTask;
initPalette(visibleRoutes);
window.addEventListener("hashchange", render);
render();
