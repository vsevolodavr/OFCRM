/* Domain keys and TTL defaults for miniapp query layer. */
(function initDomainRegistry(global) {
  if (global.MiniAppDomainRegistry) return;

  const DOMAINS = {
    people: { key: "people", ttlMs: 30000 },
    income: { key: "income", ttlMs: 15000 },
    teams: { key: "teams", ttlMs: 20000 },
    goals: { key: "goals", ttlMs: 30000 },
    shifts: { key: "shifts", ttlMs: 20000 },
    payroll: { key: "payroll", ttlMs: 30000 },
    insights: { key: "insights", ttlMs: 30000 },
    notifications: { key: "notifications", ttlMs: 10000 },
    requisites: { key: "requisites", ttlMs: 60000 },
    bootstrap: { key: "bootstrap", ttlMs: 15000 },
    screenStats: { key: "screen:stats", ttlMs: 30000 },
    screenSalary: { key: "screen:salary", ttlMs: 30000 },
    screenAnalytics: { key: "screen:analytics", ttlMs: 30000 },
    screenIncome: { key: "screen:income", ttlMs: 30000 },
    screenProfile: { key: "screen:profile", ttlMs: 15000 },
    screenProject: { key: "screen:project", ttlMs: 30000 },
    screenDashboard: { key: "screen:dashboard", ttlMs: 30000 },
  };

  global.MiniAppDomainRegistry = {
    domains: DOMAINS,
    keys: Object.keys(DOMAINS),
    get(name) {
      return DOMAINS[name] || null;
    },
  };
})(window);
