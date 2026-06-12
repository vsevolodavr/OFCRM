(function initInsightData(global) {
  const CACHE_MS = (global.InsightConfig && global.InsightConfig.CACHE_MS) || 30000;

  function appState() {
    return global.getInsightAppState ? global.getInsightAppState() : (global.S || {});
  }

  function monthStartIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  }

  function cacheKey(ctx, period, sectionId) {
    return [
      sectionId || "all",
      ctx.page,
      ctx.leaderboardScope,
      ctx.leaderboardTeamId || "all",
      ctx.achievementsScope,
      ctx.achievementsTeamId || "all",
      ctx.riskTeamId || "all",
      period || "day",
    ].join(":");
  }

  function getCached(key) {
    const st = appState();
    st.insightCache = st.insightCache || {};
    const cached = st.insightCache[key];
    if (cached && (Date.now() - Number(cached.ts || 0)) < CACHE_MS) return cached.data;
    return null;
  }

  function setCached(key, data) {
    const st = appState();
    st.insightCache = st.insightCache || {};
    st.insightCache[key] = { ts: Date.now(), data };
  }

  function invalidateInsightCache(sectionId) {
    const st = appState();
    if (!st.insightCache) return;
    if (!sectionId) {
      st.insightCache = {};
      return;
    }
    const prefix = `${sectionId}:`;
    Object.keys(st.insightCache).forEach((k) => {
      if (k.startsWith(prefix) || k.startsWith("all:")) delete st.insightCache[k];
    });
  }

  async function fetchLeaderboard(ctx, period) {
    const r = await global.TeamApi.leaderboard(period || "day", ctx.leaderboardScope, ctx.leaderboardTeamId);
    const j = await r.json().catch(() => ({ ok: false }));
    return { leaderboard: j.ok ? (j.items || []) : [] };
  }

  function achievementScopes(ctx) {
    const achScope = ctx.achievementsScope || "team";
    const scopes = [];
    if (ctx.achievementsToggle) {
      scopes.push(achScope);
    } else if (achScope === "agency" || ctx.leaderboardScope === "agency") {
      scopes.push("agency");
    } else {
      scopes.push("team");
    }
    return scopes;
  }

  async function fetchAchievements(ctx, opts) {
    const achScope = ctx.achievementsScope || "team";
    const teamId = achScope === "team" ? ctx.achievementsTeamId : null;
    const since = (opts && opts.carouselOnly) ? monthStartIso() : null;
    const activityPromise = global.TeamApi.activityFeed({
      teamId,
      limit: (opts && opts.limit) || 25,
      scope: achScope,
      since,
    }).then((r)=>r.json().catch(() => ({ ok: false })));

    const bestChecksPromise = global.TeamApi.bestChecks
      ? global.TeamApi.bestChecks({
        teamId: achScope === "team" ? ctx.achievementsTeamId : null,
        scopes: achievementScopes(ctx).join(","),
      }).then((r)=>r.json().catch(() => ({ ok: false })))
      : Promise.resolve({ ok: false });

    const [j, bcJ] = await Promise.all([activityPromise, bestChecksPromise]);
    const activity = j.ok ? (j.items || []) : [];
    const bestChecks = bcJ.ok ? (bcJ.items || []) : [];

    return { activity, bestChecks };
  }

  async function fetchRisk(ctx) {
    const r = await global.TeamApi.riskSummary(ctx.riskTeamId);
    const j = await r.json().catch(() => ({ ok: false }));
    return { risk: j.ok ? (j.items || []) : [] };
  }

  async function loadInsightSectionData(sectionId, ctx, period, opts) {
    const key = cacheKey(ctx, period, sectionId);
    const skipCache = opts && opts.skipCache;
    const hit = skipCache ? null : getCached(key);
    if (hit) return hit;

    let data = {};
    if (sectionId === "leaderboard") {
      data = await fetchLeaderboard(ctx, period);
    } else if (sectionId === "achievements") {
      data = await fetchAchievements(ctx, { carouselOnly: true, limit: 25 });
    } else if (sectionId === "risk") {
      data = await fetchRisk(ctx);
    }
    if (!skipCache) setCached(key, data);
    return data;
  }

  async function loadInsights(ctx, period, opts) {
    const key = cacheKey(ctx, period, "all");
    const skipCache = opts && opts.skipCache;
    const hit = skipCache ? null : getCached(key);
    if (hit) return hit;

    const sections = ctx.sections || [];
    const tasks = [];

    if (sections.includes("leaderboard")) {
      tasks.push(fetchLeaderboard(ctx, period));
    } else {
      tasks.push(Promise.resolve({ leaderboard: [] }));
    }

    if (sections.includes("achievements")) {
      tasks.push(fetchAchievements(ctx, { carouselOnly: true, limit: 25 }));
    } else {
      tasks.push(Promise.resolve({ activity: [], bestChecks: [] }));
    }

    if (sections.includes("risk")) {
      tasks.push(fetchRisk(ctx));
    } else {
      tasks.push(Promise.resolve({ risk: [] }));
    }

    const parts = await Promise.all(tasks);
    const data = {
      leaderboard: parts[0].leaderboard,
      activity: parts[1].activity,
      bestChecks: parts[1].bestChecks || [],
      risk: parts[2].risk,
    };
    if (!skipCache) setCached(key, data);
    return data;
  }

  global.loadInsightData = loadInsights;
  global.loadInsightSectionData = loadInsightSectionData;
  global.invalidateInsightCache = invalidateInsightCache;
})(window);
