/* Page controller with route versioning and legacy render adapters. */
(function initRouter(global) {
  if (global.MiniAppPageController) return;

  let current = "stats";
  let routeVersion = 0;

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
  }

  function renderCached(route) {
    const page = String(route || current);
    if (page === "dashboard") {
      if (typeof global.isCurrentOwner === "function" && global.isCurrentOwner()) {
        if (typeof global.renderOwnerDashboard === "function") global.renderOwnerDashboard();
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

  function hasRouteData(route) {
    const page = String(route || current);
    if (page === "dashboard") return true;
    if (page === "stats") return !!global.S?.teamDashboardLoaded;
    if (page === "income") return queryReady("incomeSummary") || Array.isArray(global.INCOME_HISTORY);
    if (page === "salary") {
      return queryReady("payrollSummary") || !!global.MY_PAYROLL || Array.isArray(global.OPERATOR_PAYROLL);
    }
    if (page === "analytics") {
      return queryReady("analyticsSummary") || Array.isArray(global.INCOME_HISTORY);
    }
    if (page === "profile") return true;
    if (page === "project") return queryReady("people") || Array.isArray(global.OPS);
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

  function rerenderWhenCurrent(page, promise) {
    promise.then(() => {
      if (global.MiniAppPageController?.current?.() === page) renderCached(page);
    }).catch(() => null);
  }

  async function loadRoute(route, opts) {
    const options = opts || {};
    const page = String(route || current);
    const jobs = [];
    const lazyJobs = [];

    if (page === "stats") {
      jobs.push(global.loadTeamsDomain?.(!!options.force));
      jobs.push(global.loadGoalsDomain?.(!!options.force));
    }
    if (page === "income") {
      jobs.push(global.loadIncomeSummaryDomain?.(!!options.force));
      if (!global.S?.isAdmin) jobs.push(global.loadProfileSummaryDomain?.(!!options.force));
      jobs.push(global.loadPaymentRequisites?.(global.S?.isAdmin));
      lazyJobs.push(global.loadIncomeHistoryDomain?.(!!options.force));
      lazyJobs.push(global.loadShiftsDomain?.(!!options.force));
    }
    if (page === "project") {
      jobs.push(global.loadPeopleDomain?.(!!options.force));
      lazyJobs.push(global.loadShiftsDomain?.(!!options.force));
      lazyJobs.push(global.loadKpiGoals?.());
    }
    if (page === "salary") {
      jobs.push(global.loadPayrollSummaryDomain?.(!!options.force));
      if (typeof global.canManagePayroll === "function" && global.canManagePayroll()) {
        jobs.push(global.loadPeopleDomain?.(!!options.force));
      } else {
        lazyJobs.push(global.loadMyPayroll?.());
      }
    }
    if (page === "profile") {
      jobs.push(global.loadProfileSummaryDomain?.(!!options.force));
      if (global.S?.isAdmin) {
        lazyJobs.push(global.loadIncomeHistoryDomain?.(!!options.force));
        lazyJobs.push(global.loadNotificationsDomain?.(!!options.force));
      } else {
        lazyJobs.push(global.loadMyPayroll?.());
        lazyJobs.push(global.loadNotificationsDomain?.(!!options.force));
        lazyJobs.push(global.loadShiftsDomain?.(!!options.force));
      }
    }
    if (page === "analytics") {
      jobs.push(global.loadAnalyticsSummaryDomain?.(!!options.force));
      if (global.S?.isAdmin && typeof global.canManagePayroll === "function" && global.canManagePayroll()) {
        jobs.push(global.loadPayrollSummaryDomain?.(!!options.force));
      }
      lazyJobs.push(global.loadIncomeHistoryDomain?.(!!options.force));
    }

    const criticalPromise = Promise.all(normalizeJobs(jobs));
    rerenderWhenCurrent(page, criticalPromise);

    criticalPromise.then(() => {
      const lazyPromise = Promise.all(normalizeJobs(lazyJobs));
      rerenderWhenCurrent(page, lazyPromise);
    }).catch(() => null);

    const result = await Promise.race([
      criticalPromise,
      routeLoadTimeout(options.timeoutMs || 3500),
    ]);
    return result !== "__route_timeout__";
  }

  async function go(route, opts) {
    const page = String(route || "stats");
    const options = opts || {};

    if (page !== "income" && global.S?.operatorRequisitesOpen && typeof global.closeOperatorCryptoRequisites === "function") {
      global.closeOperatorCryptoRequisites();
    }
    if (typeof global.clearSubpageStack === "function") global.clearSubpageStack();

    if (!global.S?.isAdmin && page === "profile" && typeof global.markOperatorNotificationsSeenOnOpen === "function") {
      global.markOperatorNotificationsSeenOnOpen();
    }

    if (page === "dashboard" && typeof global.isCurrentOwner === "function" && !global.isCurrentOwner()) {
      return go("stats", options);
    }
    if (page === "salary" && typeof global.canManagePayroll === "function" && !global.canManagePayroll()) {
      return go("stats", options);
    }

    current = page;
    const version = bumpVersion();
    showRoute(page);
    renderCached(page);

    const loadPromise = loadRoute(page, options);
    if (options.awaitLoad) {
      await loadPromise;
      if (isCurrent(page, version)) renderCached(page);
    } else {
      loadPromise.then(() => {
        if (isCurrent(page, version)) renderCached(page);
      }).catch(() => null);
    }

    if (!global.S?.isAdmin && page === "profile" && typeof global.buildNav === "function") {
      global.buildNav();
    }

    return version;
  }

  async function refreshCurrent(opts) {
    const options = opts || {};
    const version = currentVersion();
    await loadRoute(current, { force: true, ...options });
    if (isCurrent(current, version)) renderCached(current);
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
  };
})(window);
