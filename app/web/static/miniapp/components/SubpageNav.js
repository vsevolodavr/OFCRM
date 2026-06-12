/* Reusable stacked subpages above bottom nav (FAB back). */
(function initSubpageNav(global) {
  const stack = [];

  function layerEl() { return document.getElementById("subpage-layer"); }
  function panelEl() { return document.getElementById("subpage-panel"); }
  function fabEl() { return document.getElementById("nav-back-fab"); }

  function isSubpageStackActive() { return stack.length > 0; }

  function clearSubpageStack() {
    while (stack.length) {
      const item = stack.pop();
      try { item.onClose && item.onClose(); } catch (_e) {}
    }
    syncSubpageNav();
  }

  function captureSubpageScroll() {
    const panel = panelEl();
    if (!panel) return 0;
    return panel.scrollTop || 0;
  }

  function restoreSubpageScroll(scrollTop) {
    const panel = panelEl();
    if (!panel || scrollTop == null) return;
    const y = Math.max(0, Number(scrollTop) || 0);
    const apply = () => { panel.scrollTop = y; };
    apply();
    requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(apply);
    });
  }

  function popSubpage() {
    if (!stack.length) return false;
    const item = stack.pop();
    try { item.onClose && item.onClose(); } catch (_e) {}
    syncSubpageNav();
    return true;
  }

  function pushSubpage(entry) {
    const item = {
      key: String(entry.key || ""),
      render: entry.render,
      afterRender: entry.afterRender,
      onClose: entry.onClose,
      _animate: entry.animate !== false,
    };
    if (!item.key || typeof item.render !== "function") return false;
    const top = stack[stack.length - 1];
    if (entry.replace && top && top.key === item.key) {
      try { top.onClose && top.onClose(); } catch (_e) {}
      item._animate = false;
      stack[stack.length - 1] = item;
    } else if (top && top.key === item.key) {
      try { top.onClose && top.onClose(); } catch (_e) {}
      item._animate = false;
      stack[stack.length - 1] = item;
    } else {
      if (top) top._scrollTop = captureSubpageScroll();
      stack.push(item);
    }
    syncSubpageNav();
    return true;
  }

  function setSubpageScrollLock(on) {
    const html = document.documentElement;
    const body = document.body;
    if (!html || !body) return;
    if (on) {
      const y = window.scrollY || 0;
      body.dataset.subpageScrollY = String(y);
      body.style.top = `-${y}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.position = "fixed";
      body.style.width = "100%";
      html.classList.add("subpage-open");
      body.classList.add("subpage-open");
    } else {
      const y = parseInt(body.dataset.subpageScrollY || "0", 10) || 0;
      body.style.position = "";
      body.style.top = "";
      body.style.left = "";
      body.style.right = "";
      body.style.width = "";
      delete body.dataset.subpageScrollY;
      html.classList.remove("subpage-open");
      body.classList.remove("subpage-open");
      window.scrollTo(0, y);
    }
  }

  function syncSubpageNav() {
    const layer = layerEl();
    const panel = panelEl();
    const fab = fabEl();
    if (!layer || !panel) return;

    if (!stack.length) {
      layer.classList.remove("open");
      layer.setAttribute("aria-hidden", "true");
      panel.classList.remove("subpage-animate");
      panel.innerHTML = "";
      if (fab) fab.classList.remove("visible");
      setSubpageScrollLock(false);
      return;
    }

    const top = stack[stack.length - 1];
    const animate = top._animate !== false;

    let html = "";
    try { html = String(top.render() || ""); } catch (_e) { html = ""; }
    panel.innerHTML = html;
    panel.classList.toggle("subpage-animate", animate);
    if (animate) top._animate = false;

    layer.classList.add("open");
    layer.setAttribute("aria-hidden", "false");
    setSubpageScrollLock(true);
    if (fab) fab.classList.add("visible");

    if (top.afterRender) {
      try { top.afterRender(); } catch (_e) {}
    }
    if (top._scrollTop != null) {
      restoreSubpageScroll(top._scrollTop);
    }
    if (typeof AppBackground !== "undefined" && typeof AppBackground.syncSubpage === "function") {
      AppBackground.syncSubpage();
    }
  }

  /** Update top subpage HTML in place (same key) without running onClose. */
  function updateActiveSubpageRender(key, render) {
    if (!stack.length) return false;
    const top = stack[stack.length - 1];
    if (String(key || "") !== top.key) return false;
    top.render = typeof render === "function" ? render : () => String(render || "");
    top._animate = false;
    syncSubpageNav();
    return true;
  }

  /** Fullscreen list/detail screens (journals) — FAB back, no header «Закрыть». */
  function openJournalSubpage(key, render, opts) {
    if (typeof global.closeSheet === "function") global.closeSheet();
    const renderFn = typeof render === "function" ? render : () => String(render || "");
    return pushSubpage({
      key: String(key || "journal"),
      render: renderFn,
      afterRender: opts && opts.afterRender,
      onClose: opts && opts.onClose,
      replace: !opts || opts.replace !== false,
    });
  }

  global.pushSubpage = pushSubpage;
  global.popSubpage = popSubpage;
  global.clearSubpageStack = clearSubpageStack;
  global.isSubpageStackActive = isSubpageStackActive;
  global.syncSubpageNav = syncSubpageNav;
  global.updateActiveSubpageRender = updateActiveSubpageRender;
  global.openJournalSubpage = openJournalSubpage;
})(window);
