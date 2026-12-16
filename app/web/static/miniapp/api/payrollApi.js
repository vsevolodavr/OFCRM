/* Stage 3 payroll API facade. */
(function initPayrollApi(global) {
  if (global.PayrollApi) return;

  function listOperators() {
    return global.MiniAppApi.request(`/api/miniapp/payroll/operators?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function me() {
    return global.MiniAppApi.request(`/api/miniapp/payroll/me?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function listModels() {
    return global.MiniAppApi.request(`/api/miniapp/payroll/models?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function operatorHistory(operatorId) {
    return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/history?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function operatorPay(operatorId, payoutId) {
    return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payout_id: payoutId || "" }),
    });
  }

  function assignOperatorBonus(operatorId, payoutId, payload) {
    return global.MiniAppApi.request(
      `/api/miniapp/payroll/operators/${operatorId}/payouts/${payoutId}/bonus`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
      }
    );
  }

  function modelHistory(modelId) {
    return global.MiniAppApi.request(`/api/miniapp/payroll/models/${modelId}/history?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function modelPay(modelId, payoutId) {
    return global.MiniAppApi.request(`/api/miniapp/payroll/models/${modelId}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payout_id: payoutId || "" }),
    });
  }

  function updateModel(modelId, payload) {
    return global.MiniAppApi.request(`/api/miniapp/payroll/models/${modelId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function listOperatorModelSettings(operatorId) {
    const q = new URLSearchParams();
    if (operatorId) q.set("operator_id", String(operatorId));
    q.set("_ts", String(Date.now()));
    return global.MiniAppApi.request(`/api/miniapp/payroll/operator-model-settings?${q.toString()}`, { cache: "no-store" });
  }

  function updateOperatorModel(operatorId, modelId, payload) {
    return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/models/${modelId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function bulkSummary(kind, opts) {
    const k = kind === "models" ? "models" : "operators";
    const lite = opts && opts.lite !== false;
    const q = new URLSearchParams({ kind: k, _ts: String(Date.now()) });
    if (lite) q.set("lite", "1");
    return global.MiniAppApi.request(`/api/miniapp/payroll/bulk?${q.toString()}`, { cache: "no-store" });
  }

  function bulkPay(kind, payoutIds) {
    const k = kind === "models" ? "models" : "operators";
    return global.MiniAppApi.request("/api/miniapp/payroll/bulk/pay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: k, payout_ids: payoutIds || [] }),
    });
  }

  function materializeCurrent(kind, entityId) {
    const k = kind === "models" ? "models" : "operators";
    return global.MiniAppApi.request("/api/miniapp/payroll/bulk/materialize-current", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: k, entity_id: entityId }),
    });
  }

  function materializeEarlyBatch(kind, entityIds) {
    const k = kind === "models" ? "models" : "operators";
    return global.MiniAppApi.request("/api/miniapp/payroll/bulk/materialize-early-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: k, entity_ids: entityIds || [] }),
    });
  }

  function cancelEarlyBatch(kind, batchId) {
    const k = kind === "models" ? "models" : "operators";
    return global.MiniAppApi.request("/api/miniapp/payroll/bulk/cancel-early-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: k, batch_id: batchId }),
    });
  }

  global.PayrollApi = {
    listOperators: listOperators,
    me: me,
    listModels: listModels,
    operatorHistory: operatorHistory,
    allHistory: function(){ return global.MiniAppApi.request(`/api/miniapp/payroll/history/all?_ts=${Date.now()}`, { cache: "no-store" }); },
    operatorPay: operatorPay,
    assignOperatorBonus: assignOperatorBonus,
    // Spec items 4, 11, 24
    settings: function(){ return global.MiniAppApi.request(`/api/miniapp/payroll/settings?_ts=${Date.now()}`, { cache: "no-store" }); },
    saveSettings: function(data){ return global.MiniAppApi.request(`/api/miniapp/payroll/settings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }); },
    operatorFlags: function(operatorId){ return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/flags?_ts=${Date.now()}`, { cache: "no-store" }); },
    saveOperatorFlags: function(operatorId, data){ return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/flags`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }); },
    addPayoutExtra: function(operatorId, payoutId, data){ return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/payouts/${payoutId}/extras`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }); },
    removePayoutExtra: function(operatorId, payoutId, extraId){ return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/payouts/${payoutId}/extras/${extraId}`, { method: "DELETE" }); },
    payoutMessage: function(operatorId, payoutId){ return global.MiniAppApi.request(`/api/miniapp/payroll/operators/${operatorId}/payouts/${payoutId}/message?_ts=${Date.now()}`, { cache: "no-store" }); },
    modelHistory: modelHistory,
    modelPay: modelPay,
    updateModel: updateModel,
    listOperatorModelSettings: listOperatorModelSettings,
    updateOperatorModel: updateOperatorModel,
    bulkSummary: bulkSummary,
    bulkPay: bulkPay,
    materializeCurrent: materializeCurrent,
    materializeEarlyBatch: materializeEarlyBatch,
    cancelEarlyBatch: cancelEarlyBatch,
  };
})(window);
