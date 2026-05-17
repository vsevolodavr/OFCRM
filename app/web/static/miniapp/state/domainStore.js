/* Stage 3 domain state facade. */
(function initDomainStore(global) {
  if (global.MiniAppDomainStore) return;

  function bind(domains) {
    if (global.MiniAppStore) return global.MiniAppStore.bindDomains(domains || {});
    return domains || {};
  }

  function get(name) {
    const store = global.MiniAppStore && global.MiniAppStore.getState();
    return store && store.domains ? store.domains[name] : null;
  }

  global.MiniAppDomainStore = {
    bind: bind,
    get: get,
  };
})(window);
