/* Stage 3 income API facade. */
(function initIncomeApi(global) {
  if (global.IncomeApi) return;

  function list(ts) {
    return global.MiniAppApi.request(`/api/miniapp/income?_ts=${ts || Date.now()}`, { cache: "no-store" });
  }

  function create(payload) {
    return global.MiniAppApi.request("/api/miniapp/income", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function cancel(entryId, payload) {
    return global.MiniAppApi.request(`/api/miniapp/income/${entryId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function uploadScreen(formData) {
    return global.MiniAppApi.request("/api/miniapp/income/screens/upload", {
      method: "POST",
      body: formData,
    });
  }

  function screenUrl(token) {
    return `/api/miniapp/income/screens/${token}`;
  }

  global.IncomeApi = {
    list: list,
    create: create,
    cancel: cancel,
    uploadScreen: uploadScreen,
    screenUrl: screenUrl,
  };
})(window);
