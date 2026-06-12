/* Lazy-load Chart.js only when charts are needed. */
(function initChartLoader(global) {
  if (global.MiniAppChartLoader) return;

  let loadPromise = null;
  const CHART_URL = "https://cdn.jsdelivr.net/npm/chart.js@4.4.2/dist/chart.umd.min.js";

  function ensureChartJs() {
    if (global.Chart) return Promise.resolve(global.Chart);
    if (loadPromise) return loadPromise;
    loadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = CHART_URL;
      script.async = true;
      script.onload = () => resolve(global.Chart);
      script.onerror = () => reject(new Error("chart_js_load_failed"));
      document.head.appendChild(script);
    });
    return loadPromise;
  }

  global.MiniAppChartLoader = {
    ensureChartJs,
  };
})(window);
