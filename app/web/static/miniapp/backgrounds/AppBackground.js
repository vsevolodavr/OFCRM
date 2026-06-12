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
  let lastScrollEl = null;

  function gradientEl() {
    return document.getElementById("app-backdrop-gradient");
  }

  function starContainer() {
    return document.getElementById("star-container");
  }

  function isSubpageOpen() {
    const layer = document.getElementById("subpage-layer");
    return !!(layer && layer.classList.contains("open"));
  }

  function subpagePanel() {
    return document.getElementById("subpage-panel");
  }

  function collectSubpageScroll(panel) {
    if (!panel) return 0;
    let total = panel.scrollTop || 0;
    panel.querySelectorAll(".journal-list").forEach((el) => {
      total += el.scrollTop || 0;
    });
    return total;
  }

  function getScrollTop() {
    const el = lastScrollEl;
    if (el && el !== document && el !== document.documentElement) {
      if (el.classList && el.classList.contains("journal-list")) {
        const panel = subpagePanel();
        return (panel ? panel.scrollTop || 0 : 0) + (el.scrollTop || 0);
      }
      if (typeof el.scrollTop === "number") return el.scrollTop;
    }
    if (isSubpageOpen()) {
      return collectSubpageScroll(subpagePanel());
    }
    return window.scrollY || document.documentElement.scrollTop || 0;
  }

  function rememberScrollTarget(e) {
    const t = e.target;
    if (!t || t === document) {
      lastScrollEl = document.documentElement;
      return;
    }
    if (t instanceof Element) lastScrollEl = t;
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

  function emitScroll() {
    if (!activePreset || typeof activePreset.onScroll !== "function") return;
    const scroll = getScrollTop();
    const now = performance.now();
    const dt = Math.max(now - lastTime, 1);
    const velocity = ((scroll - lastScroll) / dt) * 16;
    lastScroll = scroll;
    lastTime = now;
    activePreset.onScroll({ scroll, velocity });
  }

  function tick(now) {
    emitScroll();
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
    document.addEventListener("scroll", onNativeScroll, { passive: true, capture: true });
  }

  function onNativeScroll(e) {
    if (e) rememberScrollTarget(e);
    emitScroll();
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
    lastScrollEl = null;
    lastScroll = getScrollTop();
    lastTime = performance.now();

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

    /** Called after subpage/journal open — keeps same preset, refreshes scroll baseline */
    syncSubpage() {
      lastScrollEl = subpagePanel();
      lastScroll = getScrollTop();
      lastTime = performance.now();
      return true;
    },

    getActive() {
      return activeId;
    },

    list() {
      return Object.keys(presets);
    },
  };
})();
