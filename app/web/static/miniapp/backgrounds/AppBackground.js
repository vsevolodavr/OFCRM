// ═══════════════════════════════════════════════════════════════
// APP BACKGROUND ENGINE
// ═══════════════════════════════════════════════════════════════

const AppBackground = (function () {
  const presets = {};
  let activeId = null;
  let activePreset = null;
  let rafId = 0;
  let lastScroll = 0;
  let lastTime = performance.now();
  let scrollBound = false;

  function gradientEl() {
    return document.getElementById("app-backdrop-gradient");
  }

  function starContainer() {
    return document.getElementById("star-container");
  }

  function getScrollTop() {
    const layer = document.getElementById("subpage-layer");
    const panel = document.getElementById("subpage-panel");
    if (layer && layer.classList.contains("open") && panel) {
      return panel.scrollTop;
    }
    return window.scrollY || document.documentElement.scrollTop || 0;
  }

  function resolveId(pageId) {
    const cfg = typeof APP_BACKGROUND_CONFIG !== "undefined" ? APP_BACKGROUND_CONFIG : {};
    if (pageId && cfg.pages && cfg.pages[pageId]) return cfg.pages[pageId];
    return cfg.default || "classic";
  }

  function clearBodyClasses() {
    const body = document.body;
    body.classList.remove("app-bg-managed", "app-bg-classic", "app-bg-stars-warp");
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function tick(now) {
    const scroll = getScrollTop();
    const dt = Math.max(now - lastTime, 1);
    const velocity = ((scroll - lastScroll) / dt) * 16;
    lastScroll = scroll;
    lastTime = now;
    if (activePreset && typeof activePreset.onScroll === "function") {
      activePreset.onScroll({ scroll, velocity });
    }
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    stopLoop();
    lastScroll = getScrollTop();
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function bindScrollFallback() {
    if (scrollBound) return;
    scrollBound = true;
    window.addEventListener("scroll", onNativeScroll, { passive: true });
    const panel = document.getElementById("subpage-panel");
    if (panel) panel.addEventListener("scroll", onNativeScroll, { passive: true });
  }

  function onNativeScroll() {
    if (!activePreset || typeof activePreset.onScroll !== "function") return;
    const scroll = getScrollTop();
    const now = performance.now();
    const dt = Math.max(now - lastTime, 1);
    const velocity = ((scroll - lastScroll) / dt) * 16;
    lastScroll = scroll;
    lastTime = now;
    activePreset.onScroll({ scroll, velocity });
  }

  function apply(id) {
    const preset = presets[id];
    if (!preset) {
      console.warn("[AppBackground] unknown preset:", id);
      return false;
    }
    if (activeId === id && activePreset === preset) return true;

    if (activePreset && typeof activePreset.unmount === "function") {
      activePreset.unmount();
    }

    clearBodyClasses();
    const body = document.body;
    if (preset.bodyClass) {
      preset.bodyClass.split(/\s+/).forEach((c) => { if (c) body.classList.add(c); });
    }

    const ctx = {
      gradientEl: gradientEl(),
      starContainer: starContainer(),
    };

    if (typeof preset.mount === "function") preset.mount(ctx);

    activeId = id;
    activePreset = preset;

    if (typeof preset.onScroll === "function") startLoop();
    else stopLoop();

    return true;
  }

  return {
    register(id, preset) {
      presets[id] = preset;
    },

    init(pageId) {
      bindScrollFallback();
      return apply(resolveId(pageId));
    },

    set(id) {
      return apply(id);
    },

    syncPage(pageId) {
      return apply(resolveId(pageId));
    },

    getActive() {
      return activeId;
    },

    list() {
      return Object.keys(presets);
    },
  };
})();
