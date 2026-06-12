/* Lazy-load Chart.js only when charts are needed. */
(function initChartLoader(global) {
  if (global.MiniAppChartLoader) return;

  let loadPromise = null;
  const CHART_URL = "/static/miniapp/vendor/chart.umd.min.js";
  const CHART_CDN_FALLBACK = "https://cdn.jsdelivr.net/npm/chart.js@4.4.2/dist/chart.umd.min.js";

  function ensureChartJs() {
    if (global.Chart) return Promise.resolve(global.Chart);
    if (loadPromise) return loadPromise;
    loadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.async = true;
      script.onload = () => resolve(global.Chart);
      script.onerror = () => {
        if(script.dataset.fallback !== "1"){
          script.dataset.fallback = "1";
          script.src = CHART_CDN_FALLBACK;
          return;
        }
        reject(new Error("chart_js_load_failed"));
      };
      script.src = CHART_URL;
      document.head.appendChild(script);
    });
    return loadPromise;
  }

  global.MiniAppChartLoader = {
    ensureChartJs,
  };
})(window);
