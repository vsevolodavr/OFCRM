/* Dev-only performance marks for miniapp startup and route loading. */
(function initPerf(global) {
  if (global.MiniAppPerf) return;

  const marks = {};
  const apiLog = [];
  let criticalApiCount = 0;
  let contentMarked = false;
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

  function enabled() {
    try {
      if (global.location && String(global.location.search || "").includes("perf=1")) return true;
      if (global.localStorage && global.localStorage.getItem("miniapp_perf") === "1") return true;
    } catch (e) {}
    return false;
  }

  function mark(name) {
    const at = typeof performance !== "undefined" ? performance.now() : Date.now();
    marks[name] = at;
    if (enabled()) {
      console.log("[miniapp:perf] mark", name, (at - t0).toFixed(1) + "ms");
    }
  }

  function measure(label, startMark) {
    const at = typeof performance !== "undefined" ? performance.now() : Date.now();
    const start = marks[startMark];
    const delta = start != null ? at - start : 0;
    if (enabled()) {
      console.log("[miniapp:perf]", label, delta.toFixed(1) + "ms");
    }
    return delta;
  }

  function parseServerTiming(header) {
    const raw = String(header || "").trim();
    if (!raw) return null;
    const phases = {};
    raw.split(",").forEach((chunk) => {
      const bit = String(chunk || "").trim();
      if (!bit) return;
      const name = bit.split(";")[0].trim();
      const durMatch = bit.match(/dur=([0-9.]+)/);
      if (name) phases[name] = durMatch ? Number(durMatch[1]) : 0;
    });
    return phases;
  }

  function trackApi(url, ms, snapshot, serverTiming) {
    const entry = {
      url: String(url || ""),
      ms: Number(ms || 0),
      snapshot: snapshot || "",
      serverTiming: parseServerTiming(serverTiming),
    };
    apiLog.push(entry);
    if (!contentMarked) criticalApiCount += 1;
    if (enabled()) {
      console.log("[miniapp:perf] api", entry.url, entry.ms.toFixed(1) + "ms", entry.snapshot || "", entry.serverTiming || "");
    }
    return entry;
  }

  function markStatsContent() {
    if (contentMarked) return;
    contentMarked = true;
    mark("timeToStatsContent");
    measure("time to stats content", "initApp:start");
    if (enabled()) {
      console.log("[miniapp:perf] criticalApiCount", criticalApiCount);
      console.table(apiLog);
    }
  }

  function resetCriticalApiBudget() {
    criticalApiCount = 0;
    contentMarked = false;
  }

  global.MiniAppPerf = {
    mark,
    measure,
    marks,
    enabled,
    t0,
    trackApi,
    markStatsContent,
    resetCriticalApiBudget,
    apiLog,
  };
})(window);
