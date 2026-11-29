// Прості SVG-графіки без бібліотек (працюють офлайн).
import { esc } from "./ui.js";

// Лінійний графік: series = [{name, color, values:[…]}], labels = [...]
export function lineChart(labels, series, { height = 200, pct = false } = {}) {
  const W = 640, H = height, L = 34, R = 10, T = 12, B = 26;
  const all = series.flatMap((s) => s.values).filter((v) => v !== null && v !== undefined);
  const max = Math.max(1, ...all) * 1.1;
  const x = (i) => L + (labels.length <= 1 ? 0 : (i * (W - L - R)) / (labels.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>
    <text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${pct ? Math.round(v * 100) + "%" : Math.round(v)}</text>`).join("");
  const step = Math.ceil(labels.length / 8);
  const xl = labels.map((l, i) => i % step === 0 || i === labels.length - 1
    ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>` : "").join("");
  const lines = series.map((s) => {
    const pts = s.values.map((v, i) => (v === null || v === undefined ? null : [x(i), y(v), v, labels[i]])).filter(Boolean);
    return `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" points="${pts.map((p) => p[0] + "," + p[1]).join(" ")}"/>
      ${pts.map(([px, py, v, l]) => `<circle cx="${px}" cy="${py}" r="3.2" fill="${s.color}"><title>${esc(s.name)} (${esc(l)}): ${pct ? Math.round(v * 100) + "%" : v}</title></circle>`).join("")}`;
  }).join("");
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="none" style="height:${H}px">
    <g class="grid">${grid}</g>${xl}${lines}</svg>
    <div class="legend-row">${series.map((s) => `<span style="--c:${s.color}">${esc(s.name)}</span>`).join("")}</div></div>`;
}

// Стовпчики: items = [{label, value, color}]
export function barChart(items, { height = 180, fmt = (v) => v } = {}) {
  const W = 640, H = height, B = 26, T = 14;
  const max = Math.max(1, ...items.map((i) => i.value));
  const bw = (W - 20) / Math.max(1, items.length);
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="none" style="height:${H}px">
    ${items.map((it, i) => {
      const h = ((H - B - T) * it.value) / max;
      const x = 10 + i * bw + bw * 0.18, w = bw * 0.64, y = H - B - h;
      return `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(h, 0)}" rx="4" fill="${it.color || "var(--accent)"}"><title>${esc(it.label)}: ${fmt(it.value)}</title></rect>
        <text x="${x + w / 2}" y="${y - 4}" text-anchor="middle" style="font-weight:700;fill:var(--text)">${fmt(it.value)}</text>
        <text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(it.label)}</text>`;
    }).join("")}</svg></div>`;
}

// Кільцева діаграма: parts = [{label, value, color}]
export function donut(parts, center, sub = "усього", size = 132) {
  const r = 52, C = 2 * Math.PI * r, total = parts.reduce((s, p) => s + p.value, 0) || 1;
  let acc = 0;
  const segs = parts.filter((p) => p.value > 0).map((p) => {
    const len = (p.value / total) * C;
    const s = `<circle cx="66" cy="66" r="${r}" fill="none" stroke="${p.color}" stroke-width="18"
      stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}"><title>${esc(p.label)}: ${p.value}</title></circle>`;
    acc += len;
    return s;
  }).join("");
  return `<div class="donut" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 132 132">
    <circle cx="66" cy="66" r="${r}" fill="none" stroke="var(--card-2)" stroke-width="18"/>${segs}</svg>
    <div class="center"><div><b>${esc(center)}</b><span>${esc(sub)}</span></div></div></div>`;
}

export const delta = (cur, prev, { pct = false, invert = false, unit = "" } = {}) => {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return `<span class="muted">немає з чим порівняти</span>`;
  const d = cur - prev;
  if (Math.abs(d) < 1e-9) return `<span class="muted">як у попередньому періоді</span>`;
  const good = invert ? d < 0 : d > 0;
  const v = pct ? `${d > 0 ? "+" : ""}${Math.round(d * 100)} в.п.` : `${d > 0 ? "+" : ""}${Math.round(d * 10) / 10}${unit}`;
  return `<span class="${good ? "delta-up" : "delta-down"}">${v} vs попередній</span>`;
};
