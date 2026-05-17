/* Stage 3 team/admin users/operators/models API facade. */
(function initTeamApi(global) {
  if (global.TeamApi) return;

  function listOperators() {
    return global.MiniAppApi.request("/api/miniapp/operators");
  }

  function teamDashboard() {
    return global.MiniAppApi.request(`/api/miniapp/team-dashboard?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function saveTeam(payload) {
    return global.MiniAppApi.request("/api/miniapp/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function saveTeamGoal(teamId, payload) {
    return global.MiniAppApi.request(`/api/miniapp/teams/${teamId}/goal`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function updateAgencySettings(payload) {
    return global.MiniAppApi.request("/api/miniapp/agency-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function leaderboard(period, scope, teamId) {
    const q = new URLSearchParams();
    if (period) q.set("period", String(period));
    if (scope) q.set("scope", String(scope));
    if (teamId) q.set("team_id", String(teamId));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/leaderboard?${q.toString()}`, { cache: "no-store" });
  }

  function activityFeed(teamId, limit) {
    const q = new URLSearchParams();
    if (teamId) q.set("team_id", String(teamId));
    if (limit) q.set("limit", String(limit));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/activity/feed?${q.toString()}`, { cache: "no-store" });
  }

  function riskSummary(teamId) {
    const q = new URLSearchParams();
    if (teamId) q.set("team_id", String(teamId));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/risk/summary?${q.toString()}`, { cache: "no-store" });
  }

  function stage4Analytics(period) {
    const q = new URLSearchParams();
    if (period) q.set("period", String(period));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/stage4/analytics?${q.toString()}`, { cache: "no-store" });
  }

  function listModels() {
    return global.MiniAppApi.request("/api/miniapp/models");
  }

  function listModelsNoStore() {
    return global.MiniAppApi.request(`/api/miniapp/models?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function createOperator(payload) {
    return global.MiniAppApi.request("/api/miniapp/operators", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function updateOperator(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/operators/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function deleteOperator(id) {
    return global.MiniAppApi.request(`/api/miniapp/operators/${id}`, { method: "DELETE" });
  }

  function listDeactivatedOperators() {
    return global.MiniAppApi.request(`/api/miniapp/operators/deactivated?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function listAdminUsers() {
    return global.MiniAppApi.request("/api/miniapp/admin/users");
  }

  function createAdminUser(payload) {
    return global.MiniAppApi.request("/api/miniapp/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function updateAdminUser(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/admin/users/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function patchAdminUser(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function deleteAdminUser(id) {
    return global.MiniAppApi.request(`/api/miniapp/admin/users/${id}`, { method: "DELETE" });
  }

  function createModel(payload) {
    return global.MiniAppApi.request("/api/miniapp/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function updateModel(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/models/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function patchModel(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/models/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function deleteModel(id) {
    return global.MiniAppApi.request(`/api/miniapp/models/${id}`, { method: "DELETE" });
  }

  global.TeamApi = {
    teamDashboard: teamDashboard,
    saveTeam: saveTeam,
    saveTeamGoal: saveTeamGoal,
    updateAgencySettings: updateAgencySettings,
    leaderboard: leaderboard,
    activityFeed: activityFeed,
    riskSummary: riskSummary,
    stage4Analytics: stage4Analytics,
    listOperators: listOperators,
    listModels: listModels,
    listModelsNoStore: listModelsNoStore,
    createOperator: createOperator,
    updateOperator: updateOperator,
    deleteOperator: deleteOperator,
    listDeactivatedOperators: listDeactivatedOperators,
    listAdminUsers: listAdminUsers,
    createAdminUser: createAdminUser,
    updateAdminUser: updateAdminUser,
    patchAdminUser: patchAdminUser,
    deleteAdminUser: deleteAdminUser,
    createModel: createModel,
    updateModel: updateModel,
    patchModel: patchModel,
    deleteModel: deleteModel,
  };
})(window);
