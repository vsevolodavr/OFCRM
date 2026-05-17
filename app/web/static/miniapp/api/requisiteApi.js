/* Stage 3 payment requisites API facade. */
(function initRequisiteApi(global) {
  if (global.RequisiteApi) return;

  function list(operatorId, includeInactive) {
    const params = new URLSearchParams();
    if (operatorId) params.set("operator_id", String(operatorId));
    if (includeInactive) params.set("include_inactive", "1");
    params.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/payment-requisites?${params.toString()}`, { cache: "no-store" });
  }

  function save(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/payment-requisites${id ? `/${id}` : ""}`, {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function remove(id) {
    return global.MiniAppApi.request(`/api/miniapp/payment-requisites/${id}`, { method: "DELETE" });
  }

  global.RequisiteApi = {
    list: list,
    save: save,
    remove: remove,
  };
})(window);
