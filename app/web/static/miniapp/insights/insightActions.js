(function initInsightActions(global) {
  function escapeHtml(s) {
    if (typeof global.escapeHtml === "function") return global.escapeHtml(s);
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function appState() {
    return global.getInsightAppState ? global.getInsightAppState() : (global.S || {});
  }

  function findOperatorTelegram(operatorId, teamId) {
    const oid = String(operatorId || "");
    const tid = String(teamId || "");
    const dash = appState().teamDashboard;
    if (dash && Array.isArray(dash.teams)) {
      for (const team of dash.teams) {
        if (tid && String(team.id) !== tid) continue;
        for (const m of team.members || []) {
          if (String(m.operator_id) === oid) {
            const tg = Number(m.telegram_id || m.tg || 0);
            if (tg) return tg;
          }
        }
      }
    }
    if (dash && Array.isArray(dash.operators)) {
      const row = dash.operators.find((o) => String(o.operator_id) === oid);
      if (row) {
        const tg = Number(row.telegram_id || row.tg || 0);
        if (tg) return tg;
      }
    }
    const ops = global.OPS || (typeof OPS !== "undefined" ? OPS : []);
    if (Array.isArray(ops)) {
      const op = ops.find((o) => String(o._uuid) === oid);
      if (op && op.tg) return Number(op.tg);
    }
    return 0;
  }

  function achievementTypeLabel(t) {
    const map = {
      big_sale_2000_plus: "Чек 2000+",
      big_sale_1500_plus: "Чек 1500+",
      big_sale_1000_plus: "Крупный чек 1000+",
      big_sale_700_plus: "Чек 700+",
      big_sale_500_plus: "Чек 500+",
      kpi_goal_hit: "KPI закрыт",
      kpi_day_3_plus: "3+ KPI за день",
      team_goal_hit: "Цель команды",
      agency_goal_hit: "Вклад в цель агентства",
    };
    return map[t] || "Достижение";
  }

  function formatAchievementDetail(item) {
    const t = String(item.event_type || "");
    const op = item.operator_name || "-";
    const team = item.team_name || "-";
    const amt = Number(item.amount || 0);
    const when = item.created_at ? new Date(item.created_at).toLocaleString("ru-RU") : "-";
    let body = `<div class="card" style="margin-bottom:10px">
      <div style="font-size:11px;color:var(--hint);text-transform:uppercase;font-weight:900;margin-bottom:8px">${escapeHtml(achievementTypeLabel(t))}</div>
      <div style="font-size:15px;font-weight:900;margin-bottom:6px">${escapeHtml(op)}</div>
      <div style="font-size:12px;color:var(--hint);line-height:1.5">
        <div>Команда: ${escapeHtml(team)}</div>
        <div>Время: ${escapeHtml(when)}</div>
        ${amt > 0 ? `<div>Сумма: ${global.insightFmtAmount ? global.insightFmtAmount(amt) : amt}</div>` : ""}
        ${item.kpi_count ? `<div>KPI: ${item.kpi_count}</div>` : ""}
      </div>
    </div>`;
    if (item.income_entry_id) {
      body += `<div style="font-size:11px;color:var(--hint)">Связанная запись дохода: ${escapeHtml(String(item.income_entry_id).slice(0, 8))}…</div>`;
    }
    return body;
  }

  function openInsightAchievementSubpage(slide) {
    const item = slide && slide.raw;
    if (!item) return;
    if (typeof global.pushSubpage !== "function") {
      global.toast && global.toast(formatAchievementDetailText(item));
      return;
    }
    global.pushSubpage({
      key: `insight-ach:${item.id}`,
      render: () => `<div class="journal-shell">
        <div style="font-size:14px;font-weight:900;margin-bottom:10px">Достижение</div>
        ${formatAchievementDetail(item)}
      </div>`,
    });
  }

  function formatAchievementDetailText(item) {
    const sub = global.formatAchievementSlideText ? global.formatAchievementSlideText(item) : "";
    return `${item.operator_name || item.team_name || "-"}: ${sub}`;
  }

  function handleInsightSlideAction(slide) {
    if (!slide || !slide.action) return;
    const action = slide.action;
    if (action.type === "none") return;

    if (action.type === "achievement") {
      openInsightAchievementSubpage(slide);
      return;
    }

    if (action.type === "operatorStats") {
      const tg = Number(action.telegramId || 0) || findOperatorTelegram(action.operatorId, action.teamId);
      if (tg && typeof global.openTeamOpStats === "function") {
        global.openTeamOpStats(tg, action.teamId || "", action.operatorId || "");
        return;
      }
      if (slide.section === "risk" && slide.raw) {
        const flags = (slide.raw.flags || []).map((f) => f.title).join(", ");
        global.toast && global.toast(flags || slide.subtitle || "Risk zone");
        return;
      }
      global.toast && global.toast(slide.title || "Оператор");
    }
  }

  function setInsightAchievementsScope(scope, mountKey) {
    const st = appState();
    st.insightAchievementsScope = scope === "agency" ? "agency" : "team";
    if (typeof global.invalidateInsightCache === "function") {
      global.invalidateInsightCache("achievements");
    } else {
      st.insightCache = {};
    }
    if (mountKey && typeof global.refreshInsightSection === "function") {
      global.refreshInsightSection(mountKey, "achievements");
    }
  }

  global.handleInsightSlideAction = handleInsightSlideAction;
  global.openInsightAchievementSubpage = openInsightAchievementSubpage;
  global.setInsightAchievementsScope = setInsightAchievementsScope;
})(window);
