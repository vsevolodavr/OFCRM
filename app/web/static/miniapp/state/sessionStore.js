/* Stage 3 session state facade. */
(function initSessionStore(global) {
  if (global.MiniAppSessionStore) return;

  const sessionKeys = [
    "isAdmin",
    "lang",
    "meTg",
    "meUserId",
    "operatorId",
    "adminCanApprove",
    "adminPermissions",
    "scopeRole",
  ];

  function snapshot(legacy) {
    const src = legacy || {};
    return {
      isAdmin: !!src.isAdmin,
      lang: src.lang || "ru",
      meTg: src.meTg || null,
      meUserId: src.meUserId || null,
      operatorId: src.operatorId || null,
      adminCanApprove: src.adminCanApprove !== false,
      adminPermissions: src.adminPermissions || {},
      scopeRole: src.scopeRole || (src.isAdmin ? "teamlead" : "operator"),
    };
  }

  function bind(legacy) {
    const next = snapshot(legacy);
    if (global.MiniAppStore) global.MiniAppStore.patchSession(next);
    return next;
  }

  global.MiniAppSessionStore = {
    keys: sessionKeys.slice(),
    snapshot: snapshot,
    bind: bind,
  };
})(window);
