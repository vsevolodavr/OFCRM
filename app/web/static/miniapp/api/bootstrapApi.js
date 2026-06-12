/* Bootstrap API facade. */
(function initBootstrapApi(global) {
  if (global.BootstrapApi) return;

  global.BootstrapApi = {
    load() {
      return global.MiniAppApi.get("/api/miniapp/bootstrap");
    },
  };
})(window);
