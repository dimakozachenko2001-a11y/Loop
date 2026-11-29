import { api, avatar, esc, toast } from "../ui.js";
import { isManager, state } from "../app.js";

export async function render(main) {
  const mgr = isManager();
  const tasks = state.tasks;
  // Скільки відкритих задач вимагає кожну навичку і скільки людей мають рівень ≥ 3.
  const demand = Object.fromEntries(state.skills.map((s) => [s.id, 0]));
  tasks.filter((t) => !["done", "cancelled"].includes(t.status))
    .forEach((t) => t.skills.forEach((s) => { demand[s.skill_id] = (demand[s.skill_id] || 0) + 1; }));
  const strong = (sid) => state.engineers.filter((e) => (e.skills[sid] ?? 0) >= 3).length;

  main.innerHTML = `<div class="page-head"><h2>Навички команди</h2><span class="spacer"></span>
      ${mgr ? `<input id="ns" placeholder="Нова навичка"><button class="btn" id="add">Додати</button>` : ""}</div>
    <p class="small muted">Рівні 0–5: 0 — не володіє (призначення лише з наставником), 3 — самостійно, 5 — експерт.
      ${mgr ? "Змінюйте рівень у списку — зберігається одразу." : ""}</p>
    <div class="card table-card"><table class="t skill-matrix"><thead><tr><th>Інженер</th>
      ${state.skills.map((s) => `<th>${esc(s.name)}${mgr ? ` <button class="btn small danger" data-dels="${s.id}" title="Видалити навичку">×</button>` : ""}</th>`).join("")}</tr></thead><tbody>
      ${state.engineers.map((e) => `<tr><td><a href="#/engineers/${e.id}" class="row" style="gap:8px;flex-wrap:nowrap;color:inherit">${avatar(e.name, e.id, "sm")}<b>${esc(e.name)}</b></a></td>${state.skills.map((s) => {
        const l = e.skills[s.id] ?? 0;
        return `<td class="lvl-${l}">${mgr ? `<select data-e="${e.id}" data-s="${s.id}">${[0, 1, 2, 3, 4, 5].map((n) => `<option ${n === l ? "selected" : ""}>${n}</option>`).join("")}</select>` : l}</td>`;
      }).join("")}</tr>`).join("")}
      <tr><td class="muted small">Людей з рівнем ≥ 3</td>${state.skills.map((s) => { const n = strong(s.id); return `<td class="${n <= 1 ? "danger-t" : ""}">${n}</td>`; }).join("")}</tr>
      <tr><td class="muted small">Відкритих задач</td>${state.skills.map((s) => `<td>${demand[s.id] || 0}</td>`).join("")}</tr>
    </tbody></table></div>
    <p class="small muted">Червоним — навички, що тримаються на одній людині або ні на кому (детальний bus factor — етап 4).</p>`;

  main.querySelectorAll("select[data-e]").forEach((sel) => sel.onchange = async () => {
    try {
      await api(`/api/engineers/${sel.dataset.e}/skills`, { method: "PUT", body: { levels: { [sel.dataset.s]: +sel.value } } });
      toast("Збережено");
    } catch (e) { toast(e.message, true); }
  });
  main.querySelector("#add")?.addEventListener("click", async () => {
    const name = main.querySelector("#ns").value.trim();
    if (!name) return;
    try { await api("/api/skills", { method: "POST", body: { name } }); } catch (e) { toast(e.message, true); }
  });
  main.querySelectorAll("[data-dels]").forEach((b) => b.onclick = async () => {
    if (!confirm("Видалити навичку з усіх інженерів і задач?")) return;
    try { await api(`/api/skills/${b.dataset.dels}`, { method: "DELETE" }); } catch (e) { toast(e.message, true); }
  });
}
