/* Stable vertical reorder for team cards. */
(function initTeamCardsReorder(global) {
  if (global.TeamCardsReorder) return;

  const mounted = new WeakMap();
  let activeDrag = null;

  const DROP_MS = 160;
  const DROP_EASE = "cubic-bezier(.2,.8,.2,1)";

  function cleanupRoot(root) {
    const state = mounted.get(root);
    if (!state) return;
    state.items.forEach((item) => {
      item.el.removeEventListener("pointerdown", item.onDown);
    });
    mounted.delete(root);
  }

  function clearItemMotion(el) {
    el.style.transition = "";
    el.style.transform = "";
    el.style.position = "";
    el.style.left = "";
    el.style.top = "";
    el.style.width = "";
    el.style.height = "";
    el.style.pointerEvents = "";
  }

  function unbindDocumentDrag() {
    if (!activeDrag) return;
    document.removeEventListener("pointermove", activeDrag.onMove);
    document.removeEventListener("pointerup", activeDrag.onUp);
    document.removeEventListener("pointercancel", activeDrag.onUp);
    if (activeDrag.placeholder) activeDrag.placeholder.remove();
    if (activeDrag.item) {
      activeDrag.item.classList.remove("is-dragging");
      clearItemMotion(activeDrag.item);
    }
    if (activeDrag.root) {
      activeDrag.root.classList.remove("is-dragging");
      getItems(activeDrag.root).forEach(clearItemMotion);
    }
    activeDrag = null;
  }

  function unmountAll() {
    unbindDocumentDrag();
    document.querySelectorAll(".teams-reorder-list.is-active").forEach((root) => cleanupRoot(root));
  }

  function getItems(root) {
    return [...root.querySelectorAll(".teams-reorder-item")];
  }

  function readOrder(root) {
    return getItems(root).map((el) => String(el.dataset.teamId || ""));
  }

  function isInteractiveTarget(target) {
    return !!(target && target.closest && target.closest("button, a, input, select, textarea, label"));
  }

  function snapshotItems(root, dragItem, placeholder) {
    const map = new Map();
    [...root.children].forEach((el) => {
      if (el === dragItem || el === placeholder) return;
      if (!(el.classList && el.classList.contains("teams-reorder-item"))) return;
      map.set(el, el.getBoundingClientRect().top);
    });
    return map;
  }

  function animateShift(root, before, dragItem, placeholder) {
    [...root.children].forEach((el) => {
      if (el === dragItem || el === placeholder) return;
      const oldTop = before.get(el);
      if (oldTop == null) return;
      const newTop = el.getBoundingClientRect().top;
      const dy = oldTop - newTop;
      if (Math.abs(dy) < 1) return;

      el.style.transition = "none";
      el.style.transform = `translateY(${dy}px)`;
      void el.offsetHeight;
      el.style.transition = `transform ${DROP_MS}ms ${DROP_EASE}`;
      el.style.transform = "";
      window.setTimeout(() => {
        if (!el.classList.contains("is-dragging")) clearItemMotion(el);
      }, DROP_MS + 30);
    });
  }

  function findInsertBefore(root, dragItem, clientY) {
    const nodes = [...root.children];
    for (const item of nodes) {
      if (item === dragItem) continue;
      if (item.classList && item.classList.contains("teams-reorder-placeholder")) continue;
      if (!(item.classList && item.classList.contains("teams-reorder-item"))) continue;
      const rect = item.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return item;
    }
    return null;
  }

  function movePlaceholder(root, dragItem, placeholder, clientY) {
    const insertBefore = findInsertBefore(root, dragItem, clientY);
    const before = snapshotItems(root, dragItem, placeholder);
    let moved = false;

    if (insertBefore) {
      if (placeholder.nextElementSibling !== insertBefore) {
        root.insertBefore(placeholder, insertBefore);
        moved = true;
      }
    } else if (placeholder !== root.lastElementChild) {
      root.appendChild(placeholder);
      moved = true;
    }
    if (moved) animateShift(root, before, dragItem, placeholder);
  }

  function clamp(value, min, max) {
    if (max < min) return min;
    return Math.max(min, Math.min(max, value));
  }

  function updateDragVisual(drag, clientY) {
    const { item, root, grabOffsetY, itemHeight } = drag;
    const rootRect = root.getBoundingClientRect();
    const top = clamp(clientY - grabOffsetY, rootRect.top, rootRect.bottom - itemHeight);
    item.style.top = `${top}px`;
  }

  function mount(root, opts) {
    if (!root) return;
    cleanupRoot(root);
    const options = opts || {};

    const items = getItems(root).map((item) => {
      const onDown = (e) => startDrag(e, root, item, options);
      item.addEventListener("pointerdown", onDown);
      return { el: item, onDown };
    });

    mounted.set(root, { items, options });
  }

  function startDrag(e, root, item, options) {
    if (options.disabled) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (isInteractiveTarget(e.target)) return;
    if (activeDrag) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = item.getBoundingClientRect();
    const placeholder = document.createElement("div");
    placeholder.className = "teams-reorder-placeholder";
    placeholder.style.height = `${rect.height}px`;
    root.insertBefore(placeholder, item);

    item.classList.add("is-dragging");
    root.classList.add("is-dragging");
    item.style.position = "fixed";
    item.style.left = `${rect.left}px`;
    item.style.top = `${rect.top}px`;
    item.style.width = `${rect.width}px`;
    item.style.height = `${rect.height}px`;
    item.style.pointerEvents = "none";
    item.style.transition = "none";

    const drag = {
      root,
      item,
      placeholder,
      options,
      pointerId: e.pointerId,
      grabOffsetY: e.clientY - rect.top,
      itemHeight: rect.height,
      startOrder: readOrder(root),
      onMove: (ev) => {
        if (ev.pointerId !== drag.pointerId) return;
        ev.preventDefault();
        movePlaceholder(root, item, placeholder, ev.clientY);
        updateDragVisual(drag, ev.clientY);
      },
      onUp: (ev) => endDrag(ev, drag),
    };

    activeDrag = drag;

    document.addEventListener("pointermove", drag.onMove, { passive: false });
    document.addEventListener("pointerup", drag.onUp);
    document.addEventListener("pointercancel", drag.onUp);

    try { item.setPointerCapture(e.pointerId); } catch (_) {}
  }

  async function endDrag(e, drag) {
    if (!drag || e.pointerId !== drag.pointerId) return;

    const { root, item, placeholder, options, startOrder } = drag;
    document.removeEventListener("pointermove", drag.onMove);
    document.removeEventListener("pointerup", drag.onUp);
    document.removeEventListener("pointercancel", drag.onUp);
    activeDrag = null;

    const targetRect = placeholder.getBoundingClientRect();
    item.classList.remove("is-dragging");
    root.classList.remove("is-dragging");
    item.style.transition = `top ${DROP_MS}ms ${DROP_EASE}`;
    item.style.top = `${targetRect.top}px`;

    const settle = () => {
      root.insertBefore(item, placeholder);
      placeholder.remove();
      clearItemMotion(item);
      item.removeEventListener("transitionend", settle);
    };
    item.addEventListener("transitionend", settle);
    setTimeout(settle, DROP_MS + 40);

    try { item.releasePointerCapture(e.pointerId); } catch (_) {}

    const nextOrder = [...root.children]
      .filter((el) => el !== item)
      .filter((el) => el.classList && (el === placeholder || el.classList.contains("teams-reorder-item")))
      .map((el) => el === placeholder ? String(item.dataset.teamId || "") : String(el.dataset.teamId || ""))
      .filter(Boolean);
    const changed = nextOrder.join("|") !== startOrder.join("|");
    if (!changed || typeof options.onReorder !== "function") return;

    root.classList.add("is-saving");
    try {
      await options.onReorder(nextOrder, root);
    } finally {
      root.classList.remove("is-saving");
    }
  }

  global.TeamCardsReorder = {
    mount,
    unmountAll,
  };
})(window);
