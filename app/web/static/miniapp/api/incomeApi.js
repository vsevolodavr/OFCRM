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

  function remove(entryId) {
    return global.MiniAppApi.request(`/api/miniapp/income/${entryId}/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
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

  function lateIncomeBounds() {
    return global.MiniAppApi.request("/api/miniapp/income/late-income-bounds", { cache: "no-store" });
  }

  global.IncomeApi = {
    list: list,
    create: create,
    remove: remove,
    cancel: cancel,
    uploadScreen: uploadScreen,
    screenUrl: screenUrl,
    lateIncomeBounds: lateIncomeBounds,
  };
})(window);
