/* Horizontal banner carousel: swipe, progress dots, autoplay, seamless loop, soft update. */
(function initInsightCarousel(global) {
  const instances = new Map();
  let uid = 0;

  function escapeAttr(v) {
    return String(v || "").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function escapeHtml(v) {
    if (typeof global.escapeHtml === "function") return global.escapeHtml(v);
    return String(v || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function variantClass(slide) {
    const v = slide.variant || slide.section || "achievement";
    return `insight-banner--${v}`;
  }

  function renderMetricsHtml(metrics) {
    const list = Array.isArray(metrics) ? metrics.filter(Boolean) : [];
    if (!list.length) return "";
    return `<div class="insight-banner-v2-metrics">${list.map((m) =>
      `<span class="insight-banner-v2-chip">${escapeHtml(m)}</span>`
    ).join("")}</div>`;
  }

  function renderSlideHtml(slide, index, opts) {
    const accent = slide.accent || "#14532d";
    const variant = variantClass(slide);
    const teamChip = slide.teamLabel
      ? `<span class="insight-banner-v2-team">${escapeHtml(slide.teamLabel)}</span>`
      : "";
    const whoLine = slide.who || slide.title || "";
    const logicalIndex = opts && Number.isInteger(opts.logicalIndex) ? opts.logicalIndex : index;
    const isClone = !!(opts && opts.isClone);
    return `<div class="insight-banner-slide" data-index="${index}" data-logical-index="${logicalIndex}" data-clone="${isClone ? "1" : "0"}" style="--banner-accent:${escapeAttr(accent)}">
      <div class="insight-banner-v2 ${variant}" data-slide-id="${escapeAttr(slide.id || index)}">
        <button type="button" draggable="false" class="insight-banner-v2-main" aria-label="${escapeAttr(slide.headline || slide.title || "Баннер")}">
          <span class="insight-banner-v2-badge" aria-hidden="true">
            <span class="insight-banner-v2-badge-inner">${slide.badge || slide.icon || "•"}</span>
          </span>
          <span class="insight-banner-v2-body">
            <span class="insight-banner-v2-row1">
              <span class="insight-banner-v2-who">${escapeHtml(whoLine)}</span>
              ${teamChip}
            </span>
            <span class="insight-banner-v2-headline">${escapeHtml(slide.headline || slide.title || "")}</span>
            ${renderMetricsHtml(slide.metrics)}
            ${slide.context ? `<span class="insight-banner-v2-context">${escapeHtml(slide.context)}</span>` : ""}
          </span>
        </button>
        <button type="button" class="insight-banner-v2-next" aria-label="Следующий баннер" title="Следующий баннер">
          <span class="insight-banner-v2-chev" aria-hidden="true">›</span>
        </button>
      </div>
    </div>`;
  }

  function renderDotButtons(count, active) {
    if (count <= 1) return "";
    return Array.from({ length: count }, (_, i) =>
      `<button type="button" class="insight-carousel-dot${i === active ? " active" : ""}" data-dot="${i}" aria-label="Слайд ${i + 1}">
        <span class="insight-carousel-dot-fill"></span>
      </button>`
    ).join("");
  }

  function renderDots(count, active) {
    if (count <= 1) return "";
    return `<div class="insight-carousel-dots">${renderDotButtons(count, active)}</div>`;
  }

  function slideSignature(slide, index) {
    return JSON.stringify({
      i: index,
      id: slide && slide.id,
      badge: slide && slide.badge,
      icon: slide && slide.icon,
      who: slide && slide.who,
      title: slide && slide.title,
      headline: slide && slide.headline,
      context: slide && slide.context,
      accent: slide && slide.accent,
      teamLabel: slide && slide.teamLabel,
      metrics: Array.isArray(slide && slide.metrics) ? slide.metrics : [],
      variant: slide && slide.variant,
      section: slide && slide.section,
    });
  }

  function slidesSignature(slides) {
    return (Array.isArray(slides) ? slides : []).map(slideSignature).join("|");
  }

  function slidesStructuralSignature(slides) {
    return (Array.isArray(slides) ? slides : []).map((slide, index) => `${slide && slide.id != null ? slide.id : index}`).join("|");
  }

  function patchSlideContent(bannerEl, slide) {
    if (!bannerEl || !slide) return;
    const who = bannerEl.querySelector(".insight-banner-v2-who");
    if (who) who.textContent = slide.who || slide.title || "";
    const headline = bannerEl.querySelector(".insight-banner-v2-headline");
    if (headline) headline.textContent = slide.headline || slide.title || "";
    const team = bannerEl.querySelector(".insight-banner-v2-team");
    const teamText = slide.teamLabel || "";
    if (team) {
      if (teamText) team.textContent = teamText;
      else team.remove();
    }
    const ctx = bannerEl.querySelector(".insight-banner-v2-context");
    const ctxText = slide.context || "";
    if (ctx) {
      if (ctxText) ctx.textContent = ctxText;
      else ctx.remove();
    } else if (ctxText) {
      const body = bannerEl.querySelector(".insight-banner-v2-body");
      if (body) body.insertAdjacentHTML("beforeend", `<span class="insight-banner-v2-context">${escapeHtml(ctxText)}</span>`);
    }
    const metricsWrap = bannerEl.querySelector(".insight-banner-v2-metrics");
    const metricsHtml = renderMetricsHtml(slide.metrics);
    if (metricsWrap) {
      if (metricsHtml) metricsWrap.outerHTML = metricsHtml;
      else metricsWrap.remove();
    } else if (metricsHtml) {
      const headlineEl = bannerEl.querySelector(".insight-banner-v2-headline");
      if (headlineEl) headlineEl.insertAdjacentHTML("afterend", metricsHtml);
    }
    const badge = bannerEl.querySelector(".insight-banner-v2-badge-inner");
    if (badge) badge.textContent = slide.badge || slide.icon || "•";
    const slideEl = bannerEl.closest(".insight-banner-slide");
    if (slideEl) slideEl.style.setProperty("--banner-accent", slide.accent || "#14532d");
  }

  function patchTrackContent(track, slides) {
    const items = Array.isArray(slides) ? slides : [];
    items.forEach((slide, logicalIdx) => {
      track.querySelectorAll(`.insight-banner-slide[data-logical-index="${logicalIdx}"]`).forEach((node) => {
        const banner = node.querySelector(".insight-banner-v2");
        if (banner) patchSlideContent(banner, slide);
      });
    });
  }

  function buildTrackHtml(slides) {
    const items = Array.isArray(slides) ? slides : [];
    if (items.length <= 1) {
      return items.map((slide, index) => renderSlideHtml(slide, index, { logicalIndex: index })).join("");
    }
    const first = items[0];
    const last = items[items.length - 1];
    return [
      renderSlideHtml(last, -1, { logicalIndex: items.length - 1, isClone: true }),
      ...items.map((slide, index) => renderSlideHtml(slide, index, { logicalIndex: index })),
      renderSlideHtml(first, items.length, { logicalIndex: 0, isClone: true }),
    ].join("");
  }

  function mount(container, slides, opts) {
    const el = typeof container === "string" ? document.getElementById(container) : container;
    if (!el) return null;
    destroy(el);

    const list = Array.isArray(slides) ? slides.filter(Boolean) : [];
    if (!list.length) return null;

    const dotsContainer = opts && opts.dotsContainer
      ? (typeof opts.dotsContainer === "string" ? document.getElementById(opts.dotsContainer) : opts.dotsContainer)
      : null;

    const id = `ic-${++uid}`;
    el.innerHTML = `<div class="insight-carousel" id="${id}">
      <div class="insight-carousel-track">${buildTrackHtml(list)}</div>
      ${dotsContainer ? "" : renderDots(list.length, 0)}
    </div>`;

    if (dotsContainer) {
      if (list.length <= 1) {
        dotsContainer.innerHTML = "";
        dotsContainer.style.display = "none";
      } else {
        dotsContainer.style.display = "";
        dotsContainer.innerHTML = renderDotButtons(list.length, 0);
        dotsContainer.classList.add("insight-carousel-dots");
        dotsContainer.setAttribute("aria-hidden", "false");
      }
    }

    const root = el.querySelector(".insight-carousel");
    const track = root.querySelector(".insight-carousel-track");
    let dots = dotsContainer
      ? Array.from(dotsContainer.querySelectorAll(".insight-carousel-dot"))
      : Array.from(root.querySelectorAll(".insight-carousel-dot"));
    const autoplayMs = Number(opts && opts.autoplayMs) || 6000;
    let active = 0;
    let paused = false;
    let progressTimer = null;
    let dragState = null;
    let suppressClick = false;
    let programmaticScroll = false;
    let isLoopJumping = false;
    let phase = "idle";
    let queuedSlides = null;
    let isInViewport = true;
    let scrollToken = 0;
    let pendingAutoplayProgress = null;
    const DRAG_THRESHOLD = 8;
    const SWIPE_THRESHOLD = 40;
    let currentSignature = slidesSignature(list);

    function hasLoop() {
      return list.length > 1;
    }

    function setPhase(next) {
      phase = next;
      root.dataset.carouselPhase = next;
    }

    function canAutoplay() {
      return !paused && isInViewport && document.visibilityState === "visible";
    }

    function flushQueuedSlides() {
      if (!queuedSlides || phase === "dragging" || phase === "snapping") return;
      const nextSlides = queuedSlides;
      queuedSlides = null;
      applySlides(nextSlides);
    }

    function resolvePhysicalIndex() {
      const left = track.scrollLeft;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < track.children.length; i++) {
        const dist = Math.abs(track.children[i].offsetLeft - left);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      }
      return best;
    }

    function logicalFromPhysical(idx) {
      if (!hasLoop()) return Math.max(0, Math.min(list.length - 1, idx));
      if (idx <= 0) return list.length - 1;
      if (idx >= list.length + 1) return 0;
      return idx - 1;
    }

    function physicalFromLogical(idx, wrapDirection, fromLogicalIdx) {
      if (!hasLoop()) return idx;
      const from = Number.isInteger(fromLogicalIdx) ? fromLogicalIdx : active;
      if (wrapDirection === "forward" && idx === 0 && from === list.length - 1) return list.length + 1;
      if (wrapDirection === "backward" && idx === list.length - 1 && from === 0) return 0;
      return idx + 1;
    }

    function jumpToPhysicalIndex(idx, onDone) {
      const slide = track.children[idx];
      if (!slide) return;
      isLoopJumping = true;
      const prevSnap = track.style.scrollSnapType;
      const prevBehavior = track.style.scrollBehavior;
      track.style.scrollSnapType = "none";
      track.style.scrollBehavior = "auto";
      track.scrollLeft = slide.offsetLeft;
      requestAnimationFrame(() => {
        track.style.scrollSnapType = prevSnap;
        track.style.scrollBehavior = prevBehavior;
        isLoopJumping = false;
        if (typeof onDone === "function") onDone();
      });
    }

    function normalizeLoopPosition(physicalIdx, token) {
      if (!hasLoop()) return false;
      if (physicalIdx === 0) {
        jumpToPhysicalIndex(list.length, () => {
          if (token !== scrollToken) return;
          active = list.length - 1;
          setActiveDot(active);
          resumeAutoplayProgress(token);
        });
        return true;
      }
      if (physicalIdx === list.length + 1) {
        jumpToPhysicalIndex(1, () => {
          if (token !== scrollToken) return;
          active = 0;
          setActiveDot(active);
          resumeAutoplayProgress(token);
        });
        return true;
      }
      return false;
    }

    function resumeAutoplayProgress(token) {
      if (token !== scrollToken) return;
      if (pendingAutoplayProgress == null) return;
      const idx = pendingAutoplayProgress;
      pendingAutoplayProgress = null;
      if (!paused && phase !== "dragging") startProgress(idx);
    }

    function setActiveDot(idx) {
      dots.forEach((d, i) => d.classList.toggle("active", i === idx));
    }

    function stopProgress() {
      if (progressTimer) {
        clearTimeout(progressTimer);
        progressTimer = null;
      }
      pendingAutoplayProgress = null;
      if (phase === "autoplay") setPhase("idle");
      dots.forEach((d) => {
        const fill = d.querySelector(".insight-carousel-dot-fill");
        if (!fill) return;
        fill.style.transition = "none";
        fill.style.transform = "scaleX(0)";
      });
    }

    function startProgress(idx) {
      stopProgress();
      if (list.length <= 1 || !canAutoplay()) return;
      const dot = dots[idx];
      if (!dot) return;
      const fill = dot.querySelector(".insight-carousel-dot-fill");
      if (!fill) return;
      setPhase("autoplay");
      setActiveDot(idx);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          fill.style.transition = `transform ${autoplayMs}ms linear`;
          fill.style.transform = "scaleX(1)";
        });
      });
      progressTimer = setTimeout(() => {
        if (list.length <= 1 || paused) return;
        advanceAutoplay(idx);
      }, autoplayMs);
    }

    function advanceAutoplay(fromIdx) {
      const nextIdx = (fromIdx + 1) % list.length;
      goToLogicalIndex(nextIdx, true, false, "forward", fromIdx);
    }

    function goToLogicalIndex(idx, smooth, manual, wrapDirection, fromLogicalIdx) {
      const from = Number.isInteger(fromLogicalIdx) ? fromLogicalIdx : active;
      const physicalIdx = physicalFromLogical(idx, wrapDirection, from);
      const slide = track.children[physicalIdx];
      if (!slide) return;
      scrollToken += 1;
      const token = scrollToken;
      pendingAutoplayProgress = null;
      setPhase(smooth ? "snapping" : (manual ? "idle" : "autoplay"));
      programmaticScroll = !manual;
      active = idx;
      setActiveDot(idx);
      stopProgress();
      track.scrollTo({ left: slide.offsetLeft, behavior: smooth ? "smooth" : "auto" });
      if (!smooth || manual) {
        startProgress(idx);
        if (!smooth) programmaticScroll = false;
      } else {
        pendingAutoplayProgress = idx;
      }
    }

    function onManualChange(idx) {
      if (idx < 0 || idx >= list.length) return;
      active = idx;
      setActiveDot(idx);
      startProgress(idx);
    }

    function onScrollSettled() {
      if (isLoopJumping) return;
      const token = scrollToken;
      const physicalIdx = resolvePhysicalIndex();
      const logicalIdx = logicalFromPhysical(physicalIdx);
      if (programmaticScroll) {
        programmaticScroll = false;
        active = logicalIdx;
        setActiveDot(logicalIdx);
        const jumped = normalizeLoopPosition(physicalIdx, token);
        if (!jumped && pendingAutoplayProgress != null) {
          const idx = pendingAutoplayProgress;
          pendingAutoplayProgress = null;
          startProgress(idx);
        }
        if (phase === "snapping") setPhase(paused ? "paused" : "idle");
        flushQueuedSlides();
        return;
      }
      if (logicalIdx >= 0 && logicalIdx < list.length && logicalIdx !== active) {
        active = logicalIdx;
        onManualChange(logicalIdx);
      }
      normalizeLoopPosition(physicalIdx, token);
      if (phase === "snapping") setPhase(paused ? "paused" : "idle");
      flushQueuedSlides();
    }

    if ("onscrollend" in track) {
      track.addEventListener("scrollend", onScrollSettled, { passive: true });
    } else {
      track.addEventListener("scroll", () => {
        clearTimeout(track._scrollT);
        track._scrollT = setTimeout(onScrollSettled, 50);
      }, { passive: true });
    }

    function pauseAutoplay() {
      paused = true;
      if (phase !== "dragging") setPhase("paused");
      stopProgress();
    }

    function resumeAutoplay() {
      paused = false;
      startProgress(active);
      if (phase === "paused") setPhase("idle");
    }

    track.addEventListener("touchstart", pauseAutoplay, { passive: true });
    track.addEventListener("touchend", () => {
      setTimeout(resumeAutoplay, 0);
    }, { passive: true });

    function onDragStart(clientX) {
      dragState = {
        startX: clientX,
        scrollLeft: track.scrollLeft,
        startIndex: active,
        moved: false,
      };
      pauseAutoplay();
      setPhase("dragging");
      track.classList.add("is-dragging");
    }

    function onDragMove(clientX) {
      if (!dragState) return;
      const dx = clientX - dragState.startX;
      if (Math.abs(dx) > DRAG_THRESHOLD) dragState.moved = true;
      track.scrollLeft = dragState.scrollLeft - dx;
    }

    function snapAfterDrag(clientX) {
      if (!dragState) return;
      const moved = dragState.moved;
      const startIndex = dragState.startIndex;
      const dx = clientX - dragState.startX;
      suppressClick = moved;
      dragState = null;
      track.classList.remove("is-dragging");
      setPhase("snapping");
      let next = startIndex;
      let wrapDirection = null;
      if (Math.abs(dx) > SWIPE_THRESHOLD) {
        if (dx < 0) {
          next = (startIndex + 1) % list.length;
          wrapDirection = "forward";
        } else {
          next = (startIndex - 1 + list.length) % list.length;
          wrapDirection = "backward";
        }
      }
      stopProgress();
      goToLogicalIndex(next, true, true, wrapDirection, startIndex);
      setTimeout(resumeAutoplay, 0);
    }

    function onPointerDown(e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target && e.target.closest(".insight-banner-v2-next")) return;
      e.preventDefault();
      track.setPointerCapture(e.pointerId);
      onDragStart(e.clientX);
    }

    function onPointerMove(e) {
      if (!dragState) return;
      e.preventDefault();
      onDragMove(e.clientX);
    }

    function onPointerUp(e) {
      if (!dragState) return;
      try { track.releasePointerCapture(e.pointerId); } catch (_) { /* noop */ }
      snapAfterDrag(e.clientX);
    }

    track.addEventListener("pointerdown", onPointerDown, { capture: true });
    track.addEventListener("pointermove", onPointerMove, { capture: true });
    track.addEventListener("pointerup", onPointerUp, { capture: true });
    track.addEventListener("pointercancel", onPointerUp, { capture: true });
    const onDragNativeStart = (e) => e.preventDefault();
    track.addEventListener("dragstart", onDragNativeStart, { capture: true });

    function onVisibilityChange() {
      isInViewport = document.visibilityState === "visible";
      if (!isInViewport) pauseAutoplay();
      else resumeAutoplay();
    }

    let viewportObserver = null;
    if (typeof IntersectionObserver === "function") {
      viewportObserver = new IntersectionObserver((entries) => {
        const entry = entries && entries[0];
        isInViewport = !!(entry && entry.isIntersecting && entry.intersectionRatio > 0.35);
        if (!isInViewport) pauseAutoplay();
        else resumeAutoplay();
      }, { threshold: [0, 0.35, 0.6] });
      viewportObserver.observe(root);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    function bindBannerClicks() {
      track.querySelectorAll(".insight-banner-v2-main").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          if (suppressClick) {
            suppressClick = false;
            e.preventDefault();
            return;
          }
          const slideEl = btn.closest(".insight-banner-slide");
          const logicalIdx = Number(slideEl && slideEl.getAttribute("data-logical-index") || 0);
          const slide = list[logicalIdx];
          if (slide && typeof slide.onTap === "function") slide.onTap(slide);
          else if (slide && slide.action && typeof global.handleInsightSlideAction === "function") {
            global.handleInsightSlideAction(slide);
          }
        });
      });
      track.querySelectorAll(".insight-banner-v2-next").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const slideEl = btn.closest(".insight-banner-slide");
          const logicalIdx = Number(slideEl && slideEl.getAttribute("data-logical-index") || 0);
          const nextIdx = (logicalIdx + 1) % list.length;
          stopProgress();
          goToLogicalIndex(nextIdx, true, true, "forward", logicalIdx);
        });
      });
    }
    bindBannerClicks();

    function bindDotHandlers() {
      dots.forEach((dot) => {
        dot.onclick = () => {
          const i = Number(dot.getAttribute("data-dot") || 0);
          stopProgress();
          goToLogicalIndex(i, true, true, null, active);
        };
      });
    }
    bindDotHandlers();

    function refreshDots(count, idx) {
      if (dotsContainer) {
        if (count <= 1) {
          dotsContainer.innerHTML = "";
          dotsContainer.style.display = "none";
          dots = [];
        } else {
          dotsContainer.style.display = "";
          dotsContainer.innerHTML = renderDotButtons(count, idx);
          dots = Array.from(dotsContainer.querySelectorAll(".insight-carousel-dot"));
          bindDotHandlers();
        }
      } else {
        const dotsWrap = root.querySelector(".insight-carousel-dots");
        if (count <= 1) {
          if (dotsWrap) dotsWrap.remove();
          dots = [];
        } else if (dotsWrap) {
          dotsWrap.innerHTML = renderDotButtons(count, idx);
          dots = Array.from(dotsWrap.querySelectorAll(".insight-carousel-dot"));
          bindDotHandlers();
        } else {
          root.insertAdjacentHTML("beforeend", renderDots(count, idx));
          dots = Array.from(root.querySelectorAll(".insight-carousel-dot"));
          bindDotHandlers();
        }
      }
    }

    function applySlides(newSlides) {
      const incoming = Array.isArray(newSlides) ? newSlides.filter(Boolean) : [];
      if (!incoming.length) return;
      const nextSignature = slidesSignature(incoming);
      if (nextSignature === currentSignature) return;
      const prevStructural = slidesStructuralSignature(list);
      const nextStructural = slidesStructuralSignature(incoming);
      const prevId = list[active]?.id;
      currentSignature = nextSignature;
      list.splice(0, list.length, ...incoming);

      if (nextStructural === prevStructural) {
        patchTrackContent(track, list);
        return;
      }

      let nextIdx = active;
      if (prevId) {
        const found = list.findIndex((s) => s.id === prevId);
        if (found >= 0) nextIdx = found;
      }
      if (nextIdx >= list.length) nextIdx = Math.max(0, list.length - 1);

      track.innerHTML = buildTrackHtml(list);
      bindBannerClicks();
      refreshDots(list.length, nextIdx);
      active = nextIdx;
      goToLogicalIndex(nextIdx, false, false);
    }

    function updateSlides(newSlides) {
      const incoming = Array.isArray(newSlides) ? newSlides.filter(Boolean) : [];
      if (!incoming.length) return;
      if (phase === "dragging" || phase === "snapping") {
        queuedSlides = incoming;
        return;
      }
      applySlides(incoming);
    }

    goToLogicalIndex(0, false, false);
    if (hasLoop()) jumpToPhysicalIndex(1);

    function teardown() {
      stopProgress();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (viewportObserver) viewportObserver.disconnect();
      track.removeEventListener("pointerdown", onPointerDown, { capture: true });
      track.removeEventListener("pointermove", onPointerMove, { capture: true });
      track.removeEventListener("pointerup", onPointerUp, { capture: true });
      track.removeEventListener("pointercancel", onPointerUp, { capture: true });
      track.removeEventListener("dragstart", onDragNativeStart, { capture: true });
    }

    const inst = {
      root,
      track,
      dotsContainer,
      teardown,
      pauseAutoplay,
      resumeAutoplay,
      updateSlides,
      getActiveIndex: () => active,
      getPhase: () => phase,
    };
    instances.set(el, inst);
    el._insightCarousel = inst;
    return inst;
  }

  function destroy(container) {
    const el = typeof container === "string" ? document.getElementById(container) : container;
    if (!el) return;
    const inst = instances.get(el) || el._insightCarousel;
    if (inst) {
      if (typeof inst.teardown === "function") inst.teardown();
      if (inst.dotsContainer) {
        inst.dotsContainer.innerHTML = "";
        inst.dotsContainer.style.display = "";
      }
      instances.delete(el);
      delete el._insightCarousel;
    }
    el.innerHTML = "";
  }

  function updateSlides(container, slides) {
    const el = typeof container === "string" ? document.getElementById(container) : container;
    if (!el) return false;
    const mount = el.classList.contains("insight-carousel-mount") ? el : el.querySelector(".insight-carousel-mount") || el;
    const inst = instances.get(mount) || mount._insightCarousel;
    if (inst && typeof inst.updateSlides === "function") {
      inst.updateSlides(slides);
      return true;
    }
    return false;
  }

  global.InsightCarousel = { mount, destroy, updateSlides };
})(window);
