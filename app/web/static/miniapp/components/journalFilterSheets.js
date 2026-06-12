(function initJournalFilterSheets(global) {
  const POPOVER_ID = "journal-filter-popover";

  function escapeHtml(s) {
    if (typeof global.escapeHtml === "function") return global.escapeHtml(s);
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeJsStr(s) {
    return String(s ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'");
  }

  function emptySet() {
    return new Set();
  }

  function createJournalFilterState() {
    return {
      types: emptySet(),
      models: emptySet(),
      operators: emptySet(),
    };
  }

  function cloneState(state) {
    return {
      types: new Set(state.types || []),
      models: new Set(state.models || []),
      operators: new Set(state.operators || []),
    };
  }

  function setForDimension(state, dimension) {
    if (dimension === "type") return state.types;
    if (dimension === "model") return state.models;
    if (dimension === "operator") return state.operators;
    return emptySet();
  }

  function matchesSet(value, selected) {
    if (!selected || !selected.size) return true;
    return selected.has(String(value || ""));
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
      if (t === baseType) return true;
    }
    return false;
  }

  function applyJournalFilters(rows, state, getters) {
    const g = getters || {};
    const modelOf = g.modelOf || ((row) => row.model || "");
    const operatorOf = g.operatorOf || ((row) => row.operatorId || "");
    return (rows || []).filter((row) => {
      return (
        rowMatchesJournalTypeFilter(row, state.types)
        && matchesSet(modelOf(row), state.models)
        && matchesSet(operatorOf(row), state.operators)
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
    return !!(state.types?.size || state.models?.size || state.operators?.size);
  }

  function closeJournalFilterPopover() {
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
        if (!pop) return;
        const anchor = global.__journalFilterPopoverCtx?.anchorBtn;
        if (pop.contains(e.target)) return;
        if (anchor && (anchor === e.target || anchor.contains(e.target))) return;
        closeJournalFilterPopover();
      };
      document.addEventListener("click", global.__journalFilterOutsideHandler, false);
    }, 30);
  }

  function renderPopoverRows(ctx) {
    const { dimension, options, state } = ctx;
    const title = options && options.title ? options.title : "Фильтр";
    const list = options && options.items ? options.items : [];
    const selected = setForDimension(state, dimension);
    const rows = list.map(([id, label], idx) => {
      const checked = selected.has(String(id));
      return `<button type="button" class="jf-popover-row" data-jf-toggle-idx="${idx}">
        <span class="jf-popover-check${checked ? " is-on" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span>
        <span class="jf-popover-label">${escapeHtml(label)}</span>
      </button>`;
    }).join("");
    return `<div class="jf-popover-title">${escapeHtml(title)}</div>
      <div class="jf-popover-list">${rows || `<div class="jf-popover-empty">Нет вариантов</div>`}</div>
      <div class="jf-popover-foot">
        <button type="button" class="jf-popover-foot-btn" data-jf-action="clear">Сбросить</button>
        <button type="button" class="jf-popover-foot-btn jf-popover-foot-btn--primary" data-jf-action="done">Готово</button>
      </div>`;
  }

  function bindPopoverInteractions(pop) {
    pop.addEventListener("click", (e) => {
      e.stopPropagation();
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
      if (action === "done") closeJournalFilterPopover();
    });
  }

  function refreshPopoverUi() {
    const ctx = global.__journalFilterPopoverCtx;
    const pop = document.getElementById(POPOVER_ID);
    if (!ctx || !pop) return;
    pop.innerHTML = renderPopoverRows(ctx);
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
    if (set.has(sid)) set.delete(sid);
    else set.add(sid);
    muteOutsideClose(200);
    refreshPopoverUi();
    notifyChange(ctx);
  }

  function _clearPopoverDimension() {
    const ctx = global.__journalFilterPopoverCtx;
    if (!ctx) return;
    setForDimension(ctx.state, ctx.dimension).clear();
    muteOutsideClose(200);
    refreshPopoverUi();
    notifyChange(ctx);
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
        return `<button type="button" class="jf-filter-btn" onclick="${openCode}"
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
    closeJournalFilterPopover,
    hasAnySelection,
    rowMatchesJournalTypeFilter,
    journalEntryBaseType,
    adminJournalTypeOf,
    chipLabel,
    _togglePopoverItem,
    _clearPopoverDimension,
  };
})(window);
