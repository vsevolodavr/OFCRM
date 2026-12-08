/* Stage 3 income API facade. */
(function initIncomeApi(global) {
  if (global.IncomeApi) return;

  function list(opts) {
    const params = new URLSearchParams();
    if (opts && typeof opts === "object") {
      if (opts.from) params.set("from", String(opts.from));
      if (opts.to) params.set("to", String(opts.to));
      if (opts.ts) params.set("_ts", String(opts.ts));
    } else if (opts) {
      params.set("_ts", String(opts));
    }
    if (!params.has("_ts")) params.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/income?${params.toString()}`, { cache: "no-store" });
  }

  function create(payload, opts) {
    const options = opts || {};
    const init = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
      miniappPriority: "critical",
    };
    if (options.signal) init.signal = options.signal;
    const timeoutMs = Number(options.timeoutMs || 0);
    if (timeoutMs > 0) init.miniappTimeoutMs = timeoutMs;
    if (timeoutMs > 0 && typeof AbortController !== "undefined" && !init.signal) {
      const controller = new AbortController();
      init.signal = controller.signal;
      setTimeout(() => controller.abort(), timeoutMs);
    }
    return global.MiniAppApi.request("/api/miniapp/income", init);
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
      miniappPriority: "critical",
      miniappTimeoutMs: 60000,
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
    create: create,
    remove: remove,
    cancel: cancel,
    uploadScreen: uploadScreen,
    screenUrl: screenUrl,
    fetchScreenObjectUrl: fetchScreenObjectUrl,
    lateIncomeBounds: lateIncomeBounds,
  };
})(window);
