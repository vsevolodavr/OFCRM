/* Stage 3 income API facade. */
(function initIncomeApi(global) {
  if (global.IncomeApi) return;

  function list(ts) {
    return global.MiniAppApi.request(`/api/miniapp/income?_ts=${ts || Date.now()}`, { cache: "no-store" });
  }

  function summary() {
    return global.MiniAppApi.request(`/api/miniapp/income/summary?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function analyticsSummary() {
    return global.MiniAppApi.request(`/api/miniapp/analytics/summary?_ts=${Date.now()}`, { cache: "no-store" });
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
    return `/api/miniapp/income/screens/${encodeURIComponent(String(token || ""))}`;
  }

  async function fetchScreenObjectUrl(token) {
    const response = await global.MiniAppApi.request(screenUrl(token), { cache: "no-store" });
    if (!response.ok) {
      const data = await response.json().catch(function () {
        return {};
      });
      throw new Error(data.error || data.message || "screen_load_failed");
    }
    const blob = await response.blob();
    if (!blob || !blob.size) {
      throw new Error("empty_screen");
    }
    return URL.createObjectURL(blob);
  }

  function lateIncomeBounds() {
    return global.MiniAppApi.request("/api/miniapp/income/late-income-bounds", { cache: "no-store" });
  }

  global.IncomeApi = {
    list: list,
    summary: summary,
    analyticsSummary: analyticsSummary,
    create: create,
    remove: remove,
    cancel: cancel,
    uploadScreen: uploadScreen,
    screenUrl: screenUrl,
    fetchScreenObjectUrl: fetchScreenObjectUrl,
    lateIncomeBounds: lateIncomeBounds,
  };
})(window);
