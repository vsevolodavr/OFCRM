/*
 * UI design switch: the current design (body.ui-design-v2) or the new "clean"
 * design (html.ui-clean + ui-clean--light|dark, see styles/design-clean.css).
 *
 * Default stays the current design. The new one is opt-in per device:
 *   ?ui=clean | ?ui=current   choose the design (also shows the preview switch)
 *   ?theme=auto|light|dark    choose the theme of the new design
 * Both choices are remembered in localStorage.
 */
(function initUiDesign(global) {
  var KEY_DESIGN = "ofbot.ui.design";
  var KEY_THEME = "ofbot.ui.theme";
  var KEY_PREVIEW = "ofbot.ui.preview";
  var BG = { current: "#09111f", light: "#f4f5f7", dark: "#0a0c0f" };
  var root = document.documentElement;

  function read(key) {
    try { return global.localStorage.getItem(key); } catch (_e) { return null; }
  }
  function write(key, value) {
    try { global.localStorage.setItem(key, value); } catch (_e) {}
  }

  (function readQuery() {
    var params;
    try { params = new URLSearchParams(global.location.search); } catch (_e) { return; }
    var ui = params.get("ui");
    if (ui === "clean" || ui === "current") { write(KEY_DESIGN, ui); write(KEY_PREVIEW, "1"); }
    var theme = params.get("theme");
    if (theme === "auto" || theme === "light" || theme === "dark") write(KEY_THEME, theme);
  })();

  function design() { return read(KEY_DESIGN) === "clean" ? "clean" : "current"; }
  function themePref() {
    var t = read(KEY_THEME);
    return t === "light" || t === "dark" ? t : "auto";
  }
  function systemTheme() {
    var tg = global.Telegram && global.Telegram.WebApp;
    if (tg && tg.colorScheme) return tg.colorScheme === "light" ? "light" : "dark";
    var mq = global.matchMedia && global.matchMedia("(prefers-color-scheme: light)");
    return mq && mq.matches ? "light" : "dark";
  }
  function theme() {
    var pref = themePref();
    return pref === "auto" ? systemTheme() : pref;
  }

  function paintHost(color) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", color);
    var tg = global.Telegram && global.Telegram.WebApp;
    if (!tg) return;
    try { if (tg.setBackgroundColor) tg.setBackgroundColor(color); } catch (_e) {}
    try { if (tg.setHeaderColor) tg.setHeaderColor(color); } catch (_e) {}
  }

  function syncBody() {
    if (!document.body) return;
    // The class carries the layout rules of design-system.css, so it stays on in both designs;
    // the clean design re-declares its tokens on body (see styles/design-clean.css).
    document.body.classList.add("ui-design-v2");
  }

  function apply() {
    var clean = design() === "clean";
    var th = theme();
    root.classList.toggle("ui-clean", clean);
    root.classList.remove("ui-clean--light", "ui-clean--dark");
    if (clean) root.classList.add("ui-clean--" + th);
    root.style.colorScheme = clean ? th : "";
    syncBody();
    paintHost(clean ? BG[th] : BG.current);
    renderPreview();
    if (typeof refreshSettings === "function") refreshSettings();
  }

  function set(opts) {
    if (opts && (opts.design === "clean" || opts.design === "current")) write(KEY_DESIGN, opts.design);
    if (opts && (opts.theme === "auto" || opts.theme === "light" || opts.theme === "dark")) write(KEY_THEME, opts.theme);
    apply();
  }

  /* ── preview switch: a small floating control, shown only after ?ui=… ── */
  var PREVIEW_CSS =
    "#of-ui-fab{position:fixed;top:calc(8px + env(safe-area-inset-top,0px));right:8px;z-index:2147483000;width:36px;height:36px;border-radius:50%;border:1px solid rgba(128,128,128,.4);background:Canvas;color:CanvasText;font:600 15px/1 system-ui,sans-serif;display:grid;place-items:center;cursor:pointer;opacity:.85;padding:0}" +
    "#of-ui-panel{position:fixed;top:calc(50px + env(safe-area-inset-top,0px));right:8px;z-index:2147483000;width:230px;padding:12px;border-radius:14px;border:1px solid rgba(128,128,128,.4);background:Canvas;color:CanvasText;font:13px/1.3 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.28)}" +
    "#of-ui-panel b{display:block;font-size:11px;letter-spacing:.06em;text-transform:uppercase;opacity:.6;margin:2px 0 6px}" +
    "#of-ui-panel .row{display:flex;gap:4px;margin-bottom:10px}" +
    "#of-ui-panel button{flex:1;padding:8px 4px;border-radius:9px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;font:inherit;cursor:pointer}" +
    "#of-ui-panel button[aria-pressed=true]{background:#0e9f6e;border-color:#0e9f6e;color:#fff}" +
    "#of-ui-panel .hide{width:100%;flex:none;opacity:.7}";

  var panelOpen = false;

  function renderPreview() {
    var existing = document.getElementById("of-ui-fab");
    var wanted = read(KEY_PREVIEW) === "1" && document.body;
    if (!wanted) {
      if (existing) existing.remove();
      var old = document.getElementById("of-ui-panel");
      if (old) old.remove();
      return;
    }
    if (!document.getElementById("of-ui-style")) {
      var style = document.createElement("style");
      style.id = "of-ui-style";
      style.textContent = PREVIEW_CSS;
      document.head.appendChild(style);
    }
    if (!existing) {
      existing = document.createElement("button");
      existing.id = "of-ui-fab";
      existing.type = "button";
      existing.setAttribute("aria-label", "Дизайн");
      existing.textContent = "◐";
      existing.addEventListener("click", function () { panelOpen = !panelOpen; renderPreview(); });
      document.body.appendChild(existing);
    }
    var panel = document.getElementById("of-ui-panel");
    if (!panelOpen) { if (panel) panel.remove(); return; }
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "of-ui-panel";
      document.body.appendChild(panel);
    }
    var d = design(), p = themePref();
    function btn(group, value, label, on) {
      return '<button type="button" data-g="' + group + '" data-v="' + value + '" aria-pressed="' + (on ? "true" : "false") + '">' + label + "</button>";
    }
    panel.innerHTML =
      "<b>Дизайн</b><div class=\"row\">" + btn("design", "current", "Текущий", d === "current") + btn("design", "clean", "Новый", d === "clean") + "</div>" +
      "<b>Тема нового</b><div class=\"row\">" + btn("theme", "auto", "Авто", p === "auto") + btn("theme", "light", "Светлая", p === "light") + btn("theme", "dark", "Тёмная", p === "dark") + "</div>" +
      '<button type="button" class="hide" data-hide="1">Скрыть переключатель</button>';
    panel.onclick = function (ev) {
      var t = ev.target;
      if (!t || t.tagName !== "BUTTON") return;
      if (t.getAttribute("data-hide")) { write(KEY_PREVIEW, "0"); panelOpen = false; renderPreview(); return; }
      var g = t.getAttribute("data-g"), v = t.getAttribute("data-v");
      if (g === "design") set({ design: v });
      if (g === "theme") set({ theme: v });
    };
  }

  /* ── settings card: shown at the bottom of the admin profile (ProfileView.js) ── */
  var SETTINGS_CSS =
    ".of-seg{display:flex;gap:6px}" +
    ".of-seg button{flex:1;padding:10px 6px;border-radius:12px;border:1px solid var(--line);background:var(--sec-2,transparent);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer}" +
    ".of-seg button[aria-pressed=true]{background:var(--btn);border-color:var(--btn);color:var(--btntxt,#fff)}" +
    ".of-seg.is-off{opacity:.45}" +
    "#of-ui-settings .of-note{font-size:11px;color:var(--hint);margin-top:10px;line-height:1.35}";

  function settingsHtml() {
    var d = design(), p = themePref();
    function b(group, value, label, on) {
      return '<button type="button" data-of-g="' + group + '" data-of-v="' + value + '" aria-pressed="' + (on ? "true" : "false") + '">' + label + "</button>";
    }
    return '<div class="card" id="of-ui-settings" style="margin-top:12px">' +
      '<div class="ct">Дизайн</div>' +
      '<div class="of-seg">' + b("design", "current", "Текущий", d === "current") + b("design", "clean", "Новый", d === "clean") + "</div>" +
      '<div class="ct" style="margin-top:14px">Тема нового дизайна</div>' +
      '<div class="of-seg' + (d === "clean" ? "" : " is-off") + '">' + b("theme", "auto", "Авто", p === "auto") + b("theme", "light", "Светлая", p === "light") + b("theme", "dark", "Тёмная", p === "dark") + "</div>" +
      '<div class="of-note">Новый дизайн в разработке: часть экранов пока выглядит смешанно. Выбор сохраняется в аккаунте: на телефоне и компьютере одинаково.</div>' +
      "</div>";
  }

  function mountSettings(host) {
    if (!host) return;
    if (!document.getElementById("of-ui-settings-style")) {
      var style = document.createElement("style");
      style.id = "of-ui-settings-style";
      style.textContent = SETTINGS_CSS;
      document.head.appendChild(style);
    }
    var old = host.querySelector("#of-ui-settings");
    if (old) old.remove();
    host.insertAdjacentHTML("beforeend", settingsHtml());
  }

  function refreshSettings() {
    var card = document.getElementById("of-ui-settings");
    if (!card) return;
    var tmp = document.createElement("div");
    tmp.innerHTML = settingsHtml();
    card.replaceWith(tmp.firstChild);
  }

  /* ── account sync (spec item 18): the choice follows the account to phone and computer ── */
  var PREFS_URL = "/api/miniapp/me/ui-prefs";
  var KEY_SYNC_RELOAD = "ofbot.ui.syncReload";
  function api() { return global.MiniAppApi && typeof global.MiniAppApi.request === "function" ? global.MiniAppApi : null; }

  function pushAccount() {
    var a = api();
    if (!a) return Promise.resolve();
    return a.request(PREFS_URL, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ design: design(), theme: themePref() }),
      miniappPriority: "critical",
    }).catch(function () {});
  }

  // Returns a promise: true when the page is reloading for the account's design. Called right after the
  // login, before the data is loaded, so a design change costs one reload of the login only.
  var pulled = null;
  function pullAccount() {
    if (pulled) return pulled;
    var a = api();
    if (!a) return Promise.resolve(false);
    var reloading = false;
    pulled = a.request(PREFS_URL, { miniappPriority: "critical", miniappTimeoutMs: 4000 })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.ok || d.view_as) return;
        var p = d.prefs;
        if (!p) {
          // Nothing saved for the account yet: keep this device's choice and save it once.
          if (read(KEY_DESIGN) || read(KEY_THEME)) pushAccount();
          return;
        }
        var designChanged = (p.design === "clean" ? "clean" : "current") !== design();
        var themeChanged = p.theme !== themePref();
        if (!designChanged && !themeChanged) return;
        write(KEY_DESIGN, p.design === "clean" ? "clean" : "current");
        if (p.theme === "auto" || p.theme === "light" || p.theme === "dark") write(KEY_THEME, p.theme);
        // The design swaps runtime scripts, so it needs one reload; guard against reload loops.
        var guard = null;
        try { guard = global.sessionStorage.getItem(KEY_SYNC_RELOAD); } catch (_e) {}
        if (designChanged && guard !== design()) {
          try { global.sessionStorage.setItem(KEY_SYNC_RELOAD, design()); } catch (_e) {}
          reloading = true;
          global.location.reload();
          return;
        }
        apply();
      })
      .catch(function () {})
      .then(function () { return reloading; });
    return pulled;
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest("#of-ui-settings button[data-of-g]") : null;
    if (!t) return;
    var group = t.getAttribute("data-of-g"), value = t.getAttribute("data-of-v");
    set(group === "design" ? { design: value } : { theme: value });
    var reloaded = false;
    var reload = function () { if (!reloaded) { reloaded = true; global.location.reload(); } };
    pushAccount().then(reload, reload);
    global.setTimeout(reload, 1500);
  });

  // Colour for JS-built styles (canvas, chart options, inline strings): white ink on dark, dark ink on the light theme.
  function ink(alpha) {
    var light = root.classList.contains("ui-clean--light");
    return (light ? "rgba(16,24,40," : "rgba(255,255,255,") + alpha + ")";
  }

  // Accent colours that are bright on navy get a darker twin on the light theme.
  var ACCENT_LIGHT = { "#22c55e": "#0b8f63", "#f59e0b": "#b45309", "#60a5fa": "#2563eb", "#fbbf24": "#b45309", "#fb923c": "#c2570c", "#38bdf8": "#0284c7", "#f87171": "#d63a3f", "#ef4444": "#d63a3f", "#7dd3fc": "#0369a1", "#4ade80": "#0b7a54" };
  function accent(hex) {
    if (!root.classList.contains("ui-clean--light")) return hex;
    return ACCENT_LIGHT[String(hex).toLowerCase()] || hex;
  }

  // The new design brings its own runtime (template overrides + motion); the current design never loads it.
  var runtimeRequested = false;
  function loadRuntime() {
    if (runtimeRequested || design() !== "clean") return;
    runtimeRequested = true;
    var add = function () {
      var s = document.createElement("script");
      s.src = "/static/miniapp/core/cleanUi.js?t=" + Math.floor(Date.now() / 60000);
      s.async = false;
      document.head.appendChild(s);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add); else add();
  }

  global.OfUiDesign = { accent: accent, ink: ink, set: set, apply: apply, syncBody: syncBody, design: design, theme: theme, mountSettings: mountSettings, syncAccount: pullAccount };

  apply();
  loadRuntime();
  document.addEventListener("DOMContentLoaded", apply);
  global.addEventListener("load", function () {
    global.setTimeout(pullAccount, 1200);  // fallback; normally already done right after the login
    var tg = global.Telegram && global.Telegram.WebApp;
    if (tg && tg.onEvent) { try { tg.onEvent("themeChanged", apply); } catch (_e) {} }
    apply();
  });
  if (global.matchMedia) {
    var mq = global.matchMedia("(prefers-color-scheme: light)");
    var onChange = function () { if (themePref() === "auto") apply(); };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
})(window);
