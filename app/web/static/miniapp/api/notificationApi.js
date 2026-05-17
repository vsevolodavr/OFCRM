/* Stage 3 notification API facade. */
(function initNotificationApi(global) {
  if (global.NotificationApi) return;

  function adminNew() {
    return global.MiniAppApi.request(`/api/miniapp/admin/notifications?status=new&_ts=${Date.now()}`, { cache: "no-store" });
  }

  function operatorAll() {
    return global.MiniAppApi.request(`/api/miniapp/operator/notifications?status=all&_ts=${Date.now()}`, { cache: "no-store" });
  }

  function adminDismiss(id) {
    return global.MiniAppApi.request(`/api/miniapp/admin/notifications/${id}/dismiss`, { method: "POST" });
  }

  function operatorReadAll() {
    return global.MiniAppApi.request("/api/miniapp/operator/notifications/read-all", { method: "POST" });
  }

  function adminApprove(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/admin/notifications/${id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function adminReject(id, payload) {
    return global.MiniAppApi.request(`/api/miniapp/admin/notifications/${id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function adminHistory(query) {
    return global.MiniAppApi.request(`/api/miniapp/admin/notifications/history?${query.toString()}`, { cache: "no-store" });
  }

  function operatorHistory(query) {
    return global.MiniAppApi.request(`/api/miniapp/operator/notifications/history?${query.toString()}`, { cache: "no-store" });
  }

  global.NotificationApi = {
    adminNew: adminNew,
    operatorAll: operatorAll,
    adminDismiss: adminDismiss,
    operatorReadAll: operatorReadAll,
    adminApprove: adminApprove,
    adminReject: adminReject,
    adminHistory: adminHistory,
    operatorHistory: operatorHistory,
  };
})(window);
