/* Screen view model API facade. */
(function initScreenApi(global) {
  if (global.ScreenApi) return;

  function screenUrl(route, opts) {
    const options = opts || {};
    const base = `/api/miniapp/screens/${encodeURIComponent(route)}`;
    const params = new URLSearchParams();
    if (route === "analytics" && options.period) params.set("period", String(options.period));
    if (options.refresh) params.set("refresh", "1");
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  function load(route, opts) {
    const url = screenUrl(route, opts) + (screenUrl(route, opts).includes("?") ? "&" : "?") + `_ts=${Date.now()}`;
    return global.MiniAppApi.request(url, { cache: "no-store" });
  }

  global.ScreenApi = {
    load,
    screenUrl,
  };
})(window);
