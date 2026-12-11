/*
 * "Clean" design runtime (loaded by uiDesign.js only when html.ui-clean is active).
 *  1. Replaces the markup of the main templates (agency hero, team card, page header) with new
 *     components; data helpers and onclick handlers of the original views are reused unchanged.
 *  2. Motion: staggered reveal of blocks, count-up of money figures, animated progress rings.
 * If a replacement throws, the original template is used, so a bug here never blanks a screen.
 */
(function initCleanUi(global) {
  if (global.OfCleanUi) return;
  var doc = document;
  var money = {}; // last shown value per key, so live refreshes animate from the previous number

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function has(name) { return typeof global[name] === "function"; }

  function wrap(name, fn) {
    var orig = global[name];
    if (typeof orig !== "function" || orig.__cx) return;
    var wrapped = function () {
      try { return fn.apply(this, arguments); } catch (e) {
        if (global.console) console.error("[cleanUi] " + name, e);
        return orig.apply(this, arguments);
      }
    };
    wrapped.__cx = true;
    wrapped.__orig = orig;
    global[name] = wrapped;
  }

  /* ── components ── */
  function ring(pct, size) {
    var c = 2 * Math.PI * 19;
    return '<svg class="cx-ring" width="' + size + '" height="' + size + '" viewBox="0 0 44 44" style="--c:' + c.toFixed(1) + ";--p:" + (Math.max(0, Math.min(100, pct)) / 100) + '" aria-hidden="true">' +
      '<circle class="cx-ring-bg" cx="22" cy="22" r="19"/><circle class="cx-ring-fg" cx="22" cy="22" r="19"/></svg>';
  }
  function bar(pct) {
    return '<div class="cx-bar"><i style="--p:' + (Math.max(0, Math.min(100, pct)) / 100) + '"></i></div>';
  }

  function agencyHero() {
    var g = (typeof AGENCY_GOAL !== "undefined" && AGENCY_GOAL) || {};
    var dash = getLoadedTeamDashboard();
    var role = String(dash.role || "").toLowerCase();
    var combinedGoal = Number(g.combined_goal_amount || 0);
    var canonicalGoal = combinedGoal > 0 ? combinedGoal : Number(g.goal_amount || 0);
    var goal = Number(g.display_goal_amount != null ? g.display_goal_amount : (g.combined_goal_amount != null ? g.combined_goal_amount : (g.goal_amount || 0)));
    var total = Number(g.display_total != null ? g.display_total : (g.month_total != null ? g.month_total : (g.total || 0)));
    var monthTotal = Number(g.month_total != null ? g.month_total : total);
    var pctRaw = goal > 0 ? Math.round(total / goal * 100) : 0;
    var pct = Math.min(100, Math.max(0, pctRaw));
    var teams = dash.teams || [];
    var opCount = (dash.operators || []).length;
    var canEdit = !!(typeof AGENCY_GOAL_CAN_EDIT !== "undefined" && AGENCY_GOAL_CAN_EDIT);
    var periodFrom = g.display_from || g.date_from;
    var periodTo = g.display_to || g.date_to;
    var period = periodFrom && periodTo ? fmtAgencyGoalDate(periodFrom) + " – " + fmtAgencyGoalDate(periodTo) : ownerTeamPeriodV2();
    var factLabel = String(g.fact_label || "Внесено");
    var done = canonicalGoal > 0 && monthTotal >= canonicalGoal;
    var canFix = !!g.can_fix;
    var kinds = ["first_half", "second_half", "total"];
    var active = kinds.indexOf(String(g.selected_period)) >= 0 ? String(g.selected_period)
      : (kinds.indexOf(String(g.display_mode)) >= 0 ? String(g.display_mode) : (g.current_period === "second_half" ? "second_half" : "total"));
    var seg = [["first_half", "1–15"], ["second_half", "16–31"], ["total", "Месяц"]].map(function (p) {
      return '<button type="button" class="agency-goal-period-btn' + (active === p[0] ? " is-active" : "") + '" data-period="' + p[0] + '" role="tab" aria-selected="' + (active === p[0]) +
        '" onclick="event.stopPropagation();selectAgencyGoalPeriod(\'' + p[0] + '\')"><span>' + p[1] + "</span></button>";
    }).join("");
    var headActions = canEdit ? (role === "teamlead" ? "" : uiChipBtn("История", "showAgencyGoalHistorySheet()")) + uiChipBtn("Изменить", "showAgencyGoalEditSheet()") : "";
    var finishLabel = g.reached ? "Завершить достигнутую цель" : "Завершить истекшую цель";
    var finish = canEdit && canFix ? '<button type="button" class="cx-hero-finish" onclick="fixAgencyGoal()">' + finishLabel + "</button>" : "";
    var badge = done ? '<span class="cx-badge cx-badge--ok">цель достигнута</span>'
      : (canonicalGoal > 0 && pctRaw < 100 ? '<span class="cx-badge">' + Math.max(0, 100 - pctRaw) + "% до цели</span>" : "");
    var s = {
      std: Number(g.standard_amount || 0), alt: Number(g.alt_amount || 0), kpi: Number(g.kpi_count || 0),
    };
    return '<section class="cx-hero agency-goal' + (done ? " agency-goal--done" : "") + '" style="--p:' + (pct / 100) + ';--pct:' + pct + '">' +
      '<div class="cx-hero-art" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '<header class="cx-hero-top"><div class="cx-hero-id">' + agencyGoalAvatarHtml() + "<div><b>Цель агентства</b><small>" + esc(period) + "</small></div></div>" +
      '<div class="cx-hero-actions">' + headActions + "</div></header>" +
      '<div class="cx-seg agency-goal-period-switch" role="tablist" aria-label="Период цели">' + seg + "</div>" +
      '<div class="cx-hero-main"><div class="cx-hero-figures"><small>' + esc(factLabel) + '</small>' +
      '<div class="cx-big cx-count" data-k="hero-earned">' + fmtMoneyByRole(total, "earned", total, goal) + "</div>" +
      '<div class="cx-of">из <b>' + fmtMoneyByRole(goal, "goal", total, goal) + "</b></div></div>" +
      '<div class="cx-hero-ring">' + ring(pct, 116) + "<span>" + pctRaw + "<em>%</em></span></div></div>" +
      bar(pct) +
      '<div class="cx-hero-foot"><span>' + esc(goalDaysRemainingText(periodFrom, periodTo)) + "</span><span>Осталось <b>" + fmtA(Math.max(0, goal - total)) + "</b></span></div>" +
      '<div class="cx-chips"><div><small>OnlyFans</small><b>' + fmtA(s.std) + "</b></div><div><small>Crypto</small><b>" + fmtA(s.alt) + "</b></div><div><small>KPI</small><b>" + s.kpi + "</b></div></div>" +
      '<div class="cx-hero-meta"><span>' + teams.length + " команды · " + opCount + " операторов</span>" + badge + "</div>" + finish + "</section>";
  }

  function shell(body, roleLabel, owner) {
    var date = new Date().toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    var edit = owner && typeof AGENCY_GOAL_CAN_EDIT !== "undefined" && AGENCY_GOAL_CAN_EDIT
      ? '<button type="button" class="cx-icon-btn" aria-label="Настройки агентства" onclick="showAgencySettingsSheet()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>'
      : "";
    return '<div class="owner-team-mock cx-shell"><header class="cx-topbar"><div class="cx-brand"><div class="cx-brand-av">' + agencyGoalAvatarHtml() + "</div>" +
      '<div class="cx-brand-txt"><div class="cx-brand-name">' + agencyNameLabel() + '</div><div class="cx-brand-date">' + esc(date) + "</div></div></div>" +
      '<div class="cx-top-right">' + edit + '<span class="cx-role' + (owner ? " cx-role--owner" : "") + '">' + roleLabel + "</span></div></header>" + body + "</div>";
  }

  function teamCard(team, bottomHtml, opts) {
    var o = opts || {};
    var color = ownerTeamColorV2(team), ops = teamOps(team), pct = Math.min(100, teamPct(team));
    var clickable = o.clickable !== false;
    var cls = "cx-team team-card" + (o.detail ? " team-card--detail" : "") + (clickable ? " team-card--clickable" : " team-card--static");
    var click = clickable ? ' onclick="openTeamDetailSubpage(\'' + team.id + '\')"' : "";
    var earned = teamDone(team), target = teamGoalAmount(team);
    var metricsOpts = o.clickableDayExtremes ? { clickableDayExtremes: true, detail: o.detail } : { detail: o.detail };
    var gl = team && team.goal ? team.goal : {};
    var days = goalDaysRemainingText(gl.date_from, gl.date_to);
    return '<article class="' + cls + '"' + click + ' style="--team-color:' + color + ";--pct:" + pct + ";--p:" + (pct / 100) + '">' +
      '<div class="cx-team-glow" aria-hidden="true"></div>' +
      '<header class="cx-team-top"><div class="cx-team-av">' + teamAvatarHtml(team, 46) + "</div>" +
      '<div class="cx-team-id"><b>' + ownerTeamNameV2(team) + "</b><small>Тимлид: " + ownerTeamLeadNameV2(team) + " · " + ops.length + " оп.</small></div>" +
      '<div class="cx-team-ring">' + ring(pct, 52) + "<span>" + pct + "<em>%</em></span></div></header>" +
      '<div class="cx-team-nums"><div><small>Внесено</small><b class="cx-count" data-k="team-' + team.id + '">' + fmtMoneyByRole(earned, "earned", earned, target) + "</b></div>" +
      '<div class="cx-team-goal"><small>Цель</small><b>' + fmtMoneyByRole(target, "goal", earned, target) + "</b></div>" +
      renderTeamCardHeadMeta(team, { detailActions: o.detailActions || "" }) + "</div>" +
      bar(pct) +
      '<div class="cx-team-foot"><span>' + esc(days) + "</span><span>" + teamGoalRemainingLabel(earned, target) + "</span></div>" +
      renderTeamCardMetricsBlock(team, metricsOpts) + (bottomHtml || "") + "</article>";
  }

  /* share of every team in the agency total: one stacked bar + legend */
  function shareStrip() {
    var d = typeof getLoadedTeamDashboard === "function" ? getLoadedTeamDashboard() : null;
    var teams = (d && d.teams) || [];
    if (teams.length < 2) return "";
    var rows = teams.map(function (t) { return { t: t, v: Math.max(0, Number(teamDone(t)) || 0), c: ownerTeamColorV2(t) }; });
    var total = rows.reduce(function (s, r) { return s + r.v; }, 0);
    if (total <= 0) return "";
    rows.sort(function (a, b) { return b.v - a.v; });
    var segs = rows.map(function (r, i) {
      var p = r.v / total * 100;
      return '<i style="--w:' + p.toFixed(2) + ";--c:" + r.c + ";--d:" + (i * 90) + 'ms" title="' + esc(String(ownerTeamNameV2(r.t)).replace(/<[^>]+>/g, "")) + '"></i>';
    }).join("");
    var legend = rows.map(function (r, i) {
      return '<li><s style="background:' + r.c + '"></s><span>' + (i + 1) + ". " + ownerTeamNameV2(r.t) + "</span><b>" + Math.round(r.v / total * 100) + "%</b></li>";
    }).join("");
    return '<section class="cx-share"><div class="cx-share-head"><b>Вклад команд</b><span>' + fmtA(total) + '</span></div><div class="cx-share-bar">' + segs + '</div><ul class="cx-share-legend">' + legend + "</ul></section>";
  }

  function install() {
    if (!has("ownerAgencyGoalV3") || !has("renderTeamCardShell")) return false;
    wrap("renderTeamsToolbarV3", function () {
      var orig = global.renderTeamsToolbarV3.__orig;
      return shareStrip() + orig.apply(this, arguments);
    });
    wrap("ownerAgencyGoalV3", agencyHero);
    wrap("renderTeamCardShell", teamCard);
    wrap("ownerTeamShellV3", function (body) { return shell(body, "Владелец", true); });
    wrap("teamleadTeamShellV3", function (body) { return shell(body, "Тимлид", false); });
    return true;
  }

  /* ── dashboard: same markup/ids/handlers as the original, re-composed after the fact ── */
  var ICON = {
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg>',
    coin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h4a1.8 1.8 0 010 3.6h-3a1.8 1.8 0 000 3.6H15"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  };
  function digits(t) { var n = parseFloat(String(t).replace(/\s|&nbsp;| /g, "").replace(",", ".").replace(/[^\d.\-]/g, "")); return isNaN(n) ? 0 : n; }
  function dashboardHtml(html) {
    var t = doc.createElement("template");
    t.innerHTML = html;
    var r = t.content, k = 0;
    var cards = r.querySelectorAll(".snapshot-grid > .snap-card");
    var icons = [ICON.up, ICON.coin, ICON.out];
    cards.forEach(function (c, i) {
      var ic = c.querySelector(".snap-icon");
      if (ic) ic.innerHTML = icons[i] || "";
      var val = c.querySelector(".snap-value");
      if (val) { val.classList.add("cx-count"); val.setAttribute("data-k", "dash-" + i); }
    });
    if (cards[0]) {
      cards[0].classList.add("cxd-hero");
      cards[0].insertAdjacentHTML("afterbegin", '<div class="cxd-art" aria-hidden="true"><i></i><i></i><i></i></div>');
    }
    var total = digits((r.querySelector(".money-total-val") || {}).textContent);
    r.querySelectorAll(".money-map-group-toggle").forEach(function (b) {
      var amt = digits((b.querySelector("b") || {}).textContent);
      var pct = total > 0 ? Math.max(0, Math.min(100, amt / total * 100)) : 0;
      var sp = b.querySelector("span");
      if (sp) sp.insertAdjacentHTML("afterend", '<em class="cxd-meter"><i style="--w:' + pct.toFixed(1) + '"></i></em>');
      b.setAttribute("data-share", Math.round(pct) + "%");
    });
    r.querySelectorAll(".health-metric").forEach(function (m, i) { m.style.setProperty("--i", String(i)); });
    return t.innerHTML;
  }
  function installDashboard() {
    if (!has("buildDashboardHtml")) return false;
    wrap("buildDashboardHtml", function () { return dashboardHtml(global.buildDashboardHtml.__orig.apply(this, arguments)); });
    try { if (global.S && global.S.page === "dashboard" && has("renderOwnerDashboard")) global.renderOwnerDashboard(); } catch (_e) {}
    return true;
  }

  /* ── motion ── */
  var REVEAL = ".cx-hero,.cx-team,.card,.opcard,.snap-card,.health-panel,.radar-card,.money-total,.salary-row-card,.salary-header,.expenses-chart-card,.analytics-revenue-summary,.tabs,.salary-period-summary-card";
  function parseNum(text) {
    var m = String(text).replace(/ /g, " ").match(/^(\D*?)(\d[\d\s]*)(?:([.,])(\d+))?(\D*)$/);
    if (!m) return null;
    var int = parseInt(m[2].replace(/\s/g, ""), 10);
    if (isNaN(int)) return null;
    return { pre: m[1], post: m[5], value: int + (m[4] ? parseFloat("0." + m[4]) : 0), dec: m[4] ? m[4].length : 0, sep: m[3] || "" };
  }
  function fmtNum(n, p) {
    var v = p.dec ? n.toFixed(p.dec) : String(Math.round(n));
    var parts = v.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return p.pre + parts.join(p.sep || ".") + p.post;
  }
  // allowFromZero: only the first paint of a visit may count up from 0. Re-renders (3-4 while a screen
  // loads) used to restart every unkeyed number from 0, so the figures kept "shaking".
  function countUp(el, allowFromZero) {
    if (el.__cxDone) return;
    el.__cxDone = true;
    var key = el.getAttribute("data-k") || "";
    var final = el.textContent;
    var p = parseNum(final);
    if (!p) return;
    if (!key && !allowFromZero) return;
    var from = key && money[key] != null ? money[key] : 0;
    if (key) money[key] = p.value;
    if (from === p.value) return;
    if (key && from === 0 && money["__seen:" + key] && !allowFromZero) return;
    if (key) money["__seen:" + key] = 1;
    var t0 = null, dur = 750;
    var inner = el.querySelector("span") || el;
    var tick = function (ts) {
      if (t0 == null) t0 = ts;
      var k = Math.min(1, (ts - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      inner.textContent = fmtNum(from + (p.value - from) * e, p);
      if (k < 1) global.requestAnimationFrame(tick); else inner.textContent = final;
    };
    global.requestAnimationFrame(tick);
    global.setTimeout(function () { inner.textContent = final; }, dur + 400);
  }

  var timer = null, visitPage = "", visitAt = 0, visitQuiet = false, animated = {};
  function sweep() {
    var page = doc.querySelector(".page.active");
    if (!page) return;
    var i = 0, now = Date.now();
    // entrance animation only for the first paint after opening a screen; later re-renders
    // (data refreshes) swap elements silently instead of replaying it
    if (page.id !== visitPage) { visitPage = page.id; visitAt = 0; visitQuiet = (animated[page.id] || 0) > now - 20000; }
    page.querySelectorAll(REVEAL).forEach(function (el) {
      if (el.__cxIn) return;
      el.__cxIn = true;
      if (!visitAt) visitAt = now;
      if (visitQuiet || now - visitAt > 250) { el.classList.add("cx-static"); return; }
      animated[page.id] = now;
      el.style.setProperty("--i", String(Math.min(i++, 9)));
      el.classList.add("cx-in");
    });
    var firstPaint = !visitQuiet && (!visitAt || now - visitAt <= 250);
    page.querySelectorAll(".cx-count").forEach(function (el) { countUp(el, firstPaint); });
  }
  function schedule() { if (timer) return; timer = global.setTimeout(function () { timer = null; sweep(); }, 40); }

  function start() {
    var mo = new MutationObserver(schedule);
    mo.observe(doc.body, { childList: true, subtree: true });
    schedule();
  }

  // buildNav() rewrites #bnav.innerHTML on every page switch / notification tick; morph instead,
  // so buttons stay in the DOM (no flicker) and the active pill can animate between tabs.
  function smoothNav() {
    var nav = doc.getElementById("bnav");
    if (!nav || nav.__cxSmooth) return !!nav;
    var desc = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
    if (!desc || !desc.set) return true;
    nav.__cxSmooth = true;
    Object.defineProperty(nav, "innerHTML", {
      configurable: true,
      get: function () { return desc.get.call(nav); },
      set: function (html) {
        try {
          var tpl = doc.createElement("template");
          tpl.innerHTML = html;
          var next = [].slice.call(tpl.content.children), cur = [].slice.call(nav.children);
          var same = next.length === cur.length && next.every(function (n, i) { return n.id && n.id === cur[i].id; });
          if (!same) { desc.set.call(nav, html); return; }
          next.forEach(function (n, i) {
            var c = cur[i];
            if (c.className !== n.className) c.className = n.className;
            if (c.innerHTML !== n.innerHTML) c.innerHTML = n.innerHTML;
          });
        } catch (_e) { desc.set.call(nav, html); }
      },
    });
    return true;
  }

  var dtries = 0;
  (function waitDash() { if (!installDashboard() && dtries++ < 80) global.setTimeout(waitDash, 150); })();

  var tries = 0;
  (function wait() {
    smoothNav();
    var ok = install();
    if (ok) {
      // re-render the visible screen once so it picks the new templates up
      try {
        var page = global.S && global.S.page;
        if (page === "stats" && has("renderStats")) global.renderStats();
      } catch (_e) {}
    } else if (tries++ < 80) { global.setTimeout(wait, 150); }
  })();
  if (doc.body) start(); else doc.addEventListener("DOMContentLoaded", start);

  global.OfCleanUi = { install: install, sweep: sweep };
})(window);
