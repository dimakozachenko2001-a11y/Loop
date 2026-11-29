import { api, esc } from "../ui.js";
import { state } from "../app.js";

export function render(root) {
  root.innerHTML = `<div class="login-bg"><div class="login">
    <div class="sb-logo"><span class="sb-logo-icon" style="color:#fff">L</span><div>Loop<small class="muted">завантаженість інженерів</small></div></div>
    <form id="lf">
      <label class="f">Логін<input name="login" autocomplete="username" required autofocus></label>
      <label class="f">Пароль<input name="password" type="password" autocomplete="current-password" required></label>
      <div id="err" class="danger-t small"></div>
      <button class="btn primary">Увійти</button>
    </form></div></div>`;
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
