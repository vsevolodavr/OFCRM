/* Page controller with route versioning and legacy render adapters. */
(function initRouter(global) {
  if (global.MiniAppPageController) return;

  let current = "stats";
  let routeVersion = 0;
  const SCREEN_ROUTES = new Set(["stats", "salary", "analytics", "income", "profile", "project", "dashboard"]);

  function bumpVersion() {
    routeVersion += 1;
    return routeVersion;
  }

  function currentRoute() {
    return current;
  }

  function currentVersion() {
    return routeVersion;
  }

  function isCurrent(route, version) {
    return current === route && routeVersion === version;
  }

  function showRoute(route) {
    const page = String(route || "stats");
    if (global.S) global.S.page = page;
    global.MiniAppUiStore?.bind(global.S);
    global.MiniAppRouter?.go?.(page);
    document.querySelectorAll(".page").forEach((el) => el.classList.remove("active"));
    document.getElementById("page-" + page)?.classList.add("active");
    document.querySelectorAll(".ni").forEach((el) => el.classList.remove("active"));
    document.getElementById("ni-" + page)?.classList.add("active");
    if (typeof global.AppBackground !== "undefined") global.AppBackground.syncPage(page);
    if (page === "income" && typeof global.renderIncome === "function") {
      try { global.renderIncome(); } catch (_e) {}
    }
  }

  function renderCached(route) {
    const page = String(route || current);
    if (page === "dashboard") {
      if (global.__ownerDashApplying) return;
      if (global.S?.isAdmin && typeof global.renderOwnerDashboard === "function") {
        global.renderOwnerDashboard();
      } else {
        return global.MiniAppPageController.go("stats");
      }
      return;
    }
    if (page === "stats" && typeof global.renderStats === "function") global.renderStats();
    if (page === "income" && typeof global.renderIncome === "function") global.renderIncome();
    if (page === "salary" && typeof global.renderSalary === "function") global.renderSalary();
    if (page === "project" && typeof global.renderProject === "function") global.renderProject();
    if (page === "profile" && typeof global.renderProfile === "function") global.renderProfile();
    if (page === "analytics" && typeof global.renderAnalytics === "function") global.renderAnalytics();
    if (page === "wiki" && typeof global.renderWiki === "function") global.renderWiki();
  }

  function queryReady(key) {
    const store = global.MiniAppStore && global.MiniAppStore.getState && global.MiniAppStore.getState();
    const entry = store && store.queries ? store.queries[key] : null;
    return !!(entry && entry.status === "ready");
  }

  function _incomeVmReady(vm) {
    if (!vm || !vm.ok) return false;
    if (typeof global.incomeScreenReady === "function") return global.incomeScreenReady(vm);
    return !!(vm.people && Array.isArray(vm.people.models) && vm.shift);
  }

  function screenReady(route) {
    const page = String(route || current);
    const entry = global.MiniAppStore?.getScreenData?.(page);
    if (page === "income") {
      if (entry && entry.status === "ready" && _incomeVmReady(entry.vm)) return true;
      const cached = global.MiniAppQueryClient?.getData?.("screen:income");
      return _incomeVmReady(cached);
    }
    if (page === "analytics") {
      const legacyVm = typeof global.getAnalyticsScreenVm === "function"
        ? global.getAnalyticsScreenVm()
        : null;
      if (legacyVm && typeof global.analyticsScreenReady === "function") {
        return global.analyticsScreenReady(legacyVm);
      }
      if (legacyVm && legacyVm.ok && legacyVm.totals) return true;
    }
    if (!entry || entry.status !== "ready" || !entry.vm || !entry.vm.ok) return false;
    if (page === "stats") {
      if (!global.S?.isAdmin && entry.vm.operator) return !!(entry.vm.operator_progress && entry.vm.income_analytics);
      return !!(entry.vm.teams);
    }
    if (page === "salary") {
      if (typeof global.salaryScreenReady === "function") {
        return global.salaryScreenReady(entry.vm);
      }
      if (entry.vm.payroll) return true;
      if (entry.vm.meta && entry.vm.meta.payroll_ready === true) return true;
      return false;
    }
    if (page === "analytics") {
      if (typeof global.analyticsScreenReady === "function") {
        return global.analyticsScreenReady(entry.vm);
      }
      if (typeof global.analyticsVmMatchesPeriod === "function") {
        return global.analyticsVmMatchesPeriod(entry.vm, global.S?.analyticsPeriod || "month");
      }
      return !!(entry.vm.totals);
    }
    if (page === "income") {
      if (typeof global.incomeScreenReady === "function") return global.incomeScreenReady(entry.vm);
      return !!(entry.vm.totals);
    }
    if (page === "profile") {
      if (typeof global.profileScreenReady === "function") return global.profileScreenReady(entry.vm);
      if (global.S?.isAdmin) return !!(entry.vm.notifications);
      return !!(entry.vm.notifications || entry.vm.payroll);
    }
    if (page === "project") return !!(entry.vm.people);
    if (page === "dashboard") {
      if (typeof global.dashboardScreenReady === "function") {
        return global.dashboardScreenReady(entry.vm);
      }
      return !!(entry.vm.radar && entry.vm.snapshot && entry.vm.waterfall);
    }
    return true;
  }

  function hasRouteData(route) {
    const page = String(route || current);
    if (SCREEN_ROUTES.has(page) && screenReady(page)) return true;
    if (page === "stats") return screenReady("stats");
    if (page === "income") return screenReady("income");
    if (page === "salary") return screenReady("salary");
    if (page === "analytics") return screenReady("analytics");
    if (page === "profile") return screenReady("profile");
    if (page === "project") return screenReady("project");
    return true;
  }

  function renderRouteLoading(route) {
    const page = String(route || current);
    const el = document.getElementById("page-" + page);
    if (!el) return;
    el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка данных...</div></div>`;
  }

  function routeLoadTimeout(ms) {
    return new Promise((resolve) => {
      setTimeout(() => resolve("__route_timeout__"), Number(ms || 3500));
    });
  }

  function normalizeJobs(jobs) {
    return jobs
      .filter(Boolean)
      .map((job) => Promise.resolve(job).catch(() => null));
  }

  function routeTimeoutMs(route) {
    const page = String(route || current);
    if (page === "salary") return 90000;
    if (page === "income") return 8000;
    if (SCREEN_ROUTES.has(page)) return 20000;
    return 8000;
  }

  function finishRouteRender(route, version) {
    const page = String(route || current);
    if (!isCurrent(page, version)) return;
    if (SCREEN_ROUTES.has(page)) {
      renderCached(page);
      return;
    }
    renderRouteOrLoading(page);
  }

  function renderRouteOrLoading(route) {
    const page = String(route || current);
    if (SCREEN_ROUTES.has(page)) {
      renderCached(page);
      return;
    }
    if (hasRouteData(page)) renderCached(page);
    else renderRouteLoading(page);
  }

  function scheduleScreenRetry(route, version, attempt) {
    const page = String(route || current);
    const tries = Number(attempt || 0);
    const maxTries = page === "income" ? 2 : 4;
    if (!SCREEN_ROUTES.has(page) || screenReady(page) || tries >= maxTries) return;
    setTimeout(() => {
      if (!isCurrent(page, version) || screenReady(page)) return;
      if (typeof global._screenQueryKey === "function") {
        global.MiniAppQueryClient?.invalidate?.(global._screenQueryKey(page));
      } else {
        global.MiniAppQueryClient?.invalidate?.("screen:" + page);
      }
      const reload = typeof global.ensureScreenLoaded === "function"
        ? global.ensureScreenLoaded(page, { tries: 1, force: true, keepStale: true })
        : global.loadScreenData?.(page, { force: true, keepStale: true });
      Promise.resolve(reload)
        .then(() => finishRouteRender(page, version))
        .catch(() => {
          if (!isCurrent(page, version)) return;
          scheduleScreenRetry(route, version, tries + 1);
        });
    }, page === "income" ? (tries === 0 ? 500 : 1200) : (tries === 0 ? 1200 : 2500));
  }

  function rerenderWhenCurrent(page, version, promise) {
    promise.then(() => {
      finishRouteRender(page, version);
    }).catch(() => {
      if (isCurrent(page, version)) finishRouteRender(page, version);
    });
  }

  // Lists that every visit of a page used to reload: at most once per ttl unless forced.
  const lastLoad = {};
  function once(name, ttlMs, force) {
    const now = Date.now();
    if (!force && now - (lastLoad[name] || 0) < ttlMs) return false;
    lastLoad[name] = now;
    return true;
  }

  async function loadRoute(route, opts) {
    const options = opts || {};
    const page = String(route || current);
    const version = options.routeVersion;
    const skipIntermediateRerender = !!options.skipIntermediateRerender;
    const jobs = [];
    const lazyJobs = [];

    if (SCREEN_ROUTES.has(page) && page !== "analytics") {
      const screenForce = !!options.force || !screenReady(page);
      if (typeof global.ensureScreenLoaded === "function") {
        const incomeOpts = page === "income"
          ? {
              tries: 1,
              force: screenForce,
              delayMs: 0,
              keepStale: true,
              priority: options.priority,
              timeoutMs: options.timeoutMs,
            }
          : {
              tries: 1,
              force: screenForce,
              delayMs: 800,
              keepStale: true,
              priority: options.priority,
              timeoutMs: options.timeoutMs,
            };
        jobs.push(global.ensureScreenLoaded(page, incomeOpts));
      } else {
        jobs.push(global.loadScreenData?.(page, {
          force: screenForce,
          priority: options.priority,
          timeoutMs: options.timeoutMs,
        }));
      }
    }
    if (page === "analytics") {
      jobs.push(Promise.resolve(global.loadIncomeHistoryDomain?.(!!options.force)).catch(() => null));
      if (global.S?.isAdmin && once("expenses", 30000, options.force)) {
        jobs.push(Promise.resolve(global.loadExpenses?.()).catch(() => null));
      }
    }
    if (page === "income") {
      if (!global.S?.isAdmin) {
        const shiftKnown = !!(
          global.S?.shiftSession?.started_at
          || (typeof global.normalizeShiftStartMs === "function" && global.normalizeShiftStartMs(global.S?.shiftStart) != null)
          || global.getIncomeScreenVmFull?.()?.shift?.session?.started_at
        );
        if (!shiftKnown) {
          jobs.push(Promise.resolve(global.loadShiftSession?.()).catch(() => null));
        }
      }
      if (global.S?.isAdmin) {
        jobs.push(global.loadPaymentRequisites?.(true));
        lazyJobs.push(global.loadIncomeHistoryDomain?.(!!options.force));
      }
    }
    if (page === "project") {
      jobs.push(Promise.resolve(global.loadShiftsDomain?.(!!options.force)).catch(() => null));
      if (once("kpiGoals", 30000, options.force)) lazyJobs.push(global.loadKpiGoals?.());
    }
    if (page === "profile") {
      if (global.S?.isAdmin) {
        lazyJobs.push(global.loadIncomeHistoryDomain?.(!!options.force));
        lazyJobs.push(global.loadNotificationsDomain?.(!!options.force));
      } else {
        lazyJobs.push(global.loadNotificationsDomain?.(!!options.force));
      }
    }
    if (page === "analytics") {
      const tab = global.S?.analyticsTab || "finance";
      const needsEntries = tab === "operators" || tab === "models";
      if (needsEntries) {
        lazyJobs.push(global.loadIncomeHistoryDomain?.(!!options.force));
      }
    }

    const criticalPromise = Promise.all(normalizeJobs(jobs));
    if (version != null && !skipIntermediateRerender) {
      rerenderWhenCurrent(page, version, criticalPromise);
    }

    criticalPromise.then(() => {
      if (version != null && !isCurrent(page, version)) return;
      const lazyPromise = Promise.all(normalizeJobs(lazyJobs));
      if (version != null) {
        rerenderWhenCurrent(page, version, lazyPromise);
      }
    }).catch(() => null);

    const result = await Promise.race([
      criticalPromise,
      routeLoadTimeout(options.timeoutMs || routeTimeoutMs(page)),
    ]);

    if (SCREEN_ROUTES.has(page) && version != null && isCurrent(page, version) && !screenReady(page)) {
      scheduleScreenRetry(page, version);
    }

    return result !== "__route_timeout__";
  }

  async function go(route, opts) {
    let page = String(route || "stats");
    const options = opts || {};

    if (page === "profile" && global.S?.isAdmin) {
      global.S.managementTab = "journal";
      global.S.managementSubtab = "";
      page = "project";
    }
    if (page !== "income" && global.S?.operatorRequisitesOpen && typeof global.closeOperatorCryptoRequisites === "function") {
      global.closeOperatorCryptoRequisites();
    }
    if (typeof global.clearSubpageStack === "function") global.clearSubpageStack();

    if (!global.S?.isAdmin && page === "profile" && typeof global.markOperatorNotificationsSeenOnOpen === "function") {
      global.markOperatorNotificationsSeenOnOpen();
    }

    if (page === "dashboard" && !global.S?.isAdmin) {
      return go("stats", options);
    }
    if (page === "dashboard") {
      const dashEntry = global.MiniAppStore?.getScreenData?.("dashboard");
      const dashErr = dashEntry?.error;
      const staleForbidden = dashErr && (Number(dashErr.status || 0) === 403 || String(dashErr.code || dashErr.message || "") === "forbidden");
      if (staleForbidden && typeof global.invalidateDashboardScreenCache === "function") {
        global.invalidateDashboardScreenCache();
      }
    }
    if (page === "salary" && typeof global.canManagePayroll === "function" && !global.canManagePayroll()) {
      return go("stats", options);
    }

    current = page;
    const version = bumpVersion();
    showRoute(page);
    if (page === "analytics" && typeof global.showAnalyticsPageLoading === "function") {
      global.showAnalyticsPageLoading();
    }
    renderRouteOrLoading(page);

    const loadPromise = loadRoute(page, { ...options, routeVersion: version });
    if (options.awaitLoad) {
      if (global.MiniAppPerf) global.MiniAppPerf.mark("route:" + page + ":critical:start");
      await loadPromise.catch(() => null);
      finishRouteRender(page, version);
      if (global.MiniAppPerf) global.MiniAppPerf.measure("route:" + page + ":critical", "route:" + page + ":critical:start");
    } else {
      loadPromise
        .then(() => finishRouteRender(page, version))
        .catch(() => {
          if (isCurrent(page, version)) finishRouteRender(page, version);
        });
    }

    if (!global.S?.isAdmin && page === "profile" && typeof global.buildNav === "function") {
      global.buildNav();
    }

    return version;
  }

  async function refreshCurrent(opts) {
    const options = opts || {};
    const version = currentVersion();
    await loadRoute(current, { force: true, routeVersion: version, ...options });
    finishRouteRender(current, version);
  }

  global.MiniAppRouter = {
    current: currentRoute,
    go: (route) => { current = String(route || "stats"); return current; },
  };

  global.MiniAppPageController = {
    go,
    current: currentRoute,
    version: currentVersion,
    isCurrent,
    showRoute,
    renderCached,
    loadRoute,
    refreshCurrent,
    hasRouteData,
    screenReady,
  };
})(window);
