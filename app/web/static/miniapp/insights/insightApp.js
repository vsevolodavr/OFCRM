(function initInsightApp(global) {
  function getInsightAppState() {
    try {
      if (typeof S !== "undefined" && S) return S;
    } catch (_e) {}
    return global.S || {};
  }

  function insightFmtAmount(value) {
    try {
      if (typeof fmtA === "function") return fmtA(value);
    } catch (_e) {}
    if (typeof global.fmtA === "function") return global.fmtA(value);
    const n = Math.round(Number(value) || 0);
    return "$" + n.toLocaleString("ru");
  }

  global.getInsightAppState = getInsightAppState;
  global.insightFmtAmount = insightFmtAmount;

  global.findInsightBannerMount = function findInsightBannerMount(mountId) {
    if (typeof isSubpageStackActive === "function" && isSubpageStackActive()) {
      const panel = document.getElementById("subpage-panel");
      if (panel) {
        const inSub = panel.querySelector("#" + mountId);
        if (inSub) return inSub;
      }
    }
    return document.getElementById(mountId);
  };
})(window);
