/* Stage 3 state shell: keep compatibility with legacy main.js globals. */
(function initMiniappStore(global) {
  if (global.MiniAppStore) return;

  const state = {
    legacy: null,
    session: { user: null, role: null, scope: null, operatorId: null, teams: [] },
    ui: { route: "stats", routeVersion: 0, loading: false, modal: null, toast: null, filters: {} },
    queries: {},
    domains: {
      income: null,
      shifts: null,
      payroll: null,
      goals: null,
      notifications: null,
      requisites: null,
      people: null,
      expenses: null,
      teams: null,
      bootstrap: null,
    },
  };

  function patchSection(section, next) {
    if (!state[section] || !next) return state[section];
    Object.assign(state[section], next);
    return state[section];
  }

  function createLegacyState(initial) {
    state.legacy = initial || {};
    return state.legacy;
  }

  function bindDomains(domains) {
    Object.assign(state.domains, domains || {});
    return state.domains;
  }

  global.MiniAppStore = {
    getState: function getState() { return state; },
    getLegacy: function getLegacy() { return state.legacy; },
    createLegacyState: createLegacyState,
    bindDomains: bindDomains,
    patchSession: function patchSession(next) { return patchSection("session", next); },
    patchUi: function patchUi(next) { return patchSection("ui", next); },
  };
})(window);
