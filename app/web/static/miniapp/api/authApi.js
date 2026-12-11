/* Stage 3 auth API facade. */
(function initAuthApi(global) {
  if (global.AuthApi) return;

  function browserLoginUrl() {
    const next = `${global.location.pathname || "/miniapp"}${global.location.search || ""}${global.location.hash || ""}`;
    return `/auth/telegram?next=${encodeURIComponent(next || "/miniapp")}`;
  }

  function login(initData, asToken, opts) {
    const options = opts || {};
    const body = { init_data: String(initData || "") };
    const token = String(asToken || "").trim();
    if (token) body.as_token = token;
    return global.MiniAppApi.request("/api/miniapp/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: options.signal,
      miniappPriority: "critical",
      miniappTimeoutMs: 15000,
    });
  }

  // Item 27: teamlead who is also an operator switches the app between teamlead and operator mode.
  function setOperatorMode(on) {
    return global.MiniAppApi.request("/api/miniapp/auth/operator-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on: !!on }),
      cache: "no-store",
    });
  }

  global.AuthApi = {
    browserLoginUrl: browserLoginUrl,
    setOperatorMode: setOperatorMode,
    login: login,
  };
})(window);
