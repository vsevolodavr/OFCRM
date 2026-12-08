(function initInsightJournal(global) {
  if (global.__insightJournalReady) return;
  global.__insightJournalReady = true;
  const cfg = () => global.InsightConfig || {};
  const fmt = (n) => (global.insightFmtAmount ? global.insightFmtAmount(n) : String(n));

  function appState() {
    return global.getInsightAppState ? global.getInsightAppState() : (global.S || {});
  }

  function escapeHtml(s) {
    if (typeof global.escapeHtml === "function") return global.escapeHtml(s);
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function todayIso() {
    return typeof toIsoDate === "function" ? toIsoDate(new Date()) : new Date().toISOString().slice(0, 10);
  }

  function sessionKey(mountId, sectionId) {
    return `${mountId}:${sectionId}`;
  }

  function resolveMountEl(mountId) {
    if (!mountId) return null;
    if (typeof global.findInsightBannerMount === "function") {
      return global.findInsightBannerMount(mountId);
    }
    return document.getElementById(mountId);
  }

  function getSession() {
    const st = appState();
    const key = st.insightJournalActiveKey;
    return key && st.insightJournalSessions ? st.insightJournalSessions[key] : null;
  }

  function ensureSession(sectionId, mountId) {
    const st = appState();
    const el = resolveMountEl(mountId);
    const opts = (el && el._insightOpts) || {
      page: (el && el.dataset && el.dataset.insightPage) || "agency",
      teamId: (el && el.dataset && el.dataset.insightTeamId) || null,
      mountId: mountId || "",
    };
    const ctx = global.resolveInsightContext ? global.resolveInsightContext(opts.page, opts.teamId) : { achievementsScope: "team" };
    st.insightJournalSessions = st.insightJournalSessions || {};
    const key = sessionKey(mountId, sectionId);
    if (!st.insightJournalSessions[key]) {
      st.insightJournalSessions[key] = {
        sectionId,
        mountId: mountId || opts.mountId || "",
        page: opts.page,
        teamId: opts.teamId,
        mode: sectionId === "leaderboard" || sectionId === "risk" ? null : "day",
        leaderboardPeriod: st.insightLeaderboardPeriod || "day",
        achievementsScope: st.insightAchievementsScope || ctx.achievementsScope || "team",
        anchor: todayIso(),
        rangeFrom: "",
        rangeTo: "",
        calMonth: new Date().getMonth(),
        calYear: new Date().getFullYear(),
        operatorFilter: "",
      };
    }
    st.insightJournalActiveKey = key;
    return st.insightJournalSessions[key];
  }

  function resolveCtx(session) {
    const ctx = global.resolveInsightContext(session.page, session.teamId);
    if (session.sectionId === "achievements" && ctx.achievementsToggle) {
      ctx.achievementsScope = session.achievementsScope || "team";
      ctx.achievementsTeamId = ctx.teamId;
      ctx.showTeamLabel = session.achievementsScope === "agency";
    } else if (session.sectionId === "achievements" && ctx.leaderboardScope === "agency") {
      ctx.achievementsScope = "agency";
      ctx.showTeamLabel = true;
    }
    return ctx;
  }

  function dashboardRole(ctx) {
    const st = appState();
    const d = st.teamDashboard || {};
    if (ctx.role === "owner" || d.is_owner) return "owner";
    if (ctx.role === "teamlead" || st.isAdmin) return "teamlead";
    return "operator";
  }

  function canFilterOperators(ctx) {
    const role = dashboardRole(ctx);
    return role === "owner" || role === "teamlead";
  }

  function journalOperators(ctx) {
    const dash = appState().teamDashboard || {};
    const teams = dash.teams || [];
    const scopeTeamId = ctx.teamId || ctx.leaderboardTeamId || ctx.riskTeamId;
    if (ctx.leaderboardScope === "agency" && dashboardRole(ctx) === "owner") {
      const ops = typeof OPS !== "undefined" ? OPS : [];
      return ops.map((o) => ({ id: o._uuid, name: o.name || "Оператор" }));
    }
    const team = teams.find((t) => String(t.id) === String(scopeTeamId));
    if (team) {
      return (team.members || [])
        .filter((m) => m.is_active !== false)
        .map((m) => ({ id: m.operator_id, name: m.name || "Оператор" }));
    }
    if (Array.isArray(dash.operators) && dash.operators.length) {
      return dash.operators.map((o) => ({
        id: o.operator_id,
        name: o.name || "Оператор",
      }));
    }
    const ops = typeof OPS !== "undefined" ? OPS : [];
    return ops.map((o) => ({ id: o._uuid, name: o.name || "Оператор" }));
  }

  function journalRange(session) {
    const mode = session.mode || "day";
    const today = (typeof parseIsoDate === "function" ? parseIsoDate(todayIso()) : null) || new Date();
    const anchor = (typeof parseIsoDate === "function" ? parseIsoDate(session.anchor || todayIso()) : null) || today;
    if (mode === "day") {
      return {
        from: typeof _startOfDay === "function" ? _startOfDay(anchor) : anchor,
        to: typeof _endOfDay === "function" ? _endOfDay(anchor) : anchor,
        label: anchor.toLocaleDateString("ru-RU", { day: "2-digit", month: "long", year: "numeric" }),
      };
    }
    if (mode === "week") {
      const to = typeof _endOfDay === "function" ? _endOfDay(anchor) : anchor;
      const fromRaw = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - 6);
      const from = typeof _startOfDay === "function" ? _startOfDay(fromRaw) : fromRaw;
      return {
        from,
        to,
        label: `${from.toLocaleDateString("ru-RU", { day: "2-digit", month: "short" })} — ${to.toLocaleDateString("ru-RU", { day: "2-digit", month: "short", year: "numeric" })}`,
      };
    }
    if (mode === "month") {
      const fromRaw = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      const monthEnd = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
      const from = typeof _startOfDay === "function" ? _startOfDay(fromRaw) : fromRaw;
      const to = typeof _endOfDay === "function" ? _endOfDay(monthEnd > today ? today : monthEnd) : monthEnd;
      return {
        from,
        to,
        label: anchor.toLocaleDateString("ru-RU", { month: "long", year: "numeric" }),
      };
    }
    if (mode === "range") {
      const a = typeof parseIsoDate === "function" ? parseIsoDate(session.rangeFrom || "") : null;
      const b = typeof parseIsoDate === "function" ? parseIsoDate(session.rangeTo || session.rangeFrom || "") : null;
      if (!a || !b) {
        return {
          from: typeof _startOfDay === "function" ? _startOfDay(today) : today,
          to: typeof _endOfDay === "function" ? _endOfDay(today) : today,
          label: today.toLocaleDateString("ru-RU", { day: "2-digit", month: "long", year: "numeric" }),
        };
      }
      const from = a <= b
        ? (typeof _startOfDay === "function" ? _startOfDay(a) : a)
        : (typeof _startOfDay === "function" ? _startOfDay(b) : b);
      const to = a <= b
        ? (typeof _endOfDay === "function" ? _endOfDay(b) : b)
        : (typeof _endOfDay === "function" ? _endOfDay(a) : a);
      return {
        from,
        to,
        label: `${from.toLocaleDateString("ru-RU")} — ${to.toLocaleDateString("ru-RU")}`,
      };
    }
    return { from: null, to: null, label: "Все время" };
  }

  function canGoNext(session) {
    if (!session.mode || session.mode === "range") return false;
    const today = (typeof parseIsoDate === "function" ? parseIsoDate(todayIso()) : null) || new Date();
    const anchor = (typeof parseIsoDate === "function" ? parseIsoDate(session.anchor || todayIso()) : null) || today;
    const todayStart = typeof _startOfDay === "function" ? _startOfDay(today) : today;
    if (session.mode === "day" || session.mode === "week") return anchor < todayStart;
    if (session.mode === "month") {
      return anchor.getFullYear() < today.getFullYear()
        || (anchor.getFullYear() === today.getFullYear() && anchor.getMonth() < today.getMonth());
    }
    return false;
  }

  function modeButtonLabel(session) {
    const m = session.mode || "day";
    if (m === "day") return periodLabel("week");
    if (m === "week") return periodLabel("month");
    return periodLabel("day");
  }

  function sectionTitle(sectionId) {
    const sec = cfg().SECTIONS && cfg().SECTIONS[sectionId];
    return (sec && sec.title) || sectionId;
  }

  function periodLabel(period) {
    const labels = (cfg().SECTIONS && cfg().SECTIONS.leaderboard && cfg().SECTIONS.leaderboard.periodLabels) || {};
    return labels[period] || period;
  }

  function inRange(iso, rg) {
    if (!iso || !rg || !rg.from || !rg.to) return true;
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return false;
    return t >= rg.from.getTime() && t <= rg.to.getTime();
  }

  async function fetchSectionItems(session, ctx) {
    if (session.sectionId === "leaderboard") {
      const r = await global.TeamApi.leaderboard(
        session.leaderboardPeriod || "day",
        ctx.leaderboardScope,
        ctx.leaderboardTeamId
      );
      const j = await r.json().catch(() => ({ ok: false }));
      return j.ok ? (j.items || []) : [];
    }
    if (session.sectionId === "achievements") {
      const achScope = ctx.achievementsScope || "team";
      const teamId = achScope === "team" ? ctx.achievementsTeamId : null;
      const r = await global.TeamApi.activityFeed({ teamId, limit: 200, scope: achScope });
      const j = await r.json().catch(() => ({ ok: false }));
      return j.ok ? (j.items || []) : [];
    }
    if (session.sectionId === "risk") {
      const r = await global.TeamApi.riskSummary(ctx.riskTeamId);
      const j = await r.json().catch(() => ({ ok: false }));
      return j.ok ? (j.items || []) : [];
    }
    return [];
  }

  function filterItems(items, session, ctx) {
    let rows = items.slice();
    if (session.operatorFilter) {
      rows = rows.filter((x) => String(x.operator_id || "") === String(session.operatorFilter));
    }
    if (session.sectionId === "achievements" && session.mode) {
      const rg = journalRange(session);
      rows = rows.filter((x) => inRange(x.created_at, rg));
    }
    return rows;
  }

  function renderJournalCardSafe(slide) {
    const accent = slide.accent || "#14532d";
    const teamLine = slide.teamLabel
      ? `<div style="font-size:10px;color:var(--wa-550);font-weight:800;margin-bottom:2px">${escapeHtml(slide.teamLabel)}</div>`
      : "";
    const clickable = slide.action && slide.action.type !== "none";
    const actionAttr = clickable ? `data-insight-action="${escapeHtml(slide.id || "")}"` : "";
    return `<div class="insight-journal-card-wrap">
      <button type="button" class="insight-journal-card" ${actionAttr} data-slide-id="${escapeHtml(slide.id || "")}" style="--banner-accent:${escapeHtml(accent)}">
        <span class="insight-journal-card-icon">${slide.icon || "•"}</span>
        <span class="insight-journal-card-text">
          ${teamLine}
          <span class="insight-journal-card-title">${escapeHtml(slide.title || "")}</span>
          <span class="insight-journal-card-sub">${escapeHtml(slide.subtitle || "")}</span>
        </span>
        ${clickable ? `<span class="insight-journal-card-chev">›</span>` : ""}
      </button>
    </div>`;
  }

  function bindJournalCards(root, slides) {
    if (!root) return;
    const byId = {};
    slides.forEach((s) => { if (s && s.id) byId[s.id] = s; });
    root.querySelectorAll(".insight-journal-card[data-slide-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slide = byId[btn.getAttribute("data-slide-id") || ""];
        if (slide && typeof global.handleInsightSlideAction === "function") {
          global.handleInsightSlideAction(slide);
        }
      });
    });
  }

  function openOperatorNotificationsJournal(operatorId) {
    const st = appState();
    const J = global.JournalFilterSheets;
    st.adminJournalKind = "all";
    st.adminJournalMode = "month";
    st.adminJournalAnchor = todayIso();
    st.adminJournalRangeFrom = "";
    st.adminJournalRangeTo = "";
    st.adminJournalOperatorFilter = String(operatorId || "");
    st.adminJournalModelFilter = "";
    if (J) {
      st.adminJournalFilters = J.createJournalFilterState();
      if (operatorId) st.adminJournalFilters.operators.add(String(operatorId));
    }
    if (typeof global.openAdminJournal === "function") {
      global.openAdminJournal("all", { preserveRange: true });
    } else if (typeof global.renderAdminJournal === "function") {
      global.renderAdminJournal();
    }
  }

  function renderJournalHeader(session, ctx) {
    const title = sectionTitle(session.sectionId);
    const showDateNav = session.sectionId === "achievements";
    const rg = showDateNav ? journalRange(session) : null;
    const modeLabel = showDateNav
      ? (session.mode === "range" ? "Период" : rg.label)
      : (session.sectionId === "leaderboard"
        ? periodLabel(session.leaderboardPeriod || "day")
        : "Текущий срез");
    const canNext = showDateNav && canGoNext(session);
    const ops = canFilterOperators(ctx) ? journalOperators(ctx) : [];
    const showOpFilter = ops.length > 0 && canFilterOperators(ctx);
    const showAchScope = session.sectionId === "achievements" && ctx.achievementsToggle;
    const showLbPeriod = session.sectionId === "leaderboard";
    const opNotifyBtn = showOpFilter && session.operatorFilter
      ? `<button type="button" onclick="openInsightOperatorNotificationsJournal('${escapeHtml(session.operatorFilter)}')" style="margin-top:8px;width:100%;background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Уведомления оператора</button>`
      : "";

    let dateNav = "";
    if (showDateNav) {
      dateNav = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <button type="button" class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="insightJournalStep(-1)">‹</button>
        <div style="flex:1;text-align:center;font-size:12px;font-weight:800;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(modeLabel)}</div>
        <button type="button" class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canNext ? 1 : 0.45}" ${canNext ? `onclick="insightJournalStep(1)"` : "disabled"}>›</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:8px">
        <button type="button" onclick="insightJournalToggleMode()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">${escapeHtml(modeButtonLabel(session))}</button>
        <button type="button" onclick="showInsightJournalCalendar()" style="background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Календарь</button>
      </div>`;
    }

    let filters = "";
    if (showLbPeriod) {
      filters = `<div class="insight-period-row" style="margin-bottom:8px">
        ${["day", "week", "month"].map((p) =>
          `<button type="button" class="insight-period-btn${session.leaderboardPeriod === p ? " active" : ""}" onclick="setInsightJournalLeaderboardPeriod('${p}')">${periodLabel(p)}</button>`
        ).join("")}
      </div>`;
    }
    if (showAchScope) {
      filters += `<div class="insight-period-row" style="margin-bottom:8px">
        <button type="button" class="insight-scope-btn${session.achievementsScope === "team" ? " active" : ""}" onclick="setInsightJournalAchievementsScope('team')">Команда</button>
        <button type="button" class="insight-scope-btn${session.achievementsScope === "agency" ? " active" : ""}" onclick="setInsightJournalAchievementsScope('agency')">Агентство</button>
      </div>`;
    }
    if (showOpFilter) {
      filters += `<select onchange="setInsightJournalOperatorFilter(this.value)" style="width:100%;background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none;margin-bottom:4px">
        <option value="">Все операторы</option>
        ${ops.map((o) => `<option value="${escapeHtml(o.id)}" ${String(session.operatorFilter) === String(o.id) ? "selected" : ""}>${escapeHtml(o.name)}</option>`).join("")}
      </select>`;
    }

    return `<div class="journal-header">
      <div style="font-size:14px;font-weight:900;margin-bottom:8px">${escapeHtml(title)}</div>
      ${!showDateNav ? `<div style="font-size:12px;font-weight:800;color:var(--hint);margin-bottom:8px">${escapeHtml(modeLabel)}</div>` : ""}
      ${dateNav}
      ${filters}
      ${opNotifyBtn}
    </div>`;
  }

  function openInsightJournalShell(session, ctx) {
    const key = `insight-journal:${session.sectionId}:${session.mountId}`;
    if (typeof global.openJournalSubpage !== "function") return false;
    return global.openJournalSubpage(key, () => `<div class="journal-shell">
      ${renderJournalHeader(session, ctx)}
      <div class="journal-list" id="insight-journal-list"><div class="small muted" style="padding:12px 4px">Загрузка…</div></div>
    </div>`, { replace: true });
  }

  async function loadInsightJournalList(session, ctx) {
    try {
      const items = await fetchSectionItems(session, ctx);
      const filtered = filterItems(items, session, ctx);
      const period = session.sectionId === "leaderboard" ? session.leaderboardPeriod : "day";
      const data = { leaderboard: [], activity: [], risk: [] };
      if (session.sectionId === "leaderboard") data.leaderboard = filtered;
      else if (session.sectionId === "achievements") data.activity = filtered;
      else data.risk = filtered;

      if (typeof global.buildInsightSlides !== "function") return;
      const slidesPack = global.buildInsightSlides(data, ctx, period, { unlimited: true });
      const slides = (slidesPack[session.sectionId] || []).filter((s) => s.action && s.action.type !== "none");
      const listHtml = slides.length
        ? slides.map(renderJournalCardSafe).join("")
        : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Записей за выбранный период нет</div>`;

      const listEl = document.getElementById("insight-journal-list");
      if (listEl) {
        listEl.innerHTML = listHtml;
        bindJournalCards(listEl, slides);
      }
    } catch (err) {
      console.error("loadInsightJournalList failed", err);
      const listEl = document.getElementById("insight-journal-list");
      if (listEl) listEl.innerHTML = `<div style="font-size:12px;color:var(--red);padding:10px 0">Ошибка загрузки</div>`;
    }
  }

  async function renderInsightJournal() {
    const session = getSession();
    if (!session) return;
    const ctx = resolveCtx(session);
    openInsightJournalShell(session, ctx);
    await loadInsightJournalList(session, ctx);
  }

  function resolveMountId(sectionId, mountId) {
    if (mountId) return mountId;
    if (typeof global.findInsightBannerMount === "function") {
      const ids = ["insight-banners-agency", "insight-banners-team", "insight-banners-income", "insight-banners-admin"];
      for (let i = 0; i < ids.length; i++) {
        const el = global.findInsightBannerMount(ids[i]);
        if (el && el.querySelector(`.insight-section[data-section="${sectionId}"]`)) return ids[i];
      }
    }
    const sec = document.querySelector(`.insight-section[data-section="${sectionId}"]`);
    const root = sec && sec.closest("[id^='insight-banners-']");
    return (root && root.id) || "";
  }

  function openInsightJournal(sectionId, mountId) {
    try {
      const mid = resolveMountId(sectionId, mountId);
      if (!sectionId || !mid) {
        if (global.toast) global.toast("Журнал недоступен");
        return;
      }
      const session = ensureSession(sectionId, mid);
      const ctx = resolveCtx(session);
      const opened = openInsightJournalShell(session, ctx);
      if (!opened) {
        if (global.toast) global.toast("Не удалось открыть журнал");
        return;
      }
      loadInsightJournalList(session, ctx);
    } catch (err) {
      console.error("openInsightJournal failed", err);
      if (global.toast) global.toast("Не удалось открыть журнал");
    }
  }

  function insightJournalStep(delta) {
    const session = getSession();
    if (!session || !session.mode || session.mode === "range") return;
    const today = (typeof parseIsoDate === "function" ? parseIsoDate(todayIso()) : null) || new Date();
    const anchor = (typeof parseIsoDate === "function" ? parseIsoDate(session.anchor || todayIso()) : null) || today;
    const next = new Date(anchor);
    if (session.mode === "day") next.setDate(next.getDate() + delta);
    else if (session.mode === "week") next.setDate(next.getDate() + delta * 7);
    else if (session.mode === "month") next.setMonth(next.getMonth() + delta);
    const todayStart = typeof _startOfDay === "function" ? _startOfDay(today) : today;
    if (next > todayStart) next.setTime(todayStart.getTime());
    session.anchor = typeof toIsoDate === "function" ? toIsoDate(next) : todayIso();
    renderInsightJournal();
  }

  function insightJournalToggleMode() {
    const session = getSession();
    if (!session) return;
    const m = session.mode || "day";
    if (m === "day") session.mode = "week";
    else if (m === "week") session.mode = "month";
    else session.mode = "day";
    session.rangeFrom = "";
    session.rangeTo = "";
    renderInsightJournal();
  }

  function insightJournalPickDate(iso) {
    const session = getSession();
    if (!session) return;
    if (!session.rangeFrom || (session.rangeFrom && session.rangeTo)) {
      session.rangeFrom = iso;
      session.rangeTo = "";
    } else if (iso < session.rangeFrom) {
      session.rangeTo = session.rangeFrom;
      session.rangeFrom = iso;
    } else {
      session.rangeTo = iso;
    }
    showInsightJournalCalendar();
  }

  function showInsightJournalCalendar() {
    const session = getSession();
    if (!session) return;
    const y = session.calYear;
    const m = session.calMonth;
    const firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
    const daysInMon = new Date(y, m + 1, 0).getDate();
    const wk = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
    let cells = "";
    for (let i = 0; i < firstDow; i++) cells += `<div style="aspect-ratio:1"></div>`;
    for (let d = 1; d <= daysInMon; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const inRangeSel = session.rangeFrom && (
        (!session.rangeTo && iso === session.rangeFrom)
        || (session.rangeTo && iso >= session.rangeFrom && iso <= session.rangeTo)
      );
      cells += `<button type="button" onclick="insightJournalPickDate('${iso}')" style="aspect-ratio:1;border-radius:10px;border:1px solid ${inRangeSel ? "rgba(59,130,246,.45)" : (window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};background:${inRangeSel ? "rgba(37,99,235,.18)" : (window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")};color:${inRangeSel ? "#93c5fd" : "var(--text)"};font-size:12px;font-weight:700;cursor:pointer">${d}</button>`;
    }
    if (typeof global.showSheet === "function") {
      global.showSheet(`<h3>Календарь</h3>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
          <button type="button" class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="insightJournalCalNav(-1)">‹</button>
          <div style="font-size:13px;font-weight:800">${new Date(y, m, 1).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}</div>
          <button type="button" class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="insightJournalCalNav(1)">›</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">${wk.map((w) => `<div style="text-align:center;font-size:10px;color:var(--hint);font-weight:700">${w}</div>`).join("")}</div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
        <div style="font-size:11px;color:var(--hint);margin-top:10px">Выберите период от/до.</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
          <button type="button" class="sheetbtn" onclick="insightJournalApplyCalendar('day')">${escapeHtml((cfg().SECTIONS && cfg().SECTIONS.leaderboard && cfg().SECTIONS.leaderboard.openPeriodDayLabel) || "Открыть сутки")}</button>
          <button type="button" class="sheetbtn" onclick="insightJournalApplyCalendar('range')">Применить период</button>
        </div>
        <button type="button" class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
    }
  }

  function insightJournalCalNav(delta) {
    const session = getSession();
    if (!session) return;
    session.calMonth += delta;
    if (session.calMonth < 0) { session.calMonth = 11; session.calYear -= 1; }
    if (session.calMonth > 11) { session.calMonth = 0; session.calYear += 1; }
    showInsightJournalCalendar();
  }

  function insightJournalApplyCalendar(mode) {
    const session = getSession();
    if (!session) return;
    if (mode === "day") {
      session.mode = "day";
      session.anchor = session.rangeFrom || session.anchor;
    } else {
      session.mode = "range";
    }
    if (typeof global.closeSheet === "function") global.closeSheet();
    renderInsightJournal();
  }

  function setInsightJournalOperatorFilter(value) {
    const session = getSession();
    if (!session) return;
    session.operatorFilter = value || "";
    renderInsightJournal();
  }

  function setInsightJournalLeaderboardPeriod(period) {
    const session = getSession();
    if (!session) return;
    session.leaderboardPeriod = period;
    const st = appState();
    st.insightLeaderboardPeriod = period;
    renderInsightJournal();
  }

  function setInsightJournalAchievementsScope(scope) {
    const session = getSession();
    if (!session) return;
    session.achievementsScope = scope === "agency" ? "agency" : "team";
    const st = appState();
    st.insightAchievementsScope = session.achievementsScope;
    renderInsightJournal();
  }

  global.openInsightJournal = openInsightJournal;
  global.renderInsightJournal = renderInsightJournal;
  global.insightJournalStep = insightJournalStep;
  global.insightJournalToggleMode = insightJournalToggleMode;
  global.showInsightJournalCalendar = showInsightJournalCalendar;
  global.insightJournalPickDate = insightJournalPickDate;
  global.insightJournalCalNav = insightJournalCalNav;
  global.insightJournalApplyCalendar = insightJournalApplyCalendar;
  global.setInsightJournalOperatorFilter = setInsightJournalOperatorFilter;
  global.setInsightJournalLeaderboardPeriod = setInsightJournalLeaderboardPeriod;
  global.setInsightJournalAchievementsScope = setInsightJournalAchievementsScope;
  global.openInsightOperatorNotificationsJournal = openOperatorNotificationsJournal;
})(window);
