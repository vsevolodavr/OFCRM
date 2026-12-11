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

  function reorderTeams(payload) {
    return global.MiniAppApi.request("/api/miniapp/teams/reorder", {
      method: "PUT",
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

  function closeTeamGoal(teamId) {
    return global.MiniAppApi.request(`/api/miniapp/teams/${teamId}/goal/close`, {
      method: "POST",
    });
  }

  function teamGoalHistory(teamId) {
    return global.MiniAppApi.request(
      `/api/miniapp/teams/${teamId}/goal/history?_ts=${Date.now()}`,
      { cache: "no-store" }
    );
  }

  function disbandTeam(teamId, payload) {
    return global.MiniAppApi.request(`/api/miniapp/teams/${teamId}/disband`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function listTeamArchive() {
    return global.MiniAppApi.request(`/api/miniapp/teams/archive?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function listTeamRosterEvents() {
    return global.MiniAppApi.request(`/api/miniapp/teams/roster-events?_ts=${Date.now()}`, { cache: "no-store" });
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

  function activityFeed(teamIdOrOpts, limit) {
    const q = new URLSearchParams();
    let teamId = teamIdOrOpts;
    let lim = limit;
    let scope = null;
    let since = null;
    if (teamIdOrOpts && typeof teamIdOrOpts === "object") {
      teamId = teamIdOrOpts.teamId;
      lim = teamIdOrOpts.limit;
      scope = teamIdOrOpts.scope;
      since = teamIdOrOpts.since;
    }
    if (teamId) q.set("team_id", String(teamId));
    if (lim) q.set("limit", String(lim));
    if (scope) q.set("scope", String(scope));
    if (since) q.set("since", String(since));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/activity/feed?${q.toString()}`, { cache: "no-store" });
  }

  function bestChecks(opts) {
    const q = new URLSearchParams();
    const teamId = opts && opts.teamId;
    const scopes = opts && opts.scopes;
    if (teamId) q.set("team_id", String(teamId));
    if (scopes) q.set("scopes", String(scopes));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/insights/best-checks?${q.toString()}`, { cache: "no-store" });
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

  function listDeactivatedModels() {
    return global.MiniAppApi.request(`/api/miniapp/models/deactivated?_ts=${Date.now()}`, { cache: "no-store" });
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

  // Spec item 2: income platforms; item 17: groups of pages (one model = person).
  function _postJson(url, payload) {
    return global.MiniAppApi.request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }
  function listPlatforms() { return global.MiniAppApi.request(`/api/miniapp/platforms?_ts=${Date.now()}`, { cache: "no-store" }); }
  function createPlatform(payload) { return _postJson("/api/miniapp/platforms", payload); }
  function updatePlatform(id, payload) { return _postJson(`/api/miniapp/platforms/${encodeURIComponent(id)}`, payload); }
  function deletePlatform(id) { return _postJson(`/api/miniapp/platforms/${encodeURIComponent(id)}/delete`, {}); }
  function listModelGroups() { return global.MiniAppApi.request(`/api/miniapp/model-groups?_ts=${Date.now()}`, { cache: "no-store" }); }
  function createModelGroup(payload) { return _postJson("/api/miniapp/model-groups", payload); }
  function updateModelGroup(id, payload) { return _postJson(`/api/miniapp/model-groups/${encodeURIComponent(id)}`, payload); }
  function deleteModelGroup(id) { return _postJson(`/api/miniapp/model-groups/${encodeURIComponent(id)}/delete`, {}); }

  global.TeamApi = {
    listPlatforms: listPlatforms,
    createPlatform: createPlatform,
    updatePlatform: updatePlatform,
    deletePlatform: deletePlatform,
    listModelGroups: listModelGroups,
    createModelGroup: createModelGroup,
    updateModelGroup: updateModelGroup,
    deleteModelGroup: deleteModelGroup,
    teamDashboard: teamDashboard,
    saveTeam: saveTeam,
    reorderTeams: reorderTeams,
    saveTeamGoal: saveTeamGoal,
    closeTeamGoal: closeTeamGoal,
    teamGoalHistory: teamGoalHistory,
    disbandTeam: disbandTeam,
    listTeamArchive: listTeamArchive,
    listTeamRosterEvents: listTeamRosterEvents,
    updateAgencySettings: updateAgencySettings,
    leaderboard: leaderboard,
    activityFeed: activityFeed,
    bestChecks: bestChecks,
    riskSummary: riskSummary,
    stage4Analytics: stage4Analytics,
    listOperators: listOperators,
    listModels: listModels,
    listModelsNoStore: listModelsNoStore,
    listDeactivatedModels: listDeactivatedModels,
    createOperator: createOperator,
    updateOperator: updateOperator,
    deleteOperator: deleteOperator,
    listDeactivatedOperators: listDeactivatedOperators,
    listAdminUsers: listAdminUsers,
    createAdminUser: createAdminUser,
    updateAdminUser: updateAdminUser,
    setLeadOperator: function(id, enabled){
      return global.MiniAppApi.request(`/api/miniapp/admin/users/${id}/operator`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !!enabled }),
      });
    },
    patchAdminUser: patchAdminUser,
    deleteAdminUser: deleteAdminUser,
    createModel: createModel,
    updateModel: updateModel,
    patchModel: patchModel,
    deleteModel: deleteModel,
  };
})(window);
