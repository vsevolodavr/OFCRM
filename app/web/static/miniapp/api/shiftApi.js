/* Stage 3 shift API facade. */
(function initShiftApi(global) {
  if (global.ShiftApi) return;

  function list(range) {
    const from = encodeURIComponent((range && range.from) || "");
    const to = encodeURIComponent((range && range.to) || "");
    return global.MiniAppApi.request(`/api/miniapp/shifts?from=${from}&to=${to}&_ts=${Date.now()}`, { cache: "no-store" });
  }

  function getSession() {
    return global.MiniAppApi.request(`/api/miniapp/shifts/session?_ts=${Date.now()}`, { cache: "no-store" });
  }

  function openSession() {
    return global.MiniAppApi.request("/api/miniapp/shifts/session/open", { method: "POST" });
  }

  function closeSession(payload) {
    return global.MiniAppApi.request("/api/miniapp/shifts/session/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function submit(payload) {
    return global.MiniAppApi.request("/api/miniapp/shifts/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function approveSubmission(id) {
    return global.MiniAppApi.request(`/api/miniapp/shifts/submissions/${id}/approve`, { method: "POST" });
  }

  function rejectSubmission(id) {
    return global.MiniAppApi.request(`/api/miniapp/shifts/submissions/${id}/reject`, { method: "POST" });
  }

  global.ShiftApi = {
    list: list,
    getSession: getSession,
    openSession: openSession,
    closeSession: closeSession,
    submit: submit,
    approveSubmission: approveSubmission,
    rejectSubmission: rejectSubmission,
  };
})(window);
