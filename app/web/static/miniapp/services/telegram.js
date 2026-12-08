/* Stage 3 telegram service facade. */
(function initTelegramService(global) {
  if (global.MiniAppTelegram) return;

  const DESKTOP_PLATFORMS = new Set([
    "tdesktop", "web", "weba", "macos", "windows", "linux", "unigram",
  ]);

  function webApp() {
    return global.Telegram && global.Telegram.WebApp ? global.Telegram.WebApp : null;
  }

  function isDesktopPlatform(tg) {
    const platform = String((tg && tg.platform) || "").toLowerCase();
    if (DESKTOP_PLATFORMS.has(platform)) return true;
    const w = global.innerWidth || 0;
    return !("ontouchstart" in global) && w >= 360 && w <= 960;
  }

  function applyViewportClasses() {
    const tg = webApp();
    const root = document.documentElement;
    const w = Math.round(global.innerWidth || root.clientWidth || 0);
    const desktop = isDesktopPlatform(tg);

    root.classList.toggle("tg-desktop", desktop);
    root.classList.toggle("tg-viewport-narrow", w > 0 && w < 520);
    root.classList.toggle("tg-viewport-tight", w > 0 && w < 400);
    root.style.setProperty("--app-vw", `${w}px`);

    const vh = Number(tg && tg.viewportHeight);
    const vhStable = Number(tg && tg.viewportStableHeight);
    if (Number.isFinite(vh) && vh > 0) root.style.setProperty("--tg-vh", `${vh}px`);
    if (Number.isFinite(vhStable) && vhStable > 0) root.style.setProperty("--tg-vh-stable", `${vhStable}px`);
  }

  let viewportBound = false;
  function bindViewport() {
    applyViewportClasses();
    if (viewportBound) return;
    viewportBound = true;
    global.addEventListener("resize", applyViewportClasses, { passive: true });
    const tg = webApp();
    if (tg && typeof tg.onEvent === "function") {
      let viewportTimer = 0;
      try {
        tg.onEvent("viewportChanged", () => {
          clearTimeout(viewportTimer);
          viewportTimer = setTimeout(applyViewportClasses, 60);
        });
      } catch (_e) {}
    }
  }

  global.MiniAppTelegram = {
    webApp: webApp,
    initData: function initData() {
      const tg = webApp();
      return String((tg && tg.initData) || "");
    },
    ready: function ready() {
      const tg = webApp();
      if (!tg) {
        bindViewport();
        return;
      }
      try { tg.ready(); } catch (_e) {}
      try { tg.expand(); } catch (_e) {}
      try { if (tg.setBackgroundColor) tg.setBackgroundColor("#09111f"); } catch (_e) {}
      try { if (tg.setHeaderColor) tg.setHeaderColor("#09111f"); } catch (_e) {}
      bindViewport();
    },
    bindViewport: bindViewport,
    applyViewportClasses: applyViewportClasses,
    isDesktopPlatform: function isDesktopPlatformFn() {
      return isDesktopPlatform(webApp());
    },
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindViewport);
  } else {
    bindViewport();
  }
})(window);
