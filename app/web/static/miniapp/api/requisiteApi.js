/* Payment requisites API facade. */
(function initRequisiteApi(global) {
  if (global.RequisiteApi) return;

  function list(operatorId, includeInactive) {
    const params = new URLSearchParams();
    if (operatorId) params.set("operator_id", String(operatorId));
    if (includeInactive) params.set("include_inactive", "1");
    params.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/payment-requisites?${params.toString()}`, { cache: "no-store" });
  }

  function tree(includeInactive) {
    const params = new URLSearchParams();
    if (includeInactive) params.set("include_inactive", "1");
    params.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/payment-requisites/tree?${params.toString()}`, { cache: "no-store" });
  }

  function saveGroup(id, payload) {
    if (id) {
      return global.MiniAppApi.request(`/api/miniapp/payment-requisite-groups/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
      });
    }
    return global.MiniAppApi.request("/api/miniapp/payment-requisite-groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function removeGroup(id, opts) {
    const cascade = opts && opts.cascade;
    const q = cascade ? "?cascade=1" : "";
    return global.MiniAppApi.request(`/api/miniapp/payment-requisite-groups/${id}${q}`, { method: "DELETE" });
  }

  function restoreGroup(id) {
    return global.MiniAppApi.request(`/api/miniapp/payment-requisite-groups/${id}/restore`, { method: "POST" });
  }

  function restore(id) {
    return global.MiniAppApi.request(`/api/miniapp/payment-requisites/${id}/restore`, { method: "POST" });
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
    tree: tree,
    saveGroup: saveGroup,
    removeGroup: removeGroup,
    restoreGroup: restoreGroup,
    save: save,
    remove: remove,
    restore: restore,
  };
})(window);
