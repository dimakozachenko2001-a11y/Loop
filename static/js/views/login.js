import { api, esc } from "../ui.js";
import { state } from "../app.js";

export function render(root) {
  root.innerHTML = `<div class="login panel">
    <h1>Вхід</h1>
    <form id="lf" class="row" style="flex-direction:column;align-items:stretch">
      <label class="f">Логін<input name="login" autocomplete="username" required autofocus></label>
      <label class="f">Пароль<input name="password" type="password" autocomplete="current-password" required></label>
      <div id="err" class="danger-t small"></div>
      <button class="btn primary">Увійти</button>
    </form></div>`;
  root.querySelector("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      state.me = await api("/api/auth/login", { method: "POST", body: { login: f.get("login"), password: f.get("password") } });
      location.hash = "#/overview";
    } catch (err) {
      root.querySelector("#err").innerHTML = esc(err.message);
    }
  };
}
