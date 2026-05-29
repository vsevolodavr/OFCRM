/* Stage 3 router shell; legacy main.js still owns rendering. */
(function initRouter(global) {
  if (global.MiniAppRouter) return;
  let current = "stats";
  global.MiniAppRouter = {
    current: function getCurrent() { return current; },
    go: function go(route) { current = String(route || "stats"); return current; },
  };

  let swipeStartX = 0;
  let swipeStartY = 0;
  document.addEventListener("touchstart", (event) => {
    const t = event.touches && event.touches[0];
    if (!t) return;
    swipeStartX = t.clientX;
    swipeStartY = t.clientY;
  }, { passive: true });

  document.addEventListener("touchend", (event) => {
    const t = event.changedTouches && event.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - swipeStartX;
    const dy = Math.abs(t.clientY - swipeStartY);
    if (dx < 90 || dy > 70 || swipeStartX > 36) return;
    if (typeof global.closeSheet === "function" && document.getElementById("overlay")?.classList.contains("open")) {
      global.closeSheet();
      return;
    }
    if (typeof global.isSubpageStackActive === "function" && global.isSubpageStackActive() && typeof global.popSubpage === "function") {
      global.popSubpage();
      return;
    }
    if (global.S && global.S.page && global.S.page !== "stats" && typeof global.goPage === "function") {
      global.goPage("stats");
    }
  }, { passive: true });
})(window);
