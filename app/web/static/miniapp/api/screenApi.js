/* Screen view model API facade. */
(function initScreenApi(global) {
  if (global.ScreenApi) return;

  function screenUrl(route, opts) {
    const options = opts || {};
    const base = `/api/miniapp/screens/${encodeURIComponent(route)}`;
    const params = new URLSearchParams();
    if ((route === "analytics" || route === "dashboard") && options.period) {
      params.set("period", String(options.period));
    }
    if (route === "analytics" && options.customFrom) params.set("from", String(options.customFrom));
    if (route === "analytics" && options.customTo) params.set("to", String(options.customTo));
    if (route === "dashboard" && options.periodMonth) params.set("period_month", String(options.periodMonth));
    if (route === "dashboard" && options.customFrom) params.set("from", String(options.customFrom));
    if (route === "dashboard" && options.customTo) params.set("to", String(options.customTo));
    if (options.refresh) params.set("refresh", "1");
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  function load(route, opts) {
    const options = opts || {};
    const baseUrl = screenUrl(route, options);
    const url = baseUrl + (baseUrl.includes("?") ? "&" : "?") + `_ts=${Date.now()}`;
    return global.MiniAppApi.request(url, {
      cache: "no-store",
      miniappPriority: options.miniappPriority,
      miniappTimeoutMs: options.miniappTimeoutMs,
      signal: options.signal,
    });
  }

  global.ScreenApi = {
    load,
    screenUrl,
  };
})(window);
