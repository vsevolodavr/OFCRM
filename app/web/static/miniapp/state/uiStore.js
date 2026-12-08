/* Stage 3 UI state facade. */
(function initUiStore(global) {
  if (global.MiniAppUiStore) return;

  const uiKeys = [
    "page",
    "statsOp",
    "statsMode",
    "projTab",
    "projectPeopleTab",
    "managementTab",
    "managementSubtab",
    "salaryTab",
    "expensesViewMode",
    "expensesViewMonth",
    "expensesViewYear",
    "payoutFilter",
    "analyticsTab",
    "analyticsPeriod",
    "analyticsOpId",
    "analyticsCustomFrom",
    "analyticsCustomTo",
    "incomeHistoryOpen",
    "incomeFormOpen",
    "expensesMonthOffset",
    "analyticsDetailOpen",
    "analyticsDetailMonthOffset",
    "opStatsDetailOpen",
    "opStatsDetailMonthOffset",
  ];

  function snapshot(legacy) {
    const src = legacy || {};
    const ui = {};
    uiKeys.forEach(function copyKey(key) {
      ui[key] = src[key];
    });
    return ui;
  }

  function bind(legacy) {
    const next = snapshot(legacy);
    if (global.MiniAppStore) global.MiniAppStore.patchUi(next);
    return next;
  }

  global.MiniAppUiStore = {
    keys: uiKeys.slice(),
    snapshot: snapshot,
    bind: bind,
  };
})(window);
