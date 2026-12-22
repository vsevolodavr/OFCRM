/*
 * Desktop (PC) shell. On a wide window <html> gets the class "pc" and the app is laid out as a site:
 * the menu becomes a sidebar, pages use the full width, sheets become dialogs (see styles/desktop.css).
 * Below the width the class is removed and the phone layout is exactly as before.
 * Display only: no data is loaded or changed here.
 */
(function initDesktop(global) {
  var doc = global.document, root = doc.documentElement;
  var mq = global.matchMedia ? global.matchMedia("(min-width: 1100px)") : null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function call(name) { try { return typeof global[name] === "function" ? global[name]() : ""; } catch (_e) { return ""; } }
  // S is a top-level const of another classic script: visible by name, not as window.S.
  function state() { try { return S; } catch (_e) { return global.S || {}; } }

  var ICON = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2-.8-1.600.3-3 2-3H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10z"/><circle cx="7.500" cy="12" r="1"/><circle cx="10" cy="7.500" r="1"/><circle cx="15" cy="7.800" r="1"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  };

  function isPc() { return !!(mq && mq.matches); }

  function side() {
    var el = doc.getElementById("pc-side");
    if (el || !doc.body) return el;
    el = doc.createElement("aside");
    el.id = "pc-side";
    el.innerHTML = '<div class="pc-brand"></div><div class="pc-foot"><button type="button" class="pc-link" data-pc="wiki" title="Обучение">' + ICON.book + '<span>Обучение</span></button><div class="pc-user"></div></div>';
    doc.body.appendChild(el);
    el.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-pc]");
      if (!b) return;
      var k = b.getAttribute("data-pc");
      if (k === "theme") toggleTheme();
      if (k === "wiki" && global.goPage) global.goPage("wiki");
      if (k === "design" && global.showSheet && global.OfUiDesign) {
        global.showSheet('<h3>Оформление</h3><div class="pc-design"></div><button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>');
        global.OfUiDesign.mountSettings(doc.querySelector("#sheet .pc-design"));
      }
    });
    return el;
  }

  function put(el, html) { if (el && el.__html !== html) { el.__html = html; el.innerHTML = html; } }

  function toggleTheme() {
    var ui = global.OfUiDesign;
    if (!ui) return;
    ui.set({ theme: ui.theme() === "light" ? "dark" : "light" });
    if (ui.save) ui.save();
    // Colours written into the markup by JS (charts, tags) follow the theme on the next render.
    try { global.MiniAppPageController.go(state().page); } catch (_e) {}
    sync();
  }

  function sync() {
    if (!isPc()) return;
    var nav = doc.getElementById("bnav"), st = state();
    var ready = !!nav && nav.style.display !== "none" && nav.children.length > 0;
    root.classList.toggle("pc-ready", ready);
    if (!ready) return;
    var el = side();
    if (!el) return;
    var av = call("agencyGoalAvatarHtml");
    put(el.querySelector(".pc-brand"), '<div class="pc-brand-av">' + (av || "<b>OF</b>") + '</div><div class="pc-brand-name">' + esc(call("agencyNameLabel") || "OF Panel") + "</div>");
    var role = st.isAdmin ? (st.scopeRole === "owner" ? "Владелец" : "Тимлид") : "Чатер";
    var ava = "";
    try { ava = personAva({ name: st.me || "", telegram_id: st.meTg }, 36); } catch (_e) {}
    var light = global.OfUiDesign && global.OfUiDesign.theme() === "light";
    var theme = root.classList.contains("ui-clean")
      ? '<button type="button" class="pc-theme" data-pc="theme" aria-label="Сменить тему" title="' + (light ? "Тёмная тема" : "Светлая тема") + '">' + (light ? ICON.moon : ICON.sun) + "</button>" : "";
    put(el.querySelector(".pc-user"), ava + '<div class="pc-user-txt"><b>' + esc(st.me || "") + "</b><span>" + role + "</span></div>" + theme + '<button type="button" class="pc-theme" data-pc="design" aria-label="Оформление" title="Оформление">' + ICON.gear + "</button>");
    // Page title above the content = the name of the opened menu item.
    var active = nav.querySelector(".ni.active > span:last-child");
    var page = doc.querySelector(".page.active");
    if (page) {
      var title = page.id === "page-wiki" ? "Обучение и вики" : (active ? active.textContent.trim() : "");
      if (title && page.getAttribute("data-pc-title") !== title) page.setAttribute("data-pc-title", title);
    }
  }

  var timer = null;
  function schedule() { if (!timer) timer = global.setTimeout(function () { timer = null; sync(); }, 60); }

  function apply() {
    root.classList.toggle("pc", isPc());
    schedule();
  }

  // Esc closes what is on top: the dialog first, then the opened inner page.
  doc.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape" || !isPc() || ev.defaultPrevented) return;
    var ov = doc.getElementById("overlay");
    if (ov && ov.classList.contains("open")) { call("closeSheet"); return; }
    if (doc.querySelector(".jf-popover,.income-screen-overlay,.operator-req-overlay")) return;
    if (call("isSubpageStackActive")) call("popSubpage");
  });

  function start() {
    apply();
    var nav = doc.getElementById("bnav");
    if (nav && global.MutationObserver) {
      var mo = new MutationObserver(schedule);
      mo.observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
      doc.querySelectorAll(".page").forEach(function (p) { mo.observe(p, { attributes: true, attributeFilter: ["class"], childList: true }); });
      mo.observe(root, { attributes: true, attributeFilter: ["class"] });
    }
  }

  if (mq) { if (mq.addEventListener) mq.addEventListener("change", apply); else if (mq.addListener) mq.addListener(apply); }
  root.classList.toggle("pc", isPc());
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start); else start();
})(window);
