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

  // Spec item 6: expense categories in settings.
  function post(url, payload) {
    return global.MiniAppApi.request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }
  function categories() {
    return global.MiniAppApi.request(`/api/miniapp/expense-categories?_ts=${Date.now()}`, { cache: "no-store" });
  }
  function createCategory(name) {
    return post("/api/miniapp/expense-categories", { name: name });
  }
  function updateCategory(id, payload) {
    return post(`/api/miniapp/expense-categories/${encodeURIComponent(String(id || ""))}`, payload);
  }
  function deleteCategory(id) {
    return post(`/api/miniapp/expense-categories/${encodeURIComponent(String(id || ""))}/delete`, {});
  }
  function reorderCategories(ids) {
    return post("/api/miniapp/expense-categories/order", { ids: ids || [] });
  }

  global.ExpenseApi = {
    list: list,
    create: create,
    remove: remove,
    categories: categories,
    createCategory: createCategory,
    updateCategory: updateCategory,
    deleteCategory: deleteCategory,
    reorderCategories: reorderCategories,
  };
})(window);
