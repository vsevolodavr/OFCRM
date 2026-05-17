/* Stage 3 formatting helpers facade. */
(function initFormatService(global) {
  if (global.MiniAppFormat) return;
  function money(value) {
    const n = Number(value || 0);
    if (!Number.isFinite(n)) return "$0.00";
    return "$" + n.toFixed(2);
  }
  function shortDate(value) {
    const d = value ? new Date(value) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("ru-RU");
  }
  global.MiniAppFormat = { money: money, shortDate: shortDate };
})(window);
