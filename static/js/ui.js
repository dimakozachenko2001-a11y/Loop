// Дрібні помічники інтерфейсу: екранування, API, модалки, тости, пояснення формул.

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: {}, credentials: "same-origin" };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const r = await fetch(path, init);
  if (r.status === 401 && !path.startsWith("/api/auth/")) {
    location.hash = "#/login";
    throw new Error("Потрібен вхід");
  }
  const ct = r.headers.get("content-type") || "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) {
    let msg = data?.detail ?? data;
    if (Array.isArray(msg)) msg = msg.map((e) => `${(e.loc || []).slice(1).join(".")}: ${e.msg}`).join("; ");
    else if (msg && typeof msg === "object") msg = (msg.message || "") + (msg.errors ? ": " + msg.errors.join("; ") : "");
    throw new Error(msg || `Помилка ${r.status}`);
  }
  return data;
}

export function toast(msg, err = false) {
  const box = document.getElementById("toast");
  const d = document.createElement("div");
  if (err) d.className = "err";
  d.textContent = msg;
  box.appendChild(d);
  setTimeout(() => d.remove(), err ? 7000 : 3000);
}

export function modal(html, onMount) {
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog">${html}</div>`;
  const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  bg.addEventListener("mousedown", (e) => { if (e.target === bg) close(); });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(bg);
  bg.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
  onMount?.(bg.querySelector(".modal"), close);
  return close;
}

export const pct = (u) => (u === null || u === undefined ? "—" : `${Math.round(u * 100)}%`);
export const num = (x, d = 1) => (x === null || x === undefined ? "—" : (+x).toFixed(d).replace(/\.0+$/, ""));
export const fmtDate = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y.slice(2)}`;
};
// Дата ISO + n днів (у UTC, щоб часовий пояс не зсував день).
export const addDays = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
export const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
export const weekday = (iso) => { const [y, m, d] = iso.split("-").map(Number); return WD[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7]; };

// Пояснення розрахунку: формула + вхідні дані (+ частини, примітка).
export function explainHTML(ex, title = "") {
  if (!ex) return "";
  const rows = Object.entries(ex.inputs || {}).map(([k, v]) =>
    `<tr><td class="muted">${esc(k)}</td><td>${esc(typeof v === "number" ? num(v, 2) : v)}</td></tr>`).join("");
  const parts = ex.parts ? `<div class="small muted">Складові:</div><table>${Object.entries(ex.parts)
    .map(([k, v]) => `<tr><td class="muted">${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table>` : "";
  return `<div class="explain">${title ? `<b>${esc(title)}</b>` : ""}
    <div class="formula">${esc(ex.formula)}</div><table>${rows}</table>${parts}
    ${ex.note ? `<div class="small muted">${esc(ex.note)}</div>` : ""}</div>`;
}

export function showExplain(title, blocks) {
  modal(`<h2>${esc(title)}</h2>${blocks.map(([t, ex]) => explainHTML(ex, t)).join("<hr>")}
    <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Закрити</button></div>`);
}

export function formData(form) {
  const out = {};
  for (const el of form.querySelectorAll("[name]")) {
    const n = el.name;
    let v;
    if (el.type === "checkbox") v = el.checked;
    else if (el.type === "number") v = el.value === "" ? null : +el.value;
    else if (el.tagName === "SELECT" && el.dataset.type === "int") v = el.value === "" ? null : +el.value;
    else if (el.type === "date") v = el.value || null;
    else v = el.value;
    out[n] = v;
  }
  return out;
}

export const opt = (value, label, selected) =>
  `<option value="${esc(value)}" ${String(selected) === String(value) ? "selected" : ""}>${esc(label)}</option>`;

// ---------- візуальні елементи в стилі дашборду ----------
const AV_COLORS = ["#ff4d4f", "#fa8c16", "#faad14", "#52c41a", "#00c9a7", "#3b6cf8", "#8b5cf6", "#eb2f96"];
export const initials = (name) => String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const avatar = (name, id = 0, cls = "") =>
  `<span class="avatar ${cls}" style="background:${AV_COLORS[Math.abs(+id || 0) % AV_COLORS.length]}">${esc(initials(name))}</span>`;

// Смуга завантаження: ширина = U (обрізано до 100%), колір = зона.
export const track = (u, zone) =>
  `<div class="track"><i class="f-${zone}" style="width:${u === null || u === undefined ? 0 : Math.min(100, Math.round(u * 100))}%"></i></div>`;

export const PRIO = { 1: "Критичний", 2: "Високий", 3: "Середній", 4: "Низький" };
export const prioPill = (p) => `<span class="prio prio-${p}">${PRIO[p] ?? p}</span>`;
export const statusPill = (key, label) => `<span class="pill st-${esc(key)}">${esc(label)}</span>`;
export const daysBetween = (a, b) => {
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};
export const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
};
