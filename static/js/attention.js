// Що потребує уваги: спільне для «Огляду» і дзвіночка у верхній панелі.
import { addDays, fmtDate } from "./ui.js";

const OPEN = (t) => !["done", "cancelled"].includes(t.status);

export function attentionItems(load, tasks, engName) {
  const today = load.today;
  const out = []; // {level: danger|warn|info, text, href}
  tasks.filter((t) => OPEN(t) && t.deadline && t.deadline < today).forEach((t) =>
    out.push({ level: "danger", text: `Прострочено: «${t.title}» — дедлайн ${fmtDate(t.deadline)}, ${engName(t.assignee_id)}`, href: "#/tasks" }));
  load.engineers.forEach((e) => {
    const crit = e.days.filter((d) => d.zone === "critical").length;
    if (crit) out.push({ level: "danger", text: `${e.name}: ${crit} дн. критичної завантаженості (>${Math.round(load.zones[3] * 100)}%)`, href: "#/heatmap" });
  });
  tasks.filter((t) => OPEN(t) && t.deadline && t.deadline >= today && t.deadline <= addDays(today, 3)).forEach((t) =>
    out.push({ level: "warn", text: `Дедлайн ≤ 3 дні: «${t.title}» — ${fmtDate(t.deadline)}, ${engName(t.assignee_id)}`, href: "#/tasks" }));
  tasks.filter((t) => OPEN(t) && (t.status === "blocked" || t.blockers.some((b) => b.active))).forEach((t) =>
    out.push({ level: "warn", text: `Заблоковано: «${t.title}»`, href: "#/tasks" }));
  load.engineers.forEach((e) => e.warnings.filter((w) => !w.includes("дедлайн минув")).forEach((w) =>
    out.push({ level: "warn", text: `${e.name}: ${w}`, href: `#/engineers/${e.id}` })));
  load.unassigned.forEach((t) =>
    out.push({ level: "info", text: `Без виконавця: «${t.title}»${t.deadline ? `, дедлайн ${fmtDate(t.deadline)}` : ""}`, href: "#/tasks" }));
  return out;
}

export const LEVEL_COLOR = { danger: "var(--danger)", warn: "var(--warn)", info: "var(--accent)" };
