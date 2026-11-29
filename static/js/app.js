import { api, esc, toast } from "./ui.js";
import * as overview from "./views/overview.js";
import * as heatmap from "./views/heatmap.js";
import * as tasks from "./views/tasks.js";
import * as engineers from "./views/engineers.js";
import * as skills from "./views/skills.js";
import * as settings from "./views/settings.js";
import * as login from "./views/login.js";

export const state = { me: null, meta: null, engineers: [], projects: [], skills: [], wsOn: false };
export const isManager = () => state.me?.role === "manager";

const ROUTES = {
  overview: { title: "Огляд", view: overview },
  heatmap: { title: "Теплова карта", view: heatmap },
  tasks: { title: "Задачі", view: tasks },
  engineers: { title: "Інженери", view: engineers },
  skills: { title: "Матриця навичок", view: skills },
  settings: { title: "Налаштування", view: settings, manager: true },
};
const LATER = [
  ["Симулятор «а що, якщо»", 2], ["Ризики та гроші", 3], ["Gantt", 4], ["Аналітика план/факт", 5],
];

export async function loadCommon() {
  const [meta, engs, projects, sk] = await Promise.all([
    api("/api/meta"), api("/api/engineers"), api("/api/projects"), api("/api/skills"),
  ]);
  Object.assign(state, { meta, engineers: engs, projects, skills: sk });
}

export const engName = (id) => state.engineers.find((e) => e.id === id)?.name ?? (id ? `#${id}` : "—");
export const projName = (id) => state.projects.find((p) => p.id === id)?.name ?? "—";
export const statusLabel = (k) => state.meta?.statuses.find((s) => s.key === k)?.label ?? k;

function parseHash() {
  const [route, ...rest] = (location.hash.replace(/^#\/?/, "") || "overview").split("/");
  return { route, args: rest };
}

function shell(active) {
  const nav = Object.entries(ROUTES)
    .filter(([, r]) => !r.manager || isManager())
    .map(([k, r]) => `<a href="#/${k}" class="${k === active ? "active" : ""}">${r.title}</a>`).join("");
  const later = LATER.map(([t, s]) => `<a class="disabled" title="З'явиться на етапі ${s}">${t} <small>етап ${s}</small></a>`).join("");
  return `<div class="layout">
    <nav class="side">
      <div class="brand">Завантаженість<br><span class="muted small">інженерів</span></div>
      ${nav}${later}
      <div class="bottom">
        <div><span class="ws ${state.wsOn ? "on" : ""}" id="wsdot"></span>${esc(state.me.name)}
          <span class="muted">(${isManager() ? "керівник" : "інженер"})</span></div>
        <div class="row" style="margin-top:8px">
          <button class="btn small" id="theme">Тема</button>
          <button class="btn small" id="logout">Вийти</button>
        </div>
      </div>
    </nav>
    <main id="main"></main>
  </div>`;
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  const { route, args } = parseHash();
  const root = document.getElementById("app");
  if (route === "login") {
    root.innerHTML = "";
    return login.render(root);
  }
  if (!state.me) {
    try { state.me = await api("/api/auth/me"); } catch { location.hash = "#/login"; return; }
  }
  const r = ROUTES[route] && (!ROUTES[route].manager || isManager()) ? route : "overview";
  try {
    await loadCommon();
  } catch (e) { toast(e.message, true); return; }
  if (seq !== renderSeq) return;
  root.innerHTML = shell(r);
  document.getElementById("theme").onclick = toggleTheme;
  document.getElementById("logout").onclick = async () => {
    await api("/api/auth/logout", { method: "POST" });
    state.me = null;
    ws?.close();
    location.hash = "#/login";
  };
  const main = document.getElementById("main");
  try {
    await ROUTES[r].view.render(main, args);
  } catch (e) {
    main.innerHTML = `<div class="panel danger-t">${esc(e.message)}</div>`;
  }
  connectWS();
}

function toggleTheme() {
  const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch { /* приватний режим */ }
}

// ---- WebSocket: перемальовуємо поточний екран, коли хтось щось змінив ----
let ws = null, wsTimer = null, retry = 1000, pending = null;
function connectWS() {
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    state.wsOn = true; retry = 1000;
    document.getElementById("wsdot")?.classList.add("on");
    clearInterval(wsTimer);
    wsTimer = setInterval(() => ws.readyState === 1 && ws.send("ping"), 30000);
  };
  ws.onclose = () => {
    state.wsOn = false;
    document.getElementById("wsdot")?.classList.remove("on");
    clearInterval(wsTimer);
    if (state.me) setTimeout(connectWS, retry = Math.min(retry * 2, 15000));
  };
  ws.onmessage = () => {
    // Якщо відкрита модалка (редагування) — не заважаємо, оновимо після закриття.
    clearTimeout(pending);
    pending = setTimeout(function tick() {
      if (document.querySelector(".modal-bg")) { pending = setTimeout(tick, 1000); return; }
      render();
    }, 300);
  };
}

window.addEventListener("hashchange", render);
render();
