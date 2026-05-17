/* Stage 3 auth API facade. */
(function initAuthApi(global) {
  if (global.AuthApi) return;

  function login(initData) {
    return global.MiniAppApi.request("/api/miniapp/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ init_data: String(initData || "") }),
      cache: "no-store",
    });
  }

  global.AuthApi = {
    login: login,
  };
})(window);
