/* KPI subtypes catalog API. */
(function initKpiSubtypeApi(global) {
  if (global.KpiSubtypeApi) return;

  function list(includeInactive) {
    const params = new URLSearchParams();
    if (includeInactive) params.set("include_inactive", "1");
    params.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/kpi-subtypes?${params.toString()}`, { cache: "no-store" });
  }

  function save(id, payload) {
    const url = id ? `/api/miniapp/kpi-subtypes/${id}` : "/api/miniapp/kpi-subtypes";
    return global.MiniAppApi.request(url, {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function remove(id) {
    return global.MiniAppApi.request(`/api/miniapp/kpi-subtypes/${id}`, { method: "DELETE" });
  }

  global.KpiSubtypeApi = { list, save, remove };
})(window);
