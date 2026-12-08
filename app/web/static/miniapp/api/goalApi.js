/* Stage 3 goal API facade. */
(function initGoalApi(global) {
  if (global.GoalApi) return;

  function getTeamGoal() {
    return global.MiniAppApi.request(`/api/miniapp/team-goal?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function saveTeamGoal(payload) {
    return global.MiniAppApi.request("/api/miniapp/team-goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function getTeamProgress() {
    return global.MiniAppApi.request(`/api/miniapp/team-goal/progress?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function fixTeamGoal() {
    return global.MiniAppApi.request("/api/miniapp/team-goal/fix", { method: "POST" });
  }

  function teamHistory() {
    return global.MiniAppApi.request(`/api/miniapp/team-goal/history?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function getKpiGoals() {
    return global.MiniAppApi.request(`/api/miniapp/kpi-goals?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function saveKpiGoals(payload) {
    return global.MiniAppApi.request("/api/miniapp/kpi-goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function getAgencyGoal(period) {
    const query = new URLSearchParams({ _ts: String(Date.now()) });
    if (period) query.set("period", period);
    return global.MiniAppApi.request(`/api/miniapp/agency-goal?${query.toString()}`, { cache: "no-store" });
  }

  function saveAgencyGoal(payload) {
    return global.MiniAppApi.request("/api/miniapp/agency-goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function fixAgencyGoal() {
    return global.MiniAppApi.request("/api/miniapp/agency-goal/fix", { method: "POST" });
  }

  function agencyHistory() {
    return global.MiniAppApi.request(`/api/miniapp/agency-goal/history?_ts=${Date.now()}`, { cache: "no-store" });
  }

  global.GoalApi = {
    getTeamGoal: getTeamGoal,
    saveTeamGoal: saveTeamGoal,
    getTeamProgress: getTeamProgress,
    fixTeamGoal: fixTeamGoal,
    teamHistory: teamHistory,
    getKpiGoals: getKpiGoals,
    saveKpiGoals: saveKpiGoals,
    getAgencyGoal: getAgencyGoal,
    saveAgencyGoal: saveAgencyGoal,
    fixAgencyGoal: fixAgencyGoal,
    agencyHistory: agencyHistory,
  };
})(window);
