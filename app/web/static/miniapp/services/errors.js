/* Stage 3 error normalization facade. */
(function initErrorService(global) {
  if (global.MiniAppErrors) return;
  function normalize(err, fallback) {
    if (typeof err === "string" && err.trim()) return err;
    if (err && typeof err.message === "string" && err.message.trim()) return err.message;
    return fallback || "unknown_error";
  }
  global.MiniAppErrors = { normalize: normalize };
})(window);
