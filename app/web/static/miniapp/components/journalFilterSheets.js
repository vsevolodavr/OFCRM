(function initJournalFilterSheets(global) {
  const POPOVER_ID = "journal-filter-popover";
  const SUB_POPOVER_ID = "journal-filter-subpopover";
  const TWIN_LEFT_ID = "journal-filter-twin-left";
  const TWIN_RIGHT_ID = "journal-filter-twin-right";

  function escapeHtml(s) {
    if (typeof global.escapeHtml === "function") return global.escapeHtml(s);
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function emptySet() {
    return new Set();
  }

  function createJournalFilterState() {
    return {
      types: emptySet(),
      models: emptySet(),
      operators: emptySet(),
      requisites: emptySet(),
      kpiSubtypes: emptySet(),
    };
  }

  function cloneState(state) {
    return {
      types: new Set(state.types || []),
      models: new Set(state.models || []),
      operators: new Set(state.operators || []),
      requisites: new Set(state.requisites || []),
      kpiSubtypes: new Set(state.kpiSubtypes || []),
    };
  }

  function setForDimension(state, dimension) {
    if (dimension === "type") return state.types;
    if (dimension === "model") return state.models;
    if (dimension === "operator") return state.operators;
    if (dimension === "requisite") return state.requisites;
    if (dimension === "kpiSubtype") {
      if (!state.kpiSubtypes) state.kpiSubtypes = emptySet();
      return state.kpiSubtypes;
    }
    return emptySet();
  }

  function journalRowRequisiteId(row) {
    const req = row && row.requisite;
    if (req && req.id) return String(req.id);
    return "";
  }

  function journalRowKpiSubtypeId(row) {
    return String((row && (row.subtypeId || row.subtype)) || "").trim();
  }

  function matchesSet(value, selected) {
    if (!selected || !selected.size) return true;
    return selected.has(String(value || ""));
  }

  function matchesKpiSubtypeFilter(row, selected, subtypeOf) {
    if (!selected || !selected.size) return true;
    if (journalEntryBaseType(row) !== "kpi") return true;
    const id = subtypeOf ? subtypeOf(row) : journalRowKpiSubtypeId(row);
    return selected.has(String(id || ""));
  }

  function journalEntryBaseType(row) {
    if (row.kind === "split") return "split";
    if (row.kind === "cancel") return "cancel";
    if (row.kind === "kpi_info" || row.typeId === "kpi") return "kpi";
    if (row.typeId === "alt") return "alt";
    if (row.typeId === "standard") return "standard";
    return row.typeId || "standard";
  }

  function rowMatchesJournalTypeFilter(row, selectedTypes) {
    if (!selectedTypes || !selectedTypes.size) return true;
    const baseType = journalEntryBaseType(row);
    const isLate = !!row.isLateIncome;
    for (const id of selectedTypes) {
      const t = String(id);
      if (t === "late") {
        if (isLate) return true;
        continue;
      }
      // Spec item 2: "standard" = default platform (OnlyFans), "platform:<name>" = other platforms.
      if (baseType === "standard" && typeof global.platformNameForModel === "function" && (t === "standard" || t.indexOf("platform:") === 0)) {
        const name = global.platformNameForModel(row.modelId || row.model || "");
        const first = ((typeof global.platformsList === "function" ? global.platformsList()[0] : null) || {}).name || "OnlyFans";
        if (t === "standard" ? name === first : name === t.slice(9)) return true;
        continue;
      }
      if (t === baseType) return true;
    }
    return false;
  }

  function applyJournalFilters(rows, state, getters) {
    const g = getters || {};
    const modelOf = g.modelOf || ((row) => row.model || "");
    const operatorOf = g.operatorOf || ((row) => row.operatorId || "");
    const requisiteOf = g.requisiteOf || journalRowRequisiteId;
    return (rows || []).filter((row) => {
      return (
        rowMatchesJournalTypeFilter(row, state.types)
        && matchesSet(modelOf(row), state.models)
        && matchesSet(operatorOf(row), state.operators)
        && matchesSet(requisiteOf(row), state.requisites)
        && matchesKpiSubtypeFilter(row, state.kpiSubtypes, g.kpiSubtypeOf)
      );
    });
  }

  function chipLabel(dimension, state, labels) {
    const selected = setForDimension(state, dimension);
    if (!selected.size) return labels.all || "Все";
    if (selected.size === 1) {
      const id = [...selected][0];
      return (labels.map && labels.map[id]) || id;
    }
    return `${selected.size} выбрано`;
  }

  function hasAnySelection(state) {
    return !!(state.types?.size || state.models?.size || state.operators?.size || state.requisites?.size || state.kpiSubtypes?.size);
  }

  function closeJournalFilterTwinPopovers() {
    [TWIN_LEFT_ID, TWIN_RIGHT_ID].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    global.__journalFilterTwinCtx = null;
  }

  function closeJournalFilterSubPopover() {
    const sub = document.getElementById(SUB_POPOVER_ID);
    if (sub) sub.remove();
    global.__journalFilterSubPopoverCtx = null;
  }

  function closeJournalFilterPopover() {
    closeJournalFilterTwinPopovers();
    closeJournalFilterSubPopover();
    const pop = document.getElementById(POPOVER_ID);
    if (pop) pop.remove();
    if (global.__journalFilterOutsideHandler) {
      document.removeEventListener("click", global.__journalFilterOutsideHandler, false);
      global.__journalFilterOutsideHandler = null;
    }
    global.__journalFilterPopoverCtx = null;
  }

  function muteOutsideClose(ms) {
    global.__journalFilterOutsideMuteUntil = Date.now() + (ms || 300);
  }

  function positionPopover(pop, anchorBtn) {
    const rect = anchorBtn.getBoundingClientRect();
    const margin = 8;
    const width = Math.min(280, Math.max(200, rect.width));
    pop.style.width = `${width}px`;
    let top = rect.bottom + 6;
    let left = rect.left;
    pop.style.visibility = "hidden";
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
    document.body.appendChild(pop);
    const popRect = pop.getBoundingClientRect();
    if (left + popRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popRect.width - margin);
    }
    if (top + popRect.height > window.innerHeight - margin) {
      const above = rect.top - popRect.height - 6;
      if (above >= margin) top = above;
    }
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
    pop.style.visibility = "visible";
  }

  function positionSubPopover(subPop, rowWrap, parentPop) {
    const margin = 8;
    const gap = 6;
    const rowRect = rowWrap.getBoundingClientRect();
    const parentRect = parentPop.getBoundingClientRect();
    subPop.style.width = `${Math.min(280, Math.max(220, parentRect.width))}px`;
    subPop.style.visibility = "hidden";
    document.body.appendChild(subPop);
    const subRect = subPop.getBoundingClientRect();
    let left = parentRect.right + gap;
    let top = rowRect.top;
    if (left + subRect.width > window.innerWidth - margin) {
      left = Math.max(margin, parentRect.left - gap - subRect.width);
    }
    if (top + subRect.height > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - subRect.height - margin);
    }
    subPop.style.top = `${top}px`;
    subPop.style.left = `${left}px`;
    subPop.style.visibility = "visible";
  }

  function bindOutsideClose(anchorBtn) {
    muteOutsideClose(320);
    if (global.__journalFilterOutsideHandler) {
      document.removeEventListener("click", global.__journalFilterOutsideHandler, false);
      global.__journalFilterOutsideHandler = null;
    }
    setTimeout(() => {
      global.__journalFilterOutsideHandler = (e) => {
        if (Date.now() < (global.__journalFilterOutsideMuteUntil || 0)) return;
        const pop = document.getElementById(POPOVER_ID);
        const subPop = document.getElementById(SUB_POPOVER_ID);
        const twinL = document.getElementById(TWIN_LEFT_ID);
        const twinR = document.getElementById(TWIN_RIGHT_ID);
        if (!pop && !subPop && !twinL && !twinR) return;
        const anchor = global.__journalFilterPopoverCtx?.anchorBtn
          || global.__journalFilterTwinCtx?.anchorBtn;
        if (pop && pop.contains(e.target)) return;
        if (subPop && subPop.contains(e.target)) return;
        if (twinL && twinL.contains(e.target)) return;
        if (twinR && twinR.contains(e.target)) return;
        if (anchor && (anchor === e.target || anchor.contains(e.target))) return;
        closeJournalFilterPopover();
      };
      document.addEventListener("click", global.__journalFilterOutsideHandler, false);
    }, 30);
  }

  function nestedConfigForItem(ctx, typeKey) {
    const nested = ctx.options && ctx.options.nested;
    if (!nested || !nested[typeKey]) return null;
    const cfg = nested[typeKey];
    const resolve = ctx.options.resolveNestedItems;
    let items = cfg.items || [];
    if (typeof resolve === "function") {
      items = resolve(typeKey) || [];
    }
    return {
      typeKey: String(typeKey),
      title: cfg.title || "Фильтр",
      dimension: cfg.dimension || "requisite",
      items: Array.isArray(items) ? items : [],
    };
  }

  function renderSubPopoverContent(parentCtx, nested) {
    const dim = nested.dimension || "requisite";
    const selected = setForDimension(parentCtx.state, dim);
    const rows = nested.items.map(([id, label], idx) => {
      const checked = selected.has(String(id));
      return `<button type="button" class="jf-popover-row" data-jf-sub-toggle-idx="${idx}">
        <span class="jf-popover-check${checked ? " is-on" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span>
        <span class="jf-popover-label">${escapeHtml(label)}</span>
      </button>`;
    }).join("");
    return `<div class="jf-popover-title">${escapeHtml(nested.title)}</div>
      <div class="jf-popover-list">${rows || `<div class="jf-popover-empty">${escapeHtml(nested.emptyText || "Нет вариантов")}</div>`}</div>
      <div class="jf-popover-foot">
        <button type="button" class="jf-popover-foot-btn" data-jf-sub-action="clear">Сбросить</button>
        <button type="button" class="jf-popover-foot-btn jf-popover-foot-btn--primary" data-jf-sub-action="done">Готово</button>
      </div>`;
  }

  function bindSubPopoverInteractions(subPop, parentCtx, nested) {
    subPop.addEventListener("click", (e) => {
      e.stopPropagation();
      const row = e.target.closest("[data-jf-sub-toggle-idx]");
      if (row) {
        const idx = parseInt(row.getAttribute("data-jf-sub-toggle-idx"), 10);
        if (!Number.isNaN(idx)) _toggleSubPopoverItem(parentCtx, nested, idx);
        return;
      }
      const actionBtn = e.target.closest("[data-jf-sub-action]");
      if (!actionBtn) return;
      const action = actionBtn.getAttribute("data-jf-sub-action");
      if (action === "clear") _clearSubPopoverDimension(parentCtx, nested);
      if (action === "done") closeJournalFilterSubPopover();
    });
  }

  function refreshSubPopoverUi(parentCtx, nested) {
    const subPop = document.getElementById(SUB_POPOVER_ID);
    if (!subPop || !nested) return;
    subPop.innerHTML = renderSubPopoverContent(parentCtx, nested);
  }

  function _toggleSubPopoverItem(parentCtx, nested, idx) {
    const item = nested.items[idx];
    if (!item) return;
    const sid = String(item[0]);
    const set = setForDimension(parentCtx.state, nested.dimension);
    if (set.has(sid)) set.delete(sid);
    else {
      set.add(sid);
      if (nested.typeKey && parentCtx.state.types) parentCtx.state.types.add(nested.typeKey);
    }
    muteOutsideClose(200);
    refreshSubPopoverUi(parentCtx, nested);
    refreshPopoverUi();
    notifyChange(parentCtx);
  }

  function _clearSubPopoverDimension(parentCtx, nested) {
    setForDimension(parentCtx.state, nested.dimension).clear();
    muteOutsideClose(200);
    refreshSubPopoverUi(parentCtx, nested);
    refreshPopoverUi();
    notifyChange(parentCtx);
  }

  function openJournalFilterSubPopover(parentCtx, typeKey, rowWrap) {
    const nested = nestedConfigForItem(parentCtx, typeKey);
    if (!nested || !nested.items.length) return;
    const existing = document.getElementById(SUB_POPOVER_ID);
    const same =
      global.__journalFilterSubPopoverCtx?.typeKey === typeKey
      && global.__journalFilterSubPopoverCtx?.parentCtx === parentCtx;
    if (existing && same) {
      closeJournalFilterSubPopover();
      return;
    }
    closeJournalFilterSubPopover();
    const parentPop = document.getElementById(POPOVER_ID);
    if (!parentPop || !rowWrap) return;
    muteOutsideClose(320);
    const subCtx = { parentCtx, nested, typeKey, rowWrap };
    global.__journalFilterSubPopoverCtx = subCtx;
    const subPop = document.createElement("div");
    subPop.id = SUB_POPOVER_ID;
    subPop.className = "jf-popover jf-popover-sub";
    subPop.innerHTML = renderSubPopoverContent(parentCtx, nested);
    bindSubPopoverInteractions(subPop, parentCtx, nested);
    positionSubPopover(subPop, rowWrap, parentPop);
  }

  function renderPopoverRows(ctx) {
    const { dimension, options, state } = ctx;
    const title = options && options.title ? options.title : "Фильтр";
    const list = options && options.items ? options.items : [];
    const selected = setForDimension(state, dimension);
    const nestedMap = (options && options.nested) || {};
    const rows = list.map(([id, label], idx) => {
      const checked = selected.has(String(id));
      const typeKey = String(id);
      const nestedCfg = nestedMap[typeKey];
      const hasNested = !!nestedCfg;
      const nestedSet = hasNested ? setForDimension(state, nestedCfg.dimension || "requisite") : null;
      const nestedCount = nestedSet && nestedSet.size ? nestedSet.size : 0;
      const nestedTitle = (nestedCfg && nestedCfg.title) || "Подтипы";
      if (hasNested) {
        return `<div class="jf-popover-row-wrap${checked ? " is-checked" : ""}" data-jf-row-idx="${idx}">
          <button type="button" class="jf-popover-row jf-popover-row-main" data-jf-toggle-idx="${idx}">
            <span class="jf-popover-check${checked ? " is-on" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span>
            <span class="jf-popover-label">${escapeHtml(label)}</span>
          </button>
          <button type="button" class="jf-popover-row-chevron${nestedCount ? " has-badge" : ""}" data-jf-nested-key="${escapeHtml(typeKey)}" data-jf-row-idx="${idx}" aria-label="${escapeHtml(nestedTitle)}" title="${escapeHtml(nestedTitle)}">
            ${nestedCount ? `<span class="jf-popover-chevron-badge">${nestedCount}</span>` : ""}›
          </button>
        </div>`;
      }
      return `<button type="button" class="jf-popover-row" data-jf-toggle-idx="${idx}">
        <span class="jf-popover-check${checked ? " is-on" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span>
        <span class="jf-popover-label">${escapeHtml(label)}</span>
      </button>`;
    }).join("");
    const footer = options && options.listFooter;
    let footerRow = "";
    if (footer && footer.nestedKey) {
      let footerBadge = 0;
      if (typeof options.resolveNestedItems === "function") {
        const nestedItems = options.resolveNestedItems(footer.nestedKey) || [];
        footerBadge = nestedItems.filter(([id]) => selected.has(String(id))).length;
      }
      footerRow = `<div class="jf-popover-row-wrap jf-popover-row-wrap--footer">
        <div class="jf-popover-row jf-popover-row-static">
          <span class="jf-popover-label">${escapeHtml(footer.label || "Ещё")}</span>
        </div>
        <button type="button" class="jf-popover-row-chevron${footerBadge ? " has-badge" : ""}" data-jf-nested-key="${escapeHtml(String(footer.nestedKey))}" aria-label="${escapeHtml(footer.label || "")}" title="${escapeHtml(footer.label || "")}">
          ${footerBadge ? `<span class="jf-popover-chevron-badge">${footerBadge}</span>` : ""}›
        </button>
      </div>`;
    }
    return `<div class="jf-popover-title">${escapeHtml(title)}</div>
      <div class="jf-popover-list">${rows || ""}${footerRow || ""}${!rows && !footerRow ? `<div class="jf-popover-empty">Нет вариантов</div>` : ""}</div>
      <div class="jf-popover-foot">
        <button type="button" class="jf-popover-foot-btn" data-jf-action="clear">Сбросить</button>
        <button type="button" class="jf-popover-foot-btn jf-popover-foot-btn--primary" data-jf-action="done">Готово</button>
      </div>`;
  }

  function bindPopoverInteractions(pop) {
    pop.addEventListener("click", (e) => {
      e.stopPropagation();
      const chev = e.target.closest("[data-jf-nested-key]");
      if (chev) {
        const ctx = global.__journalFilterPopoverCtx;
        if (!ctx) return;
        const typeKey = chev.getAttribute("data-jf-nested-key");
        const rowWrap = chev.closest(".jf-popover-row-wrap");
        openJournalFilterSubPopover(ctx, typeKey, rowWrap);
        return;
      }
      const row = e.target.closest("[data-jf-toggle-idx]");
      if (row) {
        const idx = parseInt(row.getAttribute("data-jf-toggle-idx"), 10);
        if (!Number.isNaN(idx)) _togglePopoverItem(idx);
        return;
      }
      const actionBtn = e.target.closest("[data-jf-action]");
      if (!actionBtn) return;
      const action = actionBtn.getAttribute("data-jf-action");
      if (action === "clear") _clearPopoverDimension();
      if (action === "done") {
        closeJournalFilterPopover();
      }
    });
  }

  function refreshPopoverUi() {
    const ctx = global.__journalFilterPopoverCtx;
    const pop = document.getElementById(POPOVER_ID);
    if (!ctx || !pop) return;
    pop.innerHTML = renderPopoverRows(ctx);
    const subCtx = global.__journalFilterSubPopoverCtx;
    if (subCtx && subCtx.parentCtx === ctx) {
      subCtx.nested = nestedConfigForItem(ctx, subCtx.typeKey);
      const rowWrap = pop.querySelector(`[data-jf-nested-key="${subCtx.typeKey}"]`)?.closest(".jf-popover-row-wrap");
      if (rowWrap) subCtx.rowWrap = rowWrap;
      const subPop = document.getElementById(SUB_POPOVER_ID);
      if (subPop && subCtx.nested && subCtx.rowWrap) {
        subPop.innerHTML = renderSubPopoverContent(ctx, subCtx.nested);
        positionSubPopover(subPop, subCtx.rowWrap, pop);
      }
    }
  }

  function notifyChange(ctx) {
    if (typeof ctx.onChange === "function") ctx.onChange(cloneState(ctx.state));
  }

  function _togglePopoverItem(idx) {
    const ctx = global.__journalFilterPopoverCtx;
    if (!ctx) return;
    const list = ctx.options && ctx.options.items ? ctx.options.items : [];
    const item = list[idx];
    if (!item) return;
    const sid = String(item[0]);
    const set = setForDimension(ctx.state, ctx.dimension);
    if (set.has(sid)) {
      set.delete(sid);
      if (sid === "alt" && ctx.state.requisites) ctx.state.requisites.clear();
      if (sid === "kpi" && ctx.state.kpiSubtypes) ctx.state.kpiSubtypes.clear();
    } else set.add(sid);
    muteOutsideClose(200);
    refreshPopoverUi();
    notifyChange(ctx);
  }

  function _clearPopoverDimension() {
    const ctx = global.__journalFilterPopoverCtx;
    if (!ctx) return;
    setForDimension(ctx.state, ctx.dimension).clear();
    if (ctx.dimension === "type") {
      if (ctx.state.requisites) ctx.state.requisites.clear();
      if (ctx.state.kpiSubtypes) ctx.state.kpiSubtypes.clear();
    }
    closeJournalFilterSubPopover();
    muteOutsideClose(200);
    refreshPopoverUi();
    notifyChange(ctx);
  }

  function renderTwinSelectList(items, selectedId) {
    return (items || []).map(([id, label]) => {
      const sid = String(id);
      const on = String(selectedId) === sid;
      return `<button type="button" class="jf-popover-row jf-popover-row--compact" data-twin-pick-id="${escapeHtml(sid)}">
        <span class="jf-popover-check${on ? " is-on" : ""}" aria-hidden="true">${on ? "✓" : ""}</span>
        <span class="jf-popover-label">${escapeHtml(label)}</span>
      </button>`;
    }).join("") || `<div class="jf-popover-empty">Нет операторов</div>`;
  }

  function positionTwinPopovers(leftPop, rightPop, anchorBtn) {
    const margin = 8;
    const gap = 6;
    const rect = anchorBtn.getBoundingClientRect();
    const maxW = Math.min(300, Math.max(130, (window.innerWidth - margin * 2 - gap) / 2));
    leftPop.style.width = `${maxW}px`;
    rightPop.style.width = `${maxW}px`;
    leftPop.style.visibility = "hidden";
    rightPop.style.visibility = "hidden";
    document.body.appendChild(leftPop);
    document.body.appendChild(rightPop);
    let top = rect.bottom + 6;
    const lh = leftPop.getBoundingClientRect().height;
    const rh = rightPop.getBoundingClientRect().height;
    const maxH = Math.max(lh, rh);
    if (top + maxH > window.innerHeight - margin) {
      const above = rect.top - maxH - 6;
      if (above >= margin) top = above;
    }
    let left = rect.left;
    if (left + maxW * 2 + gap > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - margin - maxW * 2 - gap);
    }
    leftPop.style.top = `${top}px`;
    leftPop.style.left = `${left}px`;
    rightPop.style.top = `${top}px`;
    rightPop.style.left = `${left + maxW + gap}px`;
    leftPop.style.visibility = "visible";
    rightPop.style.visibility = "visible";
  }

  function showJournalTwinSelectPopovers(anchorBtn, config) {
    const btn = anchorBtn && anchorBtn.nodeType === 1 ? anchorBtn : null;
    if (!btn || !config) return;
    muteOutsideClose(320);
    const existing = global.__journalFilterTwinCtx;
    if (existing && existing.anchorBtn === btn) {
      closeJournalFilterPopover();
      return;
    }
    closeJournalFilterPopover();
    const ctx = {
      anchorBtn: btn,
      left: config.left || {},
      right: config.right || {},
      selectedId: config.selectedId,
      onPick: typeof config.onPick === "function" ? config.onPick : null,
    };
    global.__journalFilterTwinCtx = ctx;
    const leftPop = document.createElement("div");
    leftPop.id = TWIN_LEFT_ID;
    leftPop.className = "jf-popover jf-popover-twin";
    leftPop.innerHTML = `<div class="jf-popover-title">${escapeHtml(ctx.left.title || "Активные")}</div>
      <div class="jf-popover-list">${renderTwinSelectList(ctx.left.items, ctx.selectedId)}</div>`;
    const rightPop = document.createElement("div");
    rightPop.id = TWIN_RIGHT_ID;
    rightPop.className = "jf-popover jf-popover-twin";
    rightPop.innerHTML = `<div class="jf-popover-title">${escapeHtml(ctx.right.title || "Удалённые")}</div>
      <div class="jf-popover-list">${renderTwinSelectList(ctx.right.items, ctx.selectedId)}</div>`;
    const onTwinClick = (e) => {
      e.stopPropagation();
      const row = e.target.closest("[data-twin-pick-id]");
      if (!row) return;
      const id = row.getAttribute("data-twin-pick-id");
      if (ctx.onPick) ctx.onPick(id);
      closeJournalFilterPopover();
    };
    leftPop.addEventListener("click", onTwinClick);
    rightPop.addEventListener("click", onTwinClick);
    positionTwinPopovers(leftPop, rightPop, btn);
    bindOutsideClose(btn);
  }

  function showJournalSingleSelectPopover(anchorBtn, options) {
    const btn = anchorBtn && anchorBtn.nodeType === 1 ? anchorBtn : null;
    if (!btn) return;
    const opts = options || {};
    muteOutsideClose(320);
    const existing = document.getElementById(POPOVER_ID);
    if (existing && global.__journalFilterPopoverCtx?.anchorBtn === btn && global.__journalFilterPopoverCtx?.mode === "single") {
      closeJournalFilterPopover();
      return;
    }
    closeJournalFilterPopover();
    const selectedId = opts.selectedId != null ? String(opts.selectedId) : "";
    const items = Array.isArray(opts.items) ? opts.items : [];
    const rows = items.map(([id, label]) => {
      const sid = String(id);
      const on = selectedId === sid;
      return `<button type="button" class="jf-popover-row jf-popover-row--pick${on ? " is-selected" : ""}" data-single-pick-id="${escapeHtml(sid)}">
        <span class="jf-popover-label">${escapeHtml(label)}</span>
        ${on ? `<span class="jf-popover-pick-mark" aria-hidden="true">✓</span>` : ""}
      </button>`;
    }).join("");
    const ctx = {
      mode: "single",
      anchorBtn: btn,
      onPick: typeof opts.onPick === "function" ? opts.onPick : null,
    };
    global.__journalFilterPopoverCtx = ctx;
    const pop = document.createElement("div");
    pop.id = POPOVER_ID;
    pop.className = "jf-popover jf-popover-pick";
    pop.innerHTML = `<div class="jf-popover-title">${escapeHtml(opts.title || "Выбор")}</div>
      <div class="jf-popover-list">${rows || `<div class="jf-popover-empty">Нет операторов</div>`}</div>
      <div class="jf-popover-foot">
        <button type="button" class="jf-popover-foot-btn jf-popover-foot-btn--primary" data-jf-action="done">Закрыть</button>
      </div>`;
    pop.addEventListener("click", (e) => {
      e.stopPropagation();
      const row = e.target.closest("[data-single-pick-id]");
      if (row) {
        const id = row.getAttribute("data-single-pick-id");
        if (ctx.onPick) ctx.onPick(id);
        closeJournalFilterPopover();
        return;
      }
      if (e.target.closest('[data-jf-action="done"]')) closeJournalFilterPopover();
    });
    positionPopover(pop, btn);
    bindOutsideClose(btn);
  }

  function showJournalFilterPopover(dimension, options, state, onChange, anchorBtn) {
    const btn = anchorBtn && anchorBtn.nodeType === 1 ? anchorBtn : null;
    if (!btn) return;
    muteOutsideClose(320);
    const existing = document.getElementById(POPOVER_ID);
    if (existing && global.__journalFilterPopoverCtx?.anchorBtn === btn) {
      closeJournalFilterPopover();
      return;
    }
    closeJournalFilterPopover();
    const ctx = {
      dimension,
      options: options || {},
      state: cloneState(state),
      onChange,
      anchorBtn: btn,
    };
    global.__journalFilterPopoverCtx = ctx;
    const pop = document.createElement("div");
    pop.id = POPOVER_ID;
    pop.className = "jf-popover";
    pop.innerHTML = renderPopoverRows(ctx);
    bindPopoverInteractions(pop);
    positionPopover(pop, btn);
    bindOutsideClose(btn);
  }

  function showJournalFilterSheet(dimension, options, state, onApply, anchorBtn) {
    const onChange = typeof onApply === "function" ? (draft) => onApply(draft) : null;
    showJournalFilterPopover(dimension, options, state, onChange, anchorBtn);
  }

  function renderFilterBar(state, dimensions, handlers) {
    const cols = Math.max(1, dimensions.length);
    const resetHtml = hasAnySelection(state) && handlers.reset
      ? `<button type="button" class="jf-filter-reset" onclick="${handlers.reset}">Сбросить фильтры</button>`
      : "";
    return `<div class="jf-filter-bar" style="display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:8px;margin-top:8px">
      ${dimensions.map((dim) => {
        const label = chipLabel(dim.id, state, dim);
        const openCode = typeof handlers.open === "function" ? handlers.open(dim) : "";
        return `<button type="button" class="jf-filter-btn" data-jf-dim="${escapeHtml(dim.id)}" onclick="${openCode}"
          title="Фильтр (несколько галочек)">
          <span class="jf-filter-btn-mark">☑</span>
          <span class="jf-filter-btn-label">${escapeHtml(label)}</span>
          <span class="jf-filter-btn-caret">▾</span>
        </button>`;
      }).join("")}
    </div>${resetHtml}`;
  }

  function adminJournalTypeOf(row) {
    return journalEntryBaseType(row);
  }

  if (typeof global.escapeHtml !== "function") {
    global.escapeHtml = escapeHtml;
  }

  global.JournalFilterSheets = {
    createJournalFilterState,
    cloneState,
    applyJournalFilters,
    renderFilterBar,
    showJournalFilterPopover,
    showJournalFilterSheet,
    showJournalSingleSelectPopover,
    showJournalTwinSelectPopovers,
    closeJournalFilterPopover,
    closeJournalFilterSubPopover,
    hasAnySelection,
    rowMatchesJournalTypeFilter,
    journalEntryBaseType,
    journalRowRequisiteId,
    journalRowKpiSubtypeId,
    adminJournalTypeOf,
    chipLabel,
    _togglePopoverItem,
    _clearPopoverDimension,
  };
})(window);
