/* Stage 3 state shell: keep compatibility with legacy main.js globals. */
(function initMiniappStore(global) {
  if (global.MiniAppStore) return;

  const state = {
    legacy: null,
    session: { user: null, role: null, scope: null, operatorId: null, teams: [] },
    ui: { route: "stats", routeVersion: 0, loading: false, modal: null, toast: null, filters: {} },
    queries: {},
    screenData: {},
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

  function ensureScreen(route) {
    const key = String(route || "");
    if (!state.screenData[key]) {
      state.screenData[key] = { status: "idle", vm: null, error: null, updatedAt: 0 };
    }
    return state.screenData[key];
  }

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

  function markScreenLoading(route) {
    const entry = ensureScreen(route);
    entry.status = "loading";
    entry.error = null;
    return entry;
  }

  function markScreenError(route, err) {
    const entry = ensureScreen(route);
    entry.status = "error";
    entry.error = err || null;
    return entry;
  }

  function setScreenData(route, vm) {
    const entry = ensureScreen(route);
    entry.vm = vm;
    entry.status = vm && vm.ok ? "ready" : "error";
    entry.error = vm && vm.ok ? null : (vm && vm.error) || null;
    entry.updatedAt = Date.now();
    return entry;
  }

  function getScreenData(route) {
    return ensureScreen(route);
  }

  function getScreenVm(route) {
    const entry = getScreenData(route);
    return entry && entry.status === "ready" ? entry.vm : null;
  }

  function invalidateScreens(routes) {
    const list = routes || ["stats", "salary", "analytics"];
    list.forEach((route) => {
      const entry = ensureScreen(route);
      entry.status = "idle";
      entry.vm = null;
      entry.error = null;
      entry.updatedAt = 0;
    });
  }

  global.MiniAppStore = {
    getState: function getState() { return state; },
    getLegacy: function getLegacy() { return state.legacy; },
    createLegacyState: createLegacyState,
    bindDomains: bindDomains,
    patchSession: function patchSession(next) { return patchSection("session", next); },
    patchUi: function patchUi(next) { return patchSection("ui", next); },
    markScreenLoading,
    markScreenError,
    setScreenData,
    getScreenData,
    getScreenVm,
    invalidateScreens,
  };
})(window);
