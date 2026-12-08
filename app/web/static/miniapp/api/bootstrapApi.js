/* Bootstrap API facade. */
(function initBootstrapApi(global) {
  if (global.BootstrapApi) return;

  global.BootstrapApi = {
    load() {
      return global.MiniAppApi.get("/api/miniapp/bootstrap?critical=1", {
        miniappPriority: "critical",
        miniappTimeoutMs: 12000,
      });
    },
  };
})(window);
