/* Stage 3 expense API facade. */
(function initExpenseApi(global) {
  if (global.ExpenseApi) return;

  function list(monthKey) {
    const q = monthKey ? `?month=${encodeURIComponent(monthKey)}&_ts=${Date.now()}` : `?_ts=${Date.now()}`;
    return global.MiniAppApi.request(`/api/miniapp/expenses${q}`, { cache: "no-store" });
  }

  function create(payload) {
    return global.MiniAppApi.request("/api/miniapp/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  function remove(expenseId) {
    const id = encodeURIComponent(String(expenseId || "").trim());
    return global.MiniAppApi.request(`/api/miniapp/expenses/${id}/delete`, { method: "POST" });
  }

  global.ExpenseApi = {
    list: list,
    create: create,
    remove: remove,
  };
})(window);
