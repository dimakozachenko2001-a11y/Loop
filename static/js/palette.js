// Ctrl+K: миттєвий пошук задач, людей, проєктів, відділів і сторінок.
import { avatar, esc, fmtDate } from "./ui.js";
import { engName, state, statusLabel } from "./app.js";
import { openTask } from "./drawer.js";

let open = false;

export function initPalette(getRoutes) {
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.code === "KeyK" || e.key.toLowerCase() === "k")) {
      e.preventDefault();
      if (!open && state.me) show(getRoutes());
    }
  });
}

export function show(routes) {
  if (open) return;
  open = true;
  const bg = document.createElement("div");
  bg.className = "pal-bg";
  bg.innerHTML = `<div class="pal"><input placeholder="Задача, #ID, людина, проєкт, відділ або сторінка…" autofocus>
    <div class="pal-list"></div><div class="small muted" style="padding:8px 14px;border-top:1px solid var(--border)">
    <span class="kbd">↑</span> <span class="kbd">↓</span> вибір · <span class="kbd">Enter</span> відкрити · <span class="kbd">Esc</span> закрити</div></div>`;
  document.body.appendChild(bg);
  const input = bg.querySelector("input"), list = bg.querySelector(".pal-list");
  let items = [], sel = 0;
  const close = () => { bg.remove(); open = false; };
  bg.addEventListener("mousedown", (e) => { if (e.target === bg) close(); });

  const all = () => {
    const out = [];
    Object.entries(routes).forEach(([k, r]) => out.push({ kind: "Сторінка", icon: r.icon, label: r.title, sub: r.sub, go: () => { location.hash = `#/${k}`; } }));
    state.tasks.forEach((t) => out.push({ kind: "Задача", icon: "✅", label: `#${t.id} ${t.title}`,
      sub: `${statusLabel(t.status)} · ${engName(t.assignee_id)} · дедлайн ${fmtDate(t.deadline)}`, go: () => openTask(t.id), hay: `#${t.id} ${t.id} ${t.title}` }));
    state.engineers.forEach((e) => out.push({ kind: "Людина", html: avatar(e.name, e.id, "sm"), label: e.name, sub: e.role_title, go: () => { location.hash = `#/engineers/${e.id}`; } }));
    state.projects.forEach((p) => out.push({ kind: "Проєкт", icon: "📁", label: p.name, sub: p.description || "", go: () => { location.hash = `#/projects/${p.id}`; } }));
    (state.departments || []).forEach((d) => out.push({ kind: "Відділ", icon: d.icon, label: d.name, sub: d.description || "", go: () => { location.hash = "#/departments"; } }));
    return out;
  };
  const source = all();
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    items = (q ? source.filter((x) => (x.hay || x.label + " " + (x.sub || "")).toLowerCase().includes(q)) : source.filter((x) => x.kind === "Сторінка")).slice(0, 40);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.innerHTML = items.map((x, i) => `<div class="pal-item ${i === sel ? "sel" : ""}" data-i="${i}">
      ${x.html || `<span style="width:28px;text-align:center">${x.icon}</span>`}<div><b>${esc(x.label)}</b><div class="small muted">${esc(x.sub || "")}</div></div>
      <span class="k">${x.kind}</span></div>`).join("") || `<div class="muted" style="padding:14px">Нічого не знайдено</div>`;
    list.querySelectorAll("[data-i]").forEach((el) => el.onclick = () => { close(); items[+el.dataset.i].go(); });
    list.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
  };
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter" && items[sel]) { close(); items[sel].go(); }
  };
  draw();
  input.focus();
}
