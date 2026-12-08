(function initInsightVisibility(global) {
  function appState() {
    return global.getInsightAppState ? global.getInsightAppState() : (global.S || {});
  }

  function dashboardRole() {
    const st = appState();
    const d = st.teamDashboard || {};
    const fromDash = String(d.role || st.scopeRole || "").toLowerCase();
    if (fromDash === "owner") return "owner";
    if (fromDash === "teamlead") return "teamlead";
    if (st.is_owner || d.is_owner || d.can_edit_all_teams) return "owner";
    if (st.isAdmin) return "admin";
    if (fromDash) return fromDash;
    return "operator";
  }

  function achievementsRibbonEnabled() {
    const cfg = global.InsightConfig || {};
    return cfg.ACHIEVEMENTS_RIBBON_ENABLED === true;
  }

  function leaderboardBannersEnabled() {
    const cfg = global.InsightConfig || {};
    return cfg.LEADERBOARD_BANNERS_ENABLED === true;
  }

  function riskBannersEnabled() {
    const cfg = global.InsightConfig || {};
    return cfg.RISK_BANNERS_ENABLED === true;
  }

  function applyInsightSectionPolicy(ctx) {
    if (!riskBannersEnabled()) {
      ctx.sections = (ctx.sections || []).filter((sectionId) => sectionId !== "risk");
    }
    if (!leaderboardBannersEnabled()) {
      ctx.sections = (ctx.sections || []).filter((sectionId) => sectionId !== "leaderboard");
    }
    if (!achievementsRibbonEnabled()) {
      ctx.sections = (ctx.sections || []).filter((sectionId) => sectionId !== "achievements");
      ctx.achievementsToggle = false;
    }
    return ctx;
  }

  function resolveInsightContext(page, teamId) {
    const role = dashboardRole();
    const st = appState();
    const ctx = {
      page: String(page || "agency"),
      teamId: teamId ? String(teamId) : null,
      role,
      sections: [],
      showTeamLabel: false,
      leaderboardScope: "agency",
      leaderboardTeamId: null,
      achievementsScope: "agency",
      achievementsTeamId: null,
      riskTeamId: null,
      achievementsToggle: false,
    };

    if (ctx.page === "income") {
      ctx.sections = ["achievements"];
      ctx.achievementsScope = st.insightAchievementsScope || "team";
      ctx.achievementsTeamId = ctx.teamId;
      ctx.achievementsToggle = true;
      ctx.showTeamLabel = ctx.achievementsScope === "agency";
      return applyInsightSectionPolicy(ctx);
    }

    if (ctx.page === "agency") {
      ctx.sections = ["achievements", "risk"];
      ctx.leaderboardScope = "agency";
      ctx.achievementsScope = "agency";
      ctx.showTeamLabel = true;
      return applyInsightSectionPolicy(ctx);
    }

    if (ctx.page === "admin-stats") {
      if (role === "teamlead") {
        const editable = ((st.teamDashboard && st.teamDashboard.editable_team_ids) || st.editable_team_ids || []).map(String);
        const preferred = String(st.ownerSelectedTeamId || "");
        const tid = (preferred && editable.includes(preferred) ? preferred : null) || editable[0] || ctx.teamId;
        if (!tid) {
          ctx.sections = [];
          return applyInsightSectionPolicy(ctx);
        }
        ctx.teamId = tid;
        ctx.sections = ["leaderboard", "achievements", "risk"];
        ctx.leaderboardScope = "team";
        ctx.leaderboardTeamId = tid;
        ctx.achievementsScope = "team";
        ctx.achievementsTeamId = tid;
        ctx.riskTeamId = tid;
        return applyInsightSectionPolicy(ctx);
      }
      ctx.sections = ["leaderboard", "achievements", "risk"];
      ctx.leaderboardScope = "agency";
      ctx.achievementsScope = "agency";
      ctx.showTeamLabel = true;
      return applyInsightSectionPolicy(ctx);
    }

    if (ctx.page === "team") {
      const tid = ctx.teamId;
      if (!tid) {
        ctx.sections = [];
        return applyInsightSectionPolicy(ctx);
      }
      ctx.teamId = tid;
      ctx.sections = ["leaderboard", "achievements", "risk"];
      ctx.leaderboardScope = "team";
      ctx.leaderboardTeamId = tid;
      ctx.achievementsScope = "team";
      ctx.achievementsTeamId = tid;
      ctx.riskTeamId = tid;
      if (role === "owner") ctx.showTeamLabel = false;
      return applyInsightSectionPolicy(ctx);
    }

    ctx.sections = [];
    return applyInsightSectionPolicy(ctx);
  }

  global.resolveInsightContext = resolveInsightContext;
})(window);
