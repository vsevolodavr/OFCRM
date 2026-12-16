// ═══════════════════════════════════════════════════════════════
// ANALYTICS PAGE
// ═══════════════════════════════════════════════════════════════
let _aChartInst=null, _aOpChartInst=null, _aModChartInst=null;
let __analyticsModelsChartToken=0;
let __renderAnalyticsTimer=null;
let __renderAnalyticsToken=0;
let __analyticsSoftRefreshPromise=null;
let __analyticsTabDataLoading=false;

function analyticsPageLoadingHtml(message){
  const text=String(message||"Загрузка аналитики...");
  const safe=typeof escapeHtml==="function"?escapeHtml(text):text;
  return `<div class="analytics-page-loading card" style="margin:12px;padding:28px 16px;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:min(52vh,calc(100dvh - 160px))">
    <div class="spin" style="width:28px;height:28px;border-width:2px;margin:0 auto 14px"></div>
    <div style="text-align:center;color:var(--hint);font-size:13px;font-weight:700;line-height:1.45">${safe}</div>
  </div>`;
}
window.analyticsPageLoadingHtml = analyticsPageLoadingHtml;

function analyticsCollectAsyncJobs(){
  const jobs = [
    ensureAnalyticsIncomeEntries(),
    ensureAnalyticsResolvedEntries(false),
  ];
  if(S.analyticsTab === "operators" && typeof ensureDeletedOperatorsLoaded === "function"){
    jobs.push(ensureDeletedOperatorsLoaded().catch(()=>null));
  }
  if(S.analyticsTab === "models" && typeof ensureDeletedModelsLoaded === "function"){
    jobs.push(ensureDeletedModelsLoaded().catch(()=>null));
  }
  return jobs;
}

function analyticsRefreshAfterAsync(token){
  const needsEntries = analyticsNeedsIncomeEntries() && !analyticsHasOperatorsModelsEntries();
  if(needsEntries) __analyticsTabDataLoading = true;
  void Promise.all(analyticsCollectAsyncJobs()).then(()=>{
    if(token !== __renderAnalyticsToken || S.page !== "analytics") return;
    const el = document.getElementById("page-analytics");
    if(el) _paintAnalyticsPage(el);
  }).catch(()=>{
    if(token !== __renderAnalyticsToken || S.page !== "analytics") return;
    const el = document.getElementById("page-analytics");
    if(el) _paintAnalyticsPage(el);
  }).finally(()=>{
    if(token === __renderAnalyticsToken) __analyticsTabDataLoading = false;
  });
}

function analyticsHasOperatorsModelsEntries(){
  if(!S.isAdmin) return Array.isArray(INCOME_HISTORY) && INCOME_HISTORY.length > 0;
  const key = _analyticsResolvedEntriesKey();
  if(Array.isArray(S.analyticsResolvedEntries?.[key])) return true;
  return Array.isArray(INCOME_HISTORY) && INCOME_HISTORY.length > 0;
}

function analyticsOperatorsModelsDataPending(){
  if(!analyticsNeedsIncomeEntries()) return false;
  return __analyticsTabDataLoading;
}

function renderAnalyticsTabLoadingCard(){
  return `<div class="card" style="margin-bottom:12px;padding:24px 16px;text-align:center">
    <div class="spin" style="width:22px;height:22px;border-width:2px;margin:0 auto 10px"></div>
    <div style="font-size:12px;color:var(--hint);font-weight:700">Загрузка данных…</div>
  </div>`;
}

function _analyticsPageChrome(){
  const t=S.analyticsTab || "finance";
  const periodLabel=getPeriodLabel();
  const periods=[
    {id:"yesterday",label:"Вчера"},
    {id:"week",label:"Неделя"},
    {id:"month",label:"Месяц"},
  ];
  const detailBtn=t==="finance"?`<button class="analytics-quick-detail" onclick="S.analyticsDetailOpen=!S.analyticsDetailOpen; renderAnalytics();">${S.analyticsDetailOpen?"Скрыть детализацию":"Быстрая детализация"}</button>`:"";
  const periodPanel=S.analyticsFilterOpen ? `<div class="card analytics-period-panel">
    <div class="ct">Период аналитики</div>
    ${renderAnalyticsCalendarPicker()}
    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:12px;font-size:12px;color:var(--hint)">
      <span>С: <b style="color:var(--text)">${S.analyticsCustomFrom || "-"}</b></span>
      <span>По: <b style="color:var(--text)">${S.analyticsCustomTo || "-"}</b></span>
    </div>
    <button class="sheetbtn" onclick="applyCustomPeriod()">Применить период</button>
  </div>` : "";
  const filterBtn=`<div class="analytics-global-periods" style="display:flex;align-items:center;gap:6px;margin-bottom:10px">
    <button type="button" class="analytics-period-arrow" onclick="shiftAnalyticsGlobalPeriod(-1)" aria-label="Предыдущий период">‹</button>
    ${periods.map(p=>`<button onclick="setAnalyticsPeriod('${p.id}')" class="tab ${S.analyticsPeriod===p.id?"active":""}" style="flex:1;min-width:0;padding:10px 6px;font-size:12px">${p.label}</button>`).join("")}
    <button type="button" class="analytics-period-arrow" onclick="shiftAnalyticsGlobalPeriod(1)" aria-label="Следующий период">›</button>
    <button type="button" class="analytics-square-action" onclick="S.analyticsFilterOpen=!S.analyticsFilterOpen; renderAnalytics();" aria-label="Выбрать период" title="Период">📅</button>
    ${detailBtn ? `<button type="button" class="analytics-square-action" onclick="S.analyticsDetailOpen=!S.analyticsDetailOpen; renderAnalytics();" aria-label="Быстрая детализация" title="Быстрая детализация">⭐</button>` : ""}
  </div>
  ${periodPanel}
  ${t==="finance" && S.analyticsDetailOpen ? `<div class="card"><div id="analytics-finance-detail-calendar">${renderAnalyticsFinanceCalendar()}</div></div>` : ""}`;
  const tabs=`<div class="tabs analytics-section-tabs" style="margin-bottom:14px">
    <button class="tab ${t==="finance"?"active":""}" onclick="setAnalyticsTab('finance')">💰 Финансы</button>
    <button class="tab ${t==="operators"?"active":""}" onclick="setAnalyticsTab('operators')">👤 Операторы</button>
    <button class="tab ${t==="models"?"active":""}" onclick="setAnalyticsTab('models')">⭐ Модели</button>
  </div>`;
  return { filterBtn, tabs, t };
}

function showAnalyticsPageLoading(message){
  if(S.page!=="analytics") return;
  const el=document.getElementById("page-analytics");
  if(!el) return;
  if(analyticsCanSoftPaint()) return;
  const text=String(message||"Загрузка аналитики...");
  const safe=typeof escapeHtml==="function"?escapeHtml(text):text;
  const { filterBtn, tabs } = _analyticsPageChrome();
  const body=`<div class="analytics-page-loading card" style="margin:0;padding:28px 16px;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:min(40vh,320px)">
    <div class="spin" style="width:28px;height:28px;border-width:2px;margin:0 auto 14px"></div>
    <div style="text-align:center;color:var(--hint);font-size:13px;font-weight:700;line-height:1.45">${safe}</div>
  </div>`;
  el.innerHTML=`<div class="analytics-page-shell">${filterBtn}${tabs}${body}</div>`;
}
window.showAnalyticsPageLoading = showAnalyticsPageLoading;

function getPeriodLabel(){
  const p=S.analyticsPeriod;
  const shifted=Number(S.analyticsPeriodShift || 0) !== 0;
  const range=typeof getAnalyticsRange==="function" ? getAnalyticsRange() : null;
  const dateLabel=(d)=>d && !isNaN(d.getTime()) ? d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric"}) : "Период";
  if(p==="today") return shifted ? dateLabel(range?.from) : "Сегодня";
  if(p==="yesterday") return shifted ? dateLabel(range?.from) : "Вчера";
  if(p==="week") return shifted ? `${dateLabel(range?.from)} - ${dateLabel(range?.to)}` : "Эта неделя";
  if(p==="month"){
    const monthDate=range?.from || NOW;
    return monthDate.toLocaleString("ru",{month:"long",year:"numeric"});
  }
  if(p==="alltime") return "За все время";
  if(p==="prevmonth"){
    const d=new Date(NOW.getFullYear(),NOW.getMonth()-1,1);
    return d.toLocaleString("ru",{month:"long",year:"numeric"});
  }
  if(p==="custom" && S.analyticsCustomFrom) {
    const fmt=(v)=>{
      const d=_dateFromDM(v||"");
      return d ? d.toLocaleDateString("ru-RU") : v;
    };
    return `${fmt(S.analyticsCustomFrom)} - ${S.analyticsCustomTo?fmt(S.analyticsCustomTo):"..."}`;
  }
  return "Период";
}

function getPeriodDays(){
  const p=S.analyticsPeriod;
  const maxLen=Math.max(...OPS.map(o=>o.spark.length));
  function parseDM(v){
    const d=_dateFromDM(v||"");
    if(d) return Math.max(0, d.getDate()-1);
    const m=(v||"").match(/^(\d{1,2})\.(\d{1,2})$/);
    if(!m) return null;
    const day=Math.max(1,Math.min(31,parseInt(m[1],10)));
    return day-1;
  }
  if(p==="alltime") return Array.from({length:maxLen},(_,i)=>i);
  if(p==="today") return [DAY_OF_MONTH-1];
  if(p==="yesterday") return [Math.max(0,DAY_OF_MONTH-2)];
  if(p==="week"){
    const start=Math.max(0,DAY_OF_MONTH-7);
    return Array.from({length:DAY_OF_MONTH-start},(_,i)=>start+i);
  }
  if(p==="month") return Array.from({length:DAY_OF_MONTH},(_,i)=>i);
  if(p==="prevmonth"){
    const n=Math.max(1, new Date(NOW.getFullYear(), NOW.getMonth(), 0).getDate());
    const start=Math.max(0, maxLen-n);
    return Array.from({length:Math.min(n, maxLen-start)},(_,i)=>start+i);
  }
  if(p==="custom"){
    const from=parseDM(S.analyticsCustomFrom);
    const to=parseDM(S.analyticsCustomTo||S.analyticsCustomFrom);
    if(from==null || to==null) return Array.from({length:maxLen},(_,i)=>i);
    const a=Math.min(from,to), b=Math.max(from,to);
    return Array.from({length:b-a+1},(_,i)=>a+i);
  }
  return Array.from({length:DAY_OF_MONTH},(_,i)=>i);
}

function analyticsNeedsIncomeEntries(){
  const tab = S.analyticsTab || "finance";
  return tab === "operators" || tab === "models";
}

function ensureAnalyticsIncomeEntries(){
  if(!analyticsNeedsIncomeEntries()) return Promise.resolve(null);
  if(Array.isArray(INCOME_HISTORY) && INCOME_HISTORY.length) return Promise.resolve(INCOME_HISTORY);
  if(typeof loadIncomeHistoryDomain !== "function") return Promise.resolve(null);
  return Promise.resolve(loadIncomeHistoryDomain(false)).catch(()=>null);
}

function _analyticsMonthRange(monthDate){
  const y = monthDate.getFullYear();
  const m = monthDate.getMonth();
  const from = new Date(y, m, 1);
  const to = new Date(y, m + 1, 0);
  const fmt = (d)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  return { key: `${y}-${String(m+1).padStart(2,"0")}`, from: fmt(from), to: fmt(to) };
}

function _mergeAnalyticsDetailEntries(rows){
  if(!Array.isArray(rows) || !Array.isArray(INCOME_HISTORY)) return;
  const seen = new Set(INCOME_HISTORY.map(e=>String(e._uuid || e.id || "")));
  rows.forEach((row)=>{
    const id = String(row?._uuid || row?.id || "");
    if(id && seen.has(id)) return;
    if(id) seen.add(id);
    INCOME_HISTORY.push(row);
  });
}

function getAnalyticsDetailEntriesForMonth(monthDate){
  if(!monthDate || isNaN(monthDate.getTime())) return [];
  const range = _analyticsMonthRange(monthDate);
  S.analyticsDetailEntriesByMonth = S.analyticsDetailEntriesByMonth || {};
  S.analyticsDetailLoadingByMonth = S.analyticsDetailLoadingByMonth || {};
  if(Array.isArray(S.analyticsDetailEntriesByMonth[range.key])) return S.analyticsDetailEntriesByMonth[range.key];
  if(S.analyticsDetailLoadingByMonth[range.key]) return null;
  if(typeof IncomeApi === "undefined" || typeof IncomeApi.list !== "function") return [];
  S.analyticsDetailLoadingByMonth[range.key] = true;
  IncomeApi.list({ from: range.from, to: range.to })
    .then(r=>r.json().catch(()=>({})))
    .then((d)=>{
      const rows = Array.isArray(d.entries)
        ? d.entries.map(e=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e)
        : [];
      S.analyticsDetailEntriesByMonth[range.key] = rows;
      _mergeAnalyticsDetailEntries(rows);
    })
    .catch(()=>{ S.analyticsDetailEntriesByMonth[range.key] = []; })
    .finally(()=>{
      delete S.analyticsDetailLoadingByMonth[range.key];
      if(S.page === "analytics" && S.analyticsDetailOpen){
        const current = _analyticsMonthRange(new Date(NOW.getFullYear(), NOW.getMonth() + Math.min(0, S.analyticsDetailMonthOffset || 0), 1)).key;
        if(current === range.key) renderAnalyticsFinanceCalendarOnly();
      }
    });
  return null;
}

function _analyticsResolvedEntriesKey(){
  const periodKind = String(S.analyticsPeriod || "month");
  const { from, to } = getAnalyticsRange();
  return `${periodKind}|${from ? toIsoDate(from) : ""}|${to ? toIsoDate(to) : ""}`;
}

function ensureAnalyticsResolvedEntries(force=false){
  if(!S.isAdmin) return Promise.resolve(null);
  if(typeof IncomeApi === "undefined" || typeof IncomeApi.list !== "function") return Promise.resolve(null);
  const periodKind = String(S.analyticsPeriod || "month");
  const { from, to } = getAnalyticsRange();
  if(periodKind === "alltime" || !from || !to) return Promise.resolve(null);
  const key = _analyticsResolvedEntriesKey();
  S.analyticsResolvedEntries = S.analyticsResolvedEntries || {};
  S.analyticsResolvedEntriesLoading = S.analyticsResolvedEntriesLoading || {};
  if(!force && Array.isArray(S.analyticsResolvedEntries[key])) return Promise.resolve(S.analyticsResolvedEntries[key]);
  if(!force && S.analyticsResolvedEntriesLoading[key]) return S.analyticsResolvedEntriesLoading[key];
  const task = IncomeApi.list({ from: toIsoDate(from), to: toIsoDate(to) })
    .then((r)=>r.json().catch(()=>({})))
    .then((d)=>{
      const rows = Array.isArray(d.entries)
        ? d.entries.map((e)=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e)
        : [];
      S.analyticsResolvedEntries[key] = rows;
      _mergeAnalyticsDetailEntries(rows);
      return rows;
    })
    .catch(()=>{
      S.analyticsResolvedEntries[key] = [];
      return [];
    })
    .finally(()=>{
      delete S.analyticsResolvedEntriesLoading[key];
    });
  S.analyticsResolvedEntriesLoading[key] = task;
  return task;
}

function getAnalyticsApprovedEntries(opts={}){
  if(!S.isAdmin) return getApprovedEntries(opts);
  const key = _analyticsResolvedEntriesKey();
  const rows = S.analyticsResolvedEntries && Array.isArray(S.analyticsResolvedEntries[key])
    ? S.analyticsResolvedEntries[key]
    : null;
  if(Array.isArray(rows)) return _filterApprovedEntries(rows, null, null, opts);
  return getApprovedEntries(opts);
}

function renderAnalyticsFinanceCalendarOnly(){
  const el = document.getElementById("analytics-finance-detail-calendar");
  if(el){
    el.innerHTML = renderAnalyticsFinanceCalendar();
    return;
  }
  if(S.page === "analytics") renderAnalytics();
}

function shiftAnalyticsDetailMonth(delta){
  S.analyticsDetailMonthOffset = Math.min(0, (S.analyticsDetailMonthOffset || 0) + Number(delta || 0));
  renderAnalyticsFinanceCalendarOnly();
}

async function reloadAnalyticsScreen(force){
  const jobs = [];
  if(typeof loadIncomeHistoryDomain === "function"){
    jobs.push(Promise.resolve(loadIncomeHistoryDomain(!!force)).catch(()=>null));
  }
  jobs.push(Promise.resolve(ensureAnalyticsResolvedEntries(!!force)).catch(()=>null));
  if(typeof loadExpenses === "function"){
    jobs.push(Promise.resolve(loadExpenses()).catch(()=>null));
  }
  if(typeof ensureDeletedOperatorsLoaded === "function"){
    jobs.push(Promise.resolve(ensureDeletedOperatorsLoaded()).catch(()=>null));
  }
  await Promise.all(jobs);
  return typeof buildLegacyAnalyticsVm === "function" ? buildLegacyAnalyticsVm() : null;
}

function _legacyAnalyticsPayrollTotal(){
  const operatorTotal = (typeof OPERATOR_PAYROLL !== "undefined" && Array.isArray(OPERATOR_PAYROLL))
    ? OPERATOR_PAYROLL.reduce((sum, row)=>sum + Number(row?.base_amount ?? row?.total_amount ?? 0), 0)
    : 0;
  const modelTotal = (typeof MODEL_PAYROLL !== "undefined" && Array.isArray(MODEL_PAYROLL))
    ? MODEL_PAYROLL.reduce((sum, row)=>sum + Number(row?.total_amount ?? row?.base_amount ?? 0), 0)
    : 0;
  return operatorTotal + modelTotal;
}

function _legacyAnalyticsDaySpan(dayRows, from, to){
  if(from && to){
    return Math.max(1, Math.floor((_endOfDay(to).getTime() - _startOfDay(from).getTime()) / 86400000) + 1);
  }
  if(dayRows.length >= 2){
    return Math.max(1, Math.floor((_startOfDay(dayRows[dayRows.length - 1].date).getTime() - _startOfDay(dayRows[0].date).getTime()) / 86400000) + 1);
  }
  return Math.max(1, dayRows.length);
}

function buildLegacyAnalyticsVm(){
  if(!S.isAdmin) return null;
  const periodKind = String(S.analyticsPeriod || "month");
  const { from, to } = getAnalyticsRange();
  const approvedEntries = getAnalyticsApprovedEntries();
  const dayRows = buildDailyRowsFromEntries(approvedEntries, from, to);
  const approvedAmount = sumEntriesAmount(approvedEntries);
  const approvedCount = approvedEntries.length;
  const days = _legacyAnalyticsDaySpan(dayRows, from, to);
  const expenses = typeof getExpensesForCurrentPeriod === "function" ? getExpensesForCurrentPeriod() : [];
  const expenseTotal = (expenses || []).reduce((sum, row)=>sum + Math.max(0, Number(row?.amount || 0)), 0);
  const adExpenseTotal = (expenses || [])
    .filter((row)=>String(row?.type || "") === "Реклама")
    .reduce((sum, row)=>sum + Math.max(0, Number(row?.amount || 0)), 0);
  const payrollTotal = _legacyAnalyticsPayrollTotal();
  const netProfit = Math.round(approvedAmount - payrollTotal - expenseTotal);
  return {
    ok: true,
    screen: "analytics",
    period: {
      kind: periodKind,
      from: from ? toIsoDate(from) : "",
      to: to ? toIsoDate(to) : toIsoDate(new Date()),
    },
    totals: {
      approved_amount: approvedAmount,
      approved_count: approvedCount,
      avg_per_day: Math.round(approvedAmount / Math.max(days, 1)),
    },
    finance: {
      payroll_total: payrollTotal,
      expense_total: expenseTotal,
      ad_expense_total: adExpenseTotal,
      net_profit: netProfit,
      margin_percent: approvedAmount > 0 ? Math.round(netProfit / approvedAmount * 100) : 0,
      expense_ratio_percent: approvedAmount > 0 ? Math.round(expenseTotal / approvedAmount * 100) : 0,
    },
    daily: dayRows.map((row)=>({
      day: dateKey(row.date),
      amount: Number(row.value || 0),
    })),
    entries_count: approvedCount,
    meta: {
      legacy: true,
      finance_ready: true,
    },
  };
}
window.buildLegacyAnalyticsVm = buildLegacyAnalyticsVm;

async function refreshAnalyticsPageSoft(){
  if(S.page !== "analytics") return;
  if(__analyticsSoftRefreshPromise) return __analyticsSoftRefreshPromise;
  __analyticsSoftRefreshPromise = reloadAnalyticsScreen(true)
    .then(()=>{
      const ready = window.MiniAppPageController?.screenReady?.("analytics")
        || (typeof analyticsScreenReady === "function" && analyticsScreenReady(getAnalyticsScreenVm()));
      if(ready) renderAnalytics();
    })
    .catch(()=>null)
    .finally(()=>{ __analyticsSoftRefreshPromise = null; });
  return __analyticsSoftRefreshPromise;
}

function analyticsCanSoftPaint(){
  const el = document.getElementById("page-analytics");
  return !!(el && el.querySelector(".analytics-page-shell"));
}

function renderAnalytics(){
  if(S.page==="analytics" && !analyticsCanSoftPaint()) showAnalyticsPageLoading();
  const token = ++__renderAnalyticsToken;
  clearTimeout(__renderAnalyticsTimer);
  __renderAnalyticsTimer = setTimeout(()=>_renderAnalyticsNow(token), 40);
}

function _renderAnalyticsNow(token){
  if(token !== __renderAnalyticsToken || S.page !== "analytics") return;
  const el=document.getElementById("page-analytics");
  if(!el) return;
  const vm = getAnalyticsScreenVm();
  const analyticsReady = vm && (typeof analyticsScreenReady === "function" ? analyticsScreenReady(vm) : !!vm.totals);
  if(!analyticsReady){
    const err = typeof screenLoadError === "function" ? screenLoadError("analytics") : null;
    if(err && typeof screenErrorHtml === "function"){
      el.innerHTML = screenErrorHtml("analytics", "Аналитика", err);
      return;
    }
    showAnalyticsPageLoading("Загрузка аналитики...");
    const loadAnalytics = typeof reloadAnalyticsScreen === "function"
      ? ()=>reloadAnalyticsScreen(false)
      : (typeof ensureScreenLoaded === "function" ? ()=>ensureScreenLoaded("analytics", { tries: 2, delayMs: 800, keepStale: true }) : null);
    if(loadAnalytics){
      loadAnalytics()
        .then(()=>renderAnalytics())
        .catch(()=>{ if(S.page==="analytics") setTimeout(()=>renderAnalytics(), 2000); });
    }
    return;
  }
  if(analyticsNeedsIncomeEntries() && !analyticsHasOperatorsModelsEntries()){
    __analyticsTabDataLoading = true;
  }
  _paintAnalyticsPage(el);
  analyticsRefreshAfterAsync(token);
}

function _paintAnalyticsPage(el){
  const { filterBtn, tabs, t } = _analyticsPageChrome();

  let content2="";
  if(t==="finance"){
    __expensesChart.domPrefix = "analytics";
    content2=renderAnalyticsFinance();
  }
  else if(t==="operators") content2=renderAnalyticsOperators();
  else if(t==="models") content2=renderAnalyticsModels();

  el.innerHTML=`<div class="analytics-page-shell">${filterBtn}${tabs}${content2}</div>`;

  requestAnimationFrame(()=>{
    if(t==="finance"){
      bindExpensesChartGestures();
      const selected=Number(S.analyticsFinanceChartSelected);
      if(Number.isInteger(selected) && selected >= 0) showExpensesBucket(selected);
    }
    else if(t==="operators"){
      if(S.analyticsOpsMode === "detail") drawAnalyticsOpChart();
      else drawAnalyticsOperatorsShareChart();
    }
    else if(t==="models") drawAnalyticsModelsChart();
  });
  schedulePersist();
}

function renderAnalyticsCalendarPicker(){
  const year=S.analyticsCalYear || NOW.getFullYear(), month=Number.isInteger(S.analyticsCalMonth)?S.analyticsCalMonth:NOW.getMonth();
  const firstDow=(new Date(year,month,1).getDay()+6)%7;
  const daysInMon=new Date(year,month+1,0).getDate();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const fromDate=_dateFromDM(S.analyticsCustomFrom||"");
  const toDate=_dateFromDM(S.analyticsCustomTo||S.analyticsCustomFrom||"");
  const rangeFrom=fromDate && toDate && fromDate<=toDate ? fromDate : toDate;
  const rangeTo=fromDate && toDate && fromDate<=toDate ? toDate : fromDate;
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1"></div>`;
  for(let d=1;d<=daysInMon;d++){
    const cur=new Date(year,month,d);
    const isEdge=(fromDate && cur.toDateString()===fromDate.toDateString()) || (toDate && cur.toDateString()===toDate.toDateString());
    const inRange=rangeFrom && rangeTo && cur>=_startOfDay(rangeFrom) && cur<=_endOfDay(rangeTo);
    cells+=`<button onclick="pickAnalyticsDay(${d})" style="aspect-ratio:1;border-radius:10px;border:1px solid ${isEdge?"rgba(245,158,11,.55)":inRange?"rgba(245,158,11,.24)":(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)")};background:${isEdge?"rgba(245,158,11,.2)":inRange?"rgba(245,158,11,.1)":(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")};color:${isEdge?"var(--orange)":inRange?(window.OfUiDesign?OfUiDesign.accent("#fbbf24"):"#fbbf24"):"var(--text)"};font-size:12px;font-weight:${isEdge||inRange?"800":"600"};cursor:pointer">${d}</button>`;
  }
  return `<div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
      <button class="sheetbtn" style="max-width:56px;padding:8px 0;margin:0" onclick="S.analyticsCalMonth--;if(S.analyticsCalMonth<0){S.analyticsCalMonth=11;S.analyticsCalYear--;}showAnalyticsFilterSheet()">‹</button>
      <div style="font-size:13px;font-weight:900">${new Date(year,month,1).toLocaleDateString("ru-RU",{month:"long",year:"numeric"})}</div>
      <button class="sheetbtn" style="max-width:56px;padding:8px 0;margin:0" onclick="S.analyticsCalMonth++;if(S.analyticsCalMonth>11){S.analyticsCalMonth=0;S.analyticsCalYear++;}showAnalyticsFilterSheet()">›</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">
      ${wk.map(w=>`<div style="text-align:center;font-size:10px;color:var(--hint);font-weight:700">${w}</div>`).join("")}
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
  </div>`;
}

function pickAnalyticsDay(day){
  const dm=`${S.analyticsCalYear}-${String(S.analyticsCalMonth+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
  if(!S.analyticsCustomFrom || (S.analyticsCustomFrom && S.analyticsCustomTo)){
    S.analyticsCustomFrom=dm;
    S.analyticsCustomTo="";
  } else {
    S.analyticsCustomTo=dm;
  }
  showAnalyticsFilterSheet();
}

function confirmAdminNotificationAction(idx, action){
  if(S.adminCanApprove===false){ toast("У этого админа апрув выключен"); return; }
  const item=S.adminPaymentApprovals[idx];
  if(!item) return;
  const isShift = item.kind==="shift";
  const isCancel = item.kind==="cancel";
  // Spec item 25: rejecting a payment (income, KPI, late income, split) needs a reason.
  const needsReason = action!=="approve" && !isShift && !isCancel;
  S.rejectReason = ""; S.rejectComment = "";
  const actionLabel = isCancel
    ? (action==="approve" ? "подтвердить отмену и удалить платеж" : "отклонить отмену и оставить платеж")
    : (action==="approve" ? "подтвердить" : (isShift ? "вернуть на правку" : "отклонить"));
  const titleText = isShift
    ? (action==="approve" ? "Утверждение расписания" : "Возврат расписания на правку")
    : isCancel
    ? (action==="approve" ? "Подтверждение отмены платежа" : "Отклонение отмены платежа")
    : (action==="approve" ? "Подтверждение платежа" : "Отклонение платежа");
  const summary = isShift
    ? `<div style="font-size:13px;font-weight:700">${item.operator}</div>
       <div style="font-size:12px;color:var(--hint);margin-top:3px">Период ${item.shiftPeriodStart || "-"} - ${item.shiftPeriodEnd || "-"}${(item.shiftDates||[]).length?` · ${item.shiftDates.length} дн.`:""}</div>`
    : `<div style="font-size:13px;font-weight:700">${item.operator} · ${item.model}</div>
       <div style="font-size:12px;color:var(--hint);margin-top:3px">${item.kind==="split"?`Разделение · ${fmtPay(item.amt)}${item.splitWithName?` · с ${item.splitWithName}`:""} · `:""}${item.type}${item.subtype?` · ${item.subtype}`:""}${item.amt && item.kind!=="split"?` · ${fmtPay(item.amt)}`:""}</div>
       ${renderIncomeNoteDetails(item.note || "", {margin:"8px 0 0", size:"10px"})}`;
  showSheet(`<h3>${titleText}</h3>
    ${isCancel?`<div style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.3);color:var(--red);border-radius:12px;padding:9px 11px;margin-bottom:10px;font-size:12px;font-weight:900;text-transform:uppercase">Отмена ранее внесенного платежа</div>`:""}
    <div style="background:var(--wa-40);border:1px solid var(--wa-80);border-radius:12px;padding:10px 12px;margin-bottom:12px">
      ${summary}
    </div>
    ${needsReason ? rejectReasonPickerHtml() : `<div style="font-size:12px;color:var(--hint);margin-bottom:10px">Вы уверены, что хотите ${actionLabel} эту заявку?</div>`}
    <button class="sheetbtn${needsReason ? " sheetbtn-danger" : ""}" onclick="${action==="approve"?"approveAdminPayment":"rejectAdminPayment"}(${idx})">${isCancel?(action==="approve"?"Подтвердить отмену":"Отклонить отмену"):(action==="approve"?"Подтвердить":(isShift?"Вернуть":"Отклонить"))}</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

// The decided card leaves the queue at once (the next one moves up); the full reload follows.
function _dropDecidedFromQueue(item){
  if(!item) return;
  item.requireAction = false;
  item.status = "resolved";
  if(item.kind !== "shift" && S.isAdmin && typeof renderProfile === "function") renderProfile();
}
async function approveAdminPayment(idx){
  const item=S.adminPaymentApprovals[idx];
  if(!item) return;
  try{
    const r = await NotificationApi.adminApprove(item._uuid, {});
    const d = await r.json();
    if(!r.ok || !d.ok){
      if(d.error === "entered_detected_mismatch"){
        toast(`Суммы не совпадают: введено ${(d.entered||[]).length}, OCR ${(d.detected||[]).length}. Поправьте.`);
        return;
      }
      toast((typeof bonusError === "function" && bonusError(d.error)) || ("Ошибка: "+(d.error||"не удалось подтвердить")));
      return;
    }
    closeSheet();
    _dropDecidedFromQueue(item);
    if(item.kind==="shift") pushNotif(`Расписание утверждено: ${item.operator} (${(item.shiftDates||[]).length} дн.)`, "success", "✅");
    else if(item.kind==="cancel") pushNotif(`Отмена подтверждена: запись ${item.operator} удалена`, "error", "✕");
    else if(item.kind==="split") pushNotif(`Разделение подтверждено: ${item.model} · ${fmtPay(item.amt)}`, "success", "➗");
    else pushNotif(`Оплата подтверждена: ${item.model} · ${item.subtype||item.type}`, "success", "✅");
    await (typeof loadNotificationsDomain === "function" ? loadNotificationsDomain(true) : loadAdminNotifications());
    if(item.kind==="shift") await (typeof loadShiftsDomain === "function" ? loadShiftsDomain(true) : loadShifts());
    else {
      await (typeof loadIncomeHistoryDomain === "function" ? loadIncomeHistoryDomain(true) : loadIncomeHistory());
      refreshIncomeDependentViews();
    }
    syncAdminNotifUI();
    if(item.kind==="shift" && (S.page==="project" || S.page==="profile")) renderProject?.();
  }catch(e){
    toast("Ошибка соединения");
  }
}

const REJECT_REASON_OPTIONS = [
  ["no_screen","Нет скрина"],
  ["amount_mismatch","Сумма не сходится"],
  ["duplicate","Дубль"],
  ["wrong_model","Не та модель"],
  ["other","Прочее"],
];
function rejectReasonPickerHtml(){
  const rows = REJECT_REASON_OPTIONS.map(([code,label])=>`<label class="reject-reason-row" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 12px;border-bottom:1px solid var(--wa-50);cursor:pointer">
      <span style="font-size:13px;font-weight:700">${label}</span>
      <input type="radio" name="reject-reason" value="${code}" onchange="selectRejectReason('${code}')" style="width:18px;height:18px;accent-color:var(--blue)">
    </label>`).join("");
  return `<div style="font-size:13px;font-weight:900;margin-bottom:8px">Причина отклонения</div>
    <div style="background:var(--wa-40);border:1px solid var(--wa-80);border-radius:12px;overflow:hidden;margin-bottom:10px">${rows}</div>
    <div class="field" style="margin-bottom:10px"><input id="reject-comment" maxlength="500" autocomplete="off" placeholder="Комментарий (необязательно)" oninput="S.rejectComment=this.value"></div>`;
}
function selectRejectReason(code){
  S.rejectReason = String(code || "");
  const input = document.getElementById("reject-comment");
  if(input) input.placeholder = S.rejectReason === "other" ? "Комментарий (обязательно)" : "Комментарий (необязательно)";
}
window.selectRejectReason = selectRejectReason;

async function rejectAdminPayment(idx){
  const item=S.adminPaymentApprovals[idx];
  if(!item) return;
  const needsReason = item.kind!=="shift" && item.kind!=="cancel";
  const comment = String(document.getElementById("reject-comment")?.value || S.rejectComment || "").trim();
  if(needsReason && !S.rejectReason){ toast("Выберите причину отклонения"); return; }
  if(needsReason && S.rejectReason==="other" && !comment){ toast("Напишите комментарий к причине «Прочее»"); return; }
  const body = needsReason ? { reason: S.rejectReason, comment } : { comment:"Отклонено администратором" };
  try{
    const r = await NotificationApi.adminReject(item._uuid, body);
    const d = await r.json();
    if(!r.ok || !d.ok){
      const e = d.error || "";
      toast(e==="reason_required" ? "Выберите причину отклонения" : e==="comment_required" ? "Напишите комментарий к причине «Прочее»" : ((typeof bonusError === "function" && bonusError(e)) || "Ошибка: "+(e||"не удалось отклонить")));
      return;
    }
    closeSheet();
    _dropDecidedFromQueue(item);
    if(item.kind==="shift") pushNotif(`Расписание возвращено на правку: ${item.operator}`, "error", "↩");
    else if(item.kind==="cancel") pushNotif(`Отмена отклонена: платеж ${item.operator} оставлен`, "success", "✅");
    else pushNotif(`Оплата отклонена: ${item.model} · ${item.subtype||item.type}`, "error", "✕");
    await (typeof loadNotificationsDomain === "function" ? loadNotificationsDomain(true) : loadAdminNotifications());
    if(item.kind==="shift") await (typeof loadShiftsDomain === "function" ? loadShiftsDomain(true) : loadShifts());
    else {
      await (typeof loadIncomeHistoryDomain === "function" ? loadIncomeHistoryDomain(true) : loadIncomeHistory());
      refreshIncomeDependentViews();
    }
    syncAdminNotifUI();
    if(item.kind==="shift" && (S.page==="project" || S.page==="profile")) renderProject?.();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function showNewExpenseSheet(){
  showSheet(`<h3>Новый расход</h3>
    <div class="field">
      <label>Сумма</label>
      <input type="text" inputmode="decimal" id="expense-amount" data-amount-expr autocomplete="off" placeholder="0">
    </div>
    <div class="field">
      <label>Тип</label>
      <select id="expense-type">
        ${((typeof activeExpenseCategoryNames === "function" && activeExpenseCategoryNames()) || ["Реклама","Прочее"]).map(n=>`<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label>Источник / соцсеть</label>
      <input type="text" id="expense-social" placeholder="Instagram, Reddit, Telegram...">
    </div>
    <div class="field">
      <label>Модель</label>
      <select id="expense-model">
        <option value="">Не выбрано</option>
        ${MODELS.map(m=>`<option value="${m.name}">${m.name}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label>Комментарий</label>
      <input type="text" id="expense-comment" placeholder="Краткое описание">
    </div>
    <div class="field">
      <label>Дата</label>
      <input type="date" id="expense-date" value="${new Date().toISOString().slice(0,10)}">
    </div>
    <button class="sheetbtn" onclick="saveNewExpense()">Сохранить расход</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function _monthBaseByOffset(offset){
  return new Date(NOW.getFullYear(), NOW.getMonth() + (offset || 0), 1);
}
function _monthKeyByOffset(offset){
  const d = _monthBaseByOffset(offset);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
}
function _monthLabelByOffset(offset){
  const d = _monthBaseByOffset(offset);
  return d.toLocaleString("ru-RU", { month:"long", year:"numeric" });
}
function _expenseInRange(expense, from, to){
  const d = new Date(expense?.occurredAt || expense?.createdAt || "");
  if(isNaN(d.getTime())) return false;
  if(from && d < from) return false;
  if(to && d > to) return false;
  return true;
}
function _ensureAnalyticsExpenseFilters(){
  if(!S.analyticsExpenseFilters){
    S.analyticsExpenseFilters = { types: new Set(), models: new Set(), socials: new Set() };
  }
  return S.analyticsExpenseFilters;
}
function filterAnalyticsExpenses(rows){
  const f = _ensureAnalyticsExpenseFilters();
  const types = f.types;
  const models = f.models;
  const socials = f.socials;
  return (rows || []).filter(e=>{
    if(types.size && !types.has(String(e.type||""))) return false;
    if(models.size && !models.has(String(e.model||""))) return false;
    if(socials.size && !socials.has(String(e.social||""))) return false;
    return true;
  });
}
function getExpensesForCurrentPeriod(){
  const { from, to } = getAnalyticsRange();
  const ranged = (EXPENSES || []).filter(e=>_expenseInRange(e, from, to));
  return filterAnalyticsExpenses(ranged);
}

function _ensureSalaryExpenseFilters(){
  if(!S.salaryExpenseFilters){
    S.salaryExpenseFilters = { types: new Set(), models: new Set(), socials: new Set() };
  }
  return S.salaryExpenseFilters;
}
function filterSalaryExpenses(rows){
  const f = _ensureSalaryExpenseFilters();
  const types = f.types;
  const models = f.models;
  const socials = f.socials;
  return (rows || []).filter(e=>{
    if(types.size && !types.has(String(e.type||""))) return false;
    if(models.size && !models.has(String(e.model||""))) return false;
    if(socials.size && !socials.has(String(e.social||""))) return false;
    return true;
  });
}
function _salaryExpenseFilterBarHtml(monthExpenses){
  const J = window.JournalFilterSheets;
  const f = _ensureSalaryExpenseFilters();
  const ranged = monthExpenses || [];
  const typeMap = Object.fromEntries([...new Set(ranged.map(e=>String(e.type||"")).filter(Boolean))].map(v=>[v,v]));
  const modelMap = Object.fromEntries([...new Set(ranged.map(e=>String(e.model||"")).filter(Boolean))].map(v=>[v,v]));
  const socialMap = Object.fromEntries([...new Set(ranged.map(e=>String(e.social||"")).filter(Boolean))].map(v=>[v,v]));
  if(!J){
    return `<button onclick="showSalaryExpenseFilterSheet()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:10px;font-weight:800;padding:6px 8px;border-radius:8px;cursor:pointer">Фильтр</button>`;
  }
  const state = { types: f.types, models: f.models, operators: f.socials };
  return J.renderFilterBar(state, [
    { id: "type", all: "Все типы", map: typeMap },
    { id: "model", all: "Все модели", map: modelMap },
    { id: "operator", all: "Все источники", map: socialMap },
  ], {
    open: (dim) => `showSalaryExpenseFilterPopover('${dim.id}', this)`,
    reset: "_resetSalaryExpenseFilters()",
  });
}
function showSalaryExpenseFilterPopover(dimension, anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const f = _ensureSalaryExpenseFilters();
  const state = { types: f.types, models: f.models, operators: f.socials };
  const monthKey = _monthKeyByOffset(S.expensesMonthOffset || 0);
  const ranged = filterSalaryExpenses((EXPENSES || []).filter(e=>{
    const d = _dateFromDM(e.date || "");
    if(!d) return false;
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
    return key === monthKey;
  }));
  if(dimension==="type"){
    const items = [...new Set(ranged.map(e=>String(e.type||"")).filter(Boolean))].sort().map(v=>[v,v]);
    J.showJournalFilterPopover("type", { title: "Тип расхода", items }, state, (draft)=>{
      S.salaryExpenseFilters = { types: draft.types, models: draft.models, socials: draft.operators };
      refreshSalaryExpensesTab();
    }, anchorBtn);
    return;
  }
  if(dimension==="model"){
    const items = [...new Set(ranged.map(e=>String(e.model||"")).filter(Boolean))].sort().map(v=>[v,v]);
    J.showJournalFilterPopover("model", { title: "Модель", items }, state, (draft)=>{
      S.salaryExpenseFilters = { types: draft.types, models: draft.models, socials: draft.operators };
      refreshSalaryExpensesTab();
    }, anchorBtn);
    return;
  }
  if(dimension==="operator"){
    const items = [...new Set(ranged.map(e=>String(e.social||"")).filter(Boolean))].sort().map(v=>[v,v]);
    J.showJournalFilterPopover("operator", { title: "Источник", items }, state, (draft)=>{
      S.salaryExpenseFilters = { types: draft.types, models: draft.models, socials: draft.operators };
      refreshSalaryExpensesTab();
    }, anchorBtn);
  }
}
function _resetSalaryExpenseFilters(){
  S.salaryExpenseFilters = { types: new Set(), models: new Set(), socials: new Set() };
  if(window.JournalFilterSheets) window.JournalFilterSheets.closeJournalFilterPopover();
  refreshSalaryExpensesTab();
}
function showSalaryExpenseFilterSheet(){
  showSalaryExpenseFilterPopover("type", null);
}
function _salaryExpensesChartData(monthExpenses){
  const map = new Map();
  (monthExpenses || []).forEach(e=>{
    const key = String(e.type || "Прочее");
    map.set(key, (map.get(key) || 0) + Math.max(0, Number(e.amount) || 0));
  });
  const rows = Array.from(map.entries()).sort((a,b)=>b[1]-a[1]);
  const colors = { "Реклама": "#f87171", "Прочее": "#fb923c" };
  return {
    labels: rows.map(r=>r[0]),
    amounts: rows.map(r=>r[1]),
    colors: rows.map(r=>colors[r[0]] || "#94a3b8"),
  };
}
let _salaryExpensesChartInst = null;
function initSalaryExpensesChart(monthExpenses){
  const canvas = document.getElementById("salary-expenses-chart");
  if(!canvas || typeof Chart === "undefined") return;
  const data = _salaryExpensesChartData(monthExpenses);
  if(_salaryExpensesChartInst){
    _salaryExpensesChartInst.destroy();
    _salaryExpensesChartInst = null;
  }
  if(!data.labels.length){
    canvas.parentElement.style.display = "none";
    return;
  }
  canvas.parentElement.style.display = "block";
  _salaryExpensesChartInst = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: data.labels,
      datasets: [{
        data: data.amounts,
        backgroundColor: data.colors.map(c=>c+"cc"),
        borderColor: data.colors,
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      cutout: "58%",
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: "#94a3b8", boxWidth: 10, font: { size: 10 } } },
        tooltip: {
          callbacks: { label: c => `${c.label}: ${fmtA(c.raw)}` },
          backgroundColor: "rgba(0,0,0,.85)",
        },
      },
    },
  });
}

async function saveNewExpense(){
  const amountEl=document.getElementById("expense-amount");
  const amount=window.OfAmountExpr ? OfAmountExpr.commit(amountEl) : (parseFloat(amountEl?.value||"0")||0);
  if(Number.isNaN(amount)){ toast("Ошибка в сумме: проверьте выражение"); return; }
  const type=document.getElementById("expense-type")?.value||"Прочее";
  const social=(document.getElementById("expense-social")?.value||"").trim();
  const model=document.getElementById("expense-model")?.value||"";
  const comment=(document.getElementById("expense-comment")?.value||"").trim();
  const occurredAt=(document.getElementById("expense-date")?.value||"").trim() || new Date().toISOString().slice(0,10);
  if(amount<=0){ toast("Введите сумму расхода"); return; }
  try{
    const r = await ExpenseApi.create({
      amount,
      type,
      social,
      model,
      comment,
      occurred_at: occurredAt,
    });
    const d = await r.json();
    if(!r.ok || !d.ok){
      toast("Ошибка: " + (d.error || "не удалось сохранить расход"));
      return;
    }
    await loadExpenses();
    closeSheet();
    toast("Расход добавлен");
    if(S.page==="analytics") renderAnalytics();
    if(S.page==="salary" && S.salaryTab==="expenses") refreshSalaryExpensesTab();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function renderExpensesRowsHtml(monthExpenses){
  if(!monthExpenses.length){
    return `<div class="empty"><div class="empty-icon">📭</div><div>Расходов пока нет</div></div>`;
  }
  return monthExpenses.map(e=>`<div style="padding:10px 0;border-bottom:1px solid var(--wa-60)">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px">
            <span style="font-size:12px;font-weight:700;color:${e.type==="Реклама"?"var(--red)":"var(--orange)"}">${e.type}</span>
            <span style="font-size:10px;color:var(--hint);background:var(--wa-50);padding:2px 7px;border-radius:999px">${e.date}</span>
            ${e.model?`<span style="font-size:10px;color:var(--blue);background:rgba(37,99,235,.12);padding:2px 7px;border-radius:999px">${e.model}</span>`:""}
          </div>
          <div style="font-size:12px;color:var(--text)">${e.social||"Без источника"}${e.comment?` · ${e.comment}`:""}</div>
        </div>
        <div style="flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:6px">
          <div style="font-size:16px;font-weight:800;color:var(--red)">-${fmtA(e.amount)}</div>
          ${canDeleteIncomeNow()?`<button onclick="confirmDeleteExpense('${String(e.id).replace(/'/g,"&#39;")}', ${Number(e.amount)||0})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:10px;font-weight:700;padding:4px 8px;border-radius:8px;cursor:pointer">Удалить</button>`:""}
        </div>
      </div>
    </div>`).join("");
}

async function confirmDeleteExpense(expenseId, amount){
  if(!canDeleteIncomeNow()){ toast("Удаление расходов отключено в настройках проекта"); return; }
  if(!confirm(`Удалить расход ${fmtA(amount)}?`)) return;
  if(!confirm("Действие необратимо. Удалить расход?")) return;
  try{
    const r = await ExpenseApi.remove(expenseId);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message || d.detail)); return; }
    await loadExpenses();
    toast("Расход удалён");
    if(S.page==="analytics") renderAnalytics();
    if(S.page==="salary" && S.salaryTab==="expenses") refreshSalaryExpensesTab();
  }catch(e){ toast("Ошибка соединения"); }
}

function renderExpensesPanelHtml(total, rowsHtml, offset, monthNavHandler, opts={}){
  const prevOffset = offset - 1;
  const nextOffset = Math.min(0, offset + 1);
  const canGoNext = offset < 0;
  const panelClass = opts.journal ? "salary-expenses-panel salary-expenses-panel--journal" : "salary-expenses-panel";
  const listClass = opts.journal ? "journal-list" : "salary-expenses-list";
  const filterBar = opts.salaryPage
    ? `<div id="salary-expense-filter-bar" style="margin-bottom:10px">${_salaryExpenseFilterBarHtml(opts.monthExpenses || [])}</div>`
    : "";
  const chartBlock = opts.salaryPage
    ? `<div class="salary-expenses-chart-wrap"><canvas id="salary-expenses-chart"></canvas></div>`
    : "";
  return `<div class="${panelClass}">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
      <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="${monthNavHandler}(${prevOffset})">‹</button>
      <div style="flex:1;text-align:center;font-size:12px;font-weight:700;color:var(--blue);text-transform:capitalize">${_monthLabelByOffset(offset)}</div>
      <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canGoNext?1:0.45}" ${canGoNext?"":"disabled"} onclick="${monthNavHandler}(${nextOffset})">›</button>
    </div>
    ${filterBar}
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:10px 12px;background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.16);border-radius:12px">
      <span style="font-size:12px;color:var(--hint)">Всего расходов</span>
      <span style="font-size:18px;font-weight:800;color:var(--red)">${fmtA(total)}</span>
    </div>
    ${chartBlock}
    <button onclick="showNewExpenseSheet()" style="width:100%;background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer;margin-bottom:10px">Добавить расход</button>
    <div class="${listClass}">${rowsHtml}</div>
  </div>`;
}

async function buildExpensesPanelHtml(offset, monthNavHandler, opts={}){
  const nextOffset = (offset===null || offset===undefined) ? (S.expensesMonthOffset||0) : offset;
  S.expensesMonthOffset = Math.min(0, nextOffset || 0);
  const monthKey = _monthKeyByOffset(S.expensesMonthOffset);
  let monthExpenses = await fetchExpenses(monthKey);
  if(opts.analyticsPeriod){
    const { from, to } = getAnalyticsRange();
    monthExpenses = filterAnalyticsExpenses((monthExpenses||[]).filter(e=>_expenseInRange(e, from, to)));
  }
  if(opts.salaryPage){
    monthExpenses = filterSalaryExpenses(monthExpenses || []);
  }
  const total = monthExpenses.reduce((s,e)=>s+(Number(e.amount)||0),0);
  const rowsHtml = renderExpensesRowsHtml(monthExpenses);
  const html = renderExpensesPanelHtml(total, rowsHtml, S.expensesMonthOffset, monthNavHandler, {
    ...opts,
    monthExpenses,
  });
  if(opts.salaryPage){
    requestAnimationFrame(()=>initSalaryExpensesChart(monthExpenses));
  }
  return html;
}

async function showExpensesListSheet(offset=null){
  const html = await buildExpensesPanelHtml(offset, "showExpensesListSheet", { journal: true });
  openJournalSubpage(`expenses-list-${S.expensesMonthOffset}`, () => `<div class="journal-shell">${html}</div>`);
}

function _analyticsFinanceChartItems(){
  const mode = S.analyticsFinanceChartMode || "month";
  const now = new Date(NOW.getFullYear(), NOW.getMonth(), 1);
  const month = String(S.analyticsFinanceChartMonth || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`);
  const [yearText, monthText] = month.split("-");
  const year = Number(S.analyticsFinanceChartYear || yearText || now.getFullYear());
  const monthDate = new Date(Number(yearText || now.getFullYear()), Number(monthText || now.getMonth()+1)-1, 1);
  const base = mode === "year" && typeof getApprovedEntriesByExplicitRange === "function"
    ? getApprovedEntriesByExplicitRange(new Date(year,0,1), new Date(year+1,0,0))
    : (typeof getApprovedEntriesForMonth === "function" ? getApprovedEntriesForMonth(monthDate) : (typeof getApprovedEntries === "function" ? getApprovedEntries() : []));
  if(mode === "year"){
    return ["Ян","Фев","Мар","Апр","Май","Июн","Июл","Авг","Сен","Окт","Ноя","Дек"].map((label,index)=>{
      const rows = base.filter((entry)=>{
        const date = _entryDate(entry);
        return date && date.getFullYear() === year && date.getMonth() === index;
      });
      return {label, value:rows.reduce((sum,row)=>sum+Math.max(0,Number(row.amt||0)),0), rows};
    });
  }
  const days = new Date(monthDate.getFullYear(), monthDate.getMonth()+1, 0).getDate();
  return Array.from({length:days},(_,index)=>{
    const rows = base.filter((entry)=>{
      const date = _entryDate(entry);
      return date && date.getFullYear() === monthDate.getFullYear() && date.getMonth() === monthDate.getMonth() && date.getDate() === index+1;
    });
    return {label:String(index+1), value:rows.reduce((sum,row)=>sum+Math.max(0,Number(row.amt||0)),0), rows};
  });
}

function shiftAnalyticsFinanceChartPeriod(delta){
  const mode = S.analyticsFinanceChartMode || "month";
  const current = String(S.analyticsFinanceChartMonth || `${NOW.getFullYear()}-${String(NOW.getMonth()+1).padStart(2,"0")}`);
  const [year, month] = current.split("-").map(Number);
  const date = mode === "year" ? new Date(Number(S.analyticsFinanceChartYear || year)+Number(delta||0),0,1) : new Date(year,month-1+Number(delta||0),1);
  S.analyticsFinanceChartMonth = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`;
  S.analyticsFinanceChartYear = date.getFullYear();
  if(S.page === "analytics") renderAnalytics();
}

function setAnalyticsFinanceChartMode(mode){
  S.analyticsFinanceChartMode = mode === "year" ? "year" : "month";
  S.analyticsFinanceChartYear = Number(String(S.analyticsFinanceChartMonth || "").slice(0,4)) || NOW.getFullYear();
  if(S.page === "analytics") renderAnalytics();
}

function renderAnalyticsFinance(){
  const vm = getAnalyticsScreenVm();
  if(!vm || !vm.totals || (typeof analyticsScreenReady === "function" && !analyticsScreenReady(vm))){
    return `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка финансов...</div></div>`;
  }
  const approvedEntries = getAnalyticsApprovedEntries();
  const totalRev = Number(vm.totals.approved_amount || 0);
  const avgDay = Number(vm.totals.avg_per_day || 0);
  const monthTotal = totalRev;
  const dayRows = (Array.isArray(vm.daily) ? vm.daily : []).map((row)=>({
    key: String(row.day || row.date || row.d || ""),
    value: Number(row.amount || row.total || 0),
    date: new Date(String(row.day || row.date || row.d || "") + "T00:00:00"),
  })).filter((x)=>x.key && !isNaN(x.date.getTime())).sort((a,b)=>a.date-b.date);
  const bestDay = dayRows.length ? dayRows.reduce((a,b)=>b.value>a.value?b:a, dayRows[0]) : null;
  const positiveRows = dayRows.filter((x)=>x.value>0);
  const worstDay = positiveRows.length ? positiveRows.reduce((a,b)=>b.value<a.value?b:a, positiveRows[0]) : null;
  const monthlyEntries = typeof getApprovedEntriesForMonth === "function"
    ? getApprovedEntriesForMonth(new Date(NOW.getFullYear(), NOW.getMonth(), 1))
    : (typeof getApprovedEntries === "function" ? getApprovedEntries() : approvedEntries);
  const currentMonthRevenue = monthlyEntries.reduce((sum,entry)=>{
    const date = _entryDate(entry);
    return date && date.getFullYear() === NOW.getFullYear() && date.getMonth() === NOW.getMonth()
      ? sum + Math.max(0, Number(entry.amt || 0))
      : sum;
  }, 0);
  const f = _financeForecast(currentMonthRevenue, NOW.getDate(), DAYS_IN_MONTH);

  const finance = vm.finance || {};
  const totalSalaries = Number(finance.payroll_total || 0);
  const totalExpenses = Number(finance.expense_total || 0);
  const adExpenses = Number(finance.ad_expense_total || 0);
  const netProfit = Number(finance.net_profit || 0);

  const margin = Number(finance.margin_percent != null ? finance.margin_percent : (totalRev > 0 ? Math.round(netProfit / totalRev * 100) : 0));
  const expRatio = Number(finance.expense_ratio_percent != null ? finance.expense_ratio_percent : (totalRev > 0 ? Math.round(totalExpenses / totalRev * 100) : 0));

  const revNoKpiEntries = approvedEntries.filter(e=>(e.typeId||"")!=="kpi");
  const revNoKpiTotal = revNoKpiEntries.reduce((s,e)=>s+Math.max(0, Number(e.amt||0)),0);
  const incomeBreakdown = (() => {
    const map = new Map();
    revNoKpiEntries.forEach(e=>{
      const isAlt=(e.typeId||"")==="alt";
      const key=isAlt?`alt:${e.subtype||"Crypto"}`:(e.typeId||"standard");
      const meta=isAlt
        ? {name:`Crypto · ${e.subtype||"Без подтипа"}`, color:(window.OfUiDesign?OfUiDesign.accent("#f59e0b"):"#f59e0b"), icon:"💳"}
        : (INCOME_TYPE_META[e.typeId||"standard"] || {label:e.type||"Доход", color:(window.OfUiDesign?OfUiDesign.accent("#60a5fa"):"#60a5fa"), icon:"•"});
      const prev=map.get(key)||{id:key,name:meta.name||meta.label,color:meta.color,icon:meta.icon,amount:0,count:0};
      prev.amount += Math.max(0, Number(e.amt||0));
      prev.count += 1;
      map.set(key,prev);
    });
    const total=Array.from(map.values()).reduce((s,x)=>s+x.amount,0) || revNoKpiTotal;
    return Array.from(map.values()).sort((a,b)=>b.amount-a.amount).map(x=>({...x,pct:total>0?Math.round(x.amount/total*100):0}));
  })();
  const modelTypeTotals = revNoKpiEntries.reduce((acc, e)=>{
    const name = (e.model || "-").trim() || "-";
    const prev = acc.get(name) || { standard:0, alt:0 };
    const amt = Math.max(0, Number(e.amt || 0));
    const typeId = (e.rawTypeId || e.typeId || "").trim();
    if(typeId === "alt") prev.alt += amt;
    else prev.standard += amt;
    acc.set(name, prev);
    return acc;
  }, new Map());
  const modelIncomeSort = S.analyticsModelIncomeSort === "asc" ? "asc" : "desc";
  const modelStats = buildModelBreakdown(revNoKpiEntries, revNoKpiTotal).map(m=>{
    const totals = modelTypeTotals.get(m.name) || {};
    return {
      ...m,
      standardAmount: Number(totals.standard ?? m.standardAmount ?? 0),
      altAmount: Number(totals.alt ?? m.altAmount ?? 0),
    };
  }).sort((a,b)=>modelIncomeSort === "asc" ? (a.amount || 0) - (b.amount || 0) : (b.amount || 0) - (a.amount || 0));
  const modelIncomeCard = `<div class="card"><div class="ct" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
    <span>Доход по моделям</span>
    <button onclick="toggleAnalyticsModelIncomeSort()" title="${modelIncomeSort==="asc"?"От меньшего к большему":"От большего к меньшему"}" style="width:24px;height:24px;border-radius:50%;border:1px solid var(--wa-120);background:var(--wa-50);color:var(--text);font-size:12px;font-weight:900;line-height:1;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;flex-shrink:0">${modelIncomeSort==="asc"?"↑":"↓"}</button>
  </div><div style="display:grid;gap:6px">${modelStats.length?modelStats.map(m=>{
    const pct=Math.round((m.pct||0)*100);
    const amt=Math.round(m.amount||0);
    const onlyfans=Math.round(m.standardAmount||0);
    const crypto=Math.round(m.altAmount||0);
    return `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(124px,.9fr) 62px;gap:8px;align-items:center;padding:7px 8px;border:1px solid var(--wa-60);border-radius:10px;background:var(--wa-30)">
      <div style="min-width:0;display:flex;align-items:center;gap:7px"><span style="width:8px;height:8px;border-radius:50%;background:${m.color};flex-shrink:0"></span><span style="font-size:11px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${m.name}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;min-width:0">
        <div style="background:rgba(96,165,250,.10);border:1px solid rgba(96,165,250,.18);border-radius:8px;padding:4px 6px;min-width:0"><div style="font-size:8px;color:var(--c-93c5fd,#93c5fd);font-weight:900;text-transform:uppercase;letter-spacing:.3px">OnlyFans</div><div style="font-size:10px;color:var(--green);font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${fmtA(onlyfans)}</div></div>
        <div style="background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.20);border-radius:8px;padding:4px 6px;min-width:0"><div style="font-size:8px;color:var(--gold);font-weight:900;text-transform:uppercase;letter-spacing:.3px">Crypto</div><div style="font-size:10px;color:var(--gold);font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${fmtA(crypto)}</div></div>
      </div>
      <div style="width:62px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums"><div style="font-size:10px;color:var(--green);font-weight:900">${fmtA(amt)}</div><div style="font-size:9px;color:var(--num-neutral);font-weight:800;margin-top:1px">${pct}%</div></div>
    </div>`;
  }).join(""):`<div style="font-size:12px;color:var(--hint)">За выбранный период доходов по моделям нет</div>`}</div></div>`;
  const kpiRows = Array.from(approvedEntries.filter(e=>(e.typeId||"")==="kpi").reduce((acc, e)=>{
      const key = (e.subtype || "Без подтипа").trim();
      acc.set(key, (acc.get(key) || 0) + 1);
      return acc;
    }, new Map()).entries()).sort((a,b)=>b[1]-a[1]);

  const teamGoalAmount = Number((typeof getTeamProgressFromVm === "function" ? getTeamProgressFromVm() : null)?.teamGoal || TEAM_GOAL || 0);
  const forecastText = (() => {
    if(monthTotal >= teamGoalAmount) return ``;
    if(!f.daysToGoal) return `<span style="color:var(--orange);margin-left:6px">· недостаточно данных для прогноза</span>`;
    if(f.daysToGoal <= f.left) return `<span style="color:var(--green);margin-left:6px">· при текущем темпе до цели ~${f.daysToGoal} дн.</span>`;
    return `<span style="color:var(--red);margin-left:6px">· отставание: нужно ~${f.daysToGoal} дн., осталось ${f.left} дн.</span>`;
  })();
  const analyticsChartRows = dayRows.map((row)=>({
    occurredAt: row.key,
    amount: row.value,
  }));
  return `
    <div class="analytics-revenue-summary">
      <div class="analytics-revenue-summary-head">
        <div><div class="analytics-summary-label">Общая выручка · ${getPeriodLabel()}</div><div class="analytics-summary-total">${fmtA(totalRev)}</div></div>
        <div class="analytics-summary-forecast">Прогноз месяца <b>${fmtA(f.projected)}</b>${forecastText}</div>
      </div>
      <div class="analytics-day-metrics">
        <div class="analytics-day-metric"><span>📊 Среднее в день</span><b class="is-positive">${fmtA(avgDay)}</b></div>
        <div class="analytics-day-metric"><span>🔥 Лучший день</span><b class="is-positive">${fmtA(bestDay?bestDay.value:0)}</b><small>${bestDay?bestDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-"}</small>${bestDay?`<button onclick="showDayStatsSheet(${bestDay.date.getDate()}, ${bestDay.date.getFullYear()}, ${bestDay.date.getMonth()})">Смотреть →</button>`:""}</div>
        <div class="analytics-day-metric"><span>📉 Худший день</span><b class="is-negative">${fmtA(worstDay?worstDay.value:0)}</b><small>${worstDay?worstDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-"}</small>${worstDay?`<button onclick="showDayStatsSheet(${worstDay.date.getDate()}, ${worstDay.date.getFullYear()}, ${worstDay.date.getMonth()})">Смотреть →</button>`:""}</div>
      </div>
    </div>

    ${_expensesViewChart(analyticsChartRows,{showMode:false,title:`Выручка по дням · ${getPeriodLabel()}`,items:analyticsChartRows.map(row=>({
      label:String(row.occurredAt).slice(8,10),
      value:row.amount,
      rows:approvedEntries.filter(entry=>{
        const entryDate=_entryDate(entry);
        return entryDate && String(dateKey(entryDate))===String(row.occurredAt);
      }),
    }))})}

    ${modelIncomeCard}

    <div class="card">
      <div class="ct">Структура дохода</div>
      ${(incomeBreakdown.length?incomeBreakdown:[{icon:"-",name:"Нет данных",amount:0,pct:0,color:"var(--hint)"}]).map(it=>{
        const amt=Math.round(it.amount||0);
        return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--wa-40)"><span style="font-size:15px;flex-shrink:0">${it.icon}</span><div style="flex:1"><div style="display:flex;justify-content:space-between;margin-bottom:3px"><span style="font-size:13px">${it.name}</span><span style="font-size:13px;font-weight:700">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${it.pct}%)</span></span></div><div style="height:4px;background:var(--wa-70);border-radius:2px;overflow:hidden"><div style="height:100%;width:${Math.max(4,it.pct)}%;background:${it.color};border-radius:2px"></div></div></div></div>`;
      }).join("")}
    </div>

    <div class="card"><div class="ct">KPI по подтипам (кол-во)</div>${kpiRows.length ? kpiRows.map(([name,count])=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--wa-50)"><span style="font-size:13px">${name}</span><span style="font-size:13px;font-weight:700;color:var(--num-neutral)">${count}</span></div>`).join("") : `<div style="font-size:12px;color:var(--hint)">За выбранный период KPI не зафиксированы</div>`}</div>
    `;
}

function renderAnalyticsFinanceCalendar(){
  const offset = Math.min(0, S.analyticsDetailMonthOffset || 0);
  S.analyticsDetailMonthOffset = offset;
  const monthDate = new Date(NOW.getFullYear(), NOW.getMonth() + offset, 1);
  const y = monthDate.getFullYear();
  const m = monthDate.getMonth();
  const firstDow=(new Date(y,m,1).getDay()+6)%7;
  const daysInMon=new Date(y,m+1,0).getDate();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const entries = getAnalyticsDetailEntriesForMonth(monthDate);
  if(entries === null){
    return `<div style="margin-top:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><button onclick="shiftAnalyticsDetailMonth(-1)" style="background:var(--wa-80);border:1px solid var(--wa-140);color:#fff;border-radius:9px;padding:7px 11px;cursor:pointer">←</button><div style="flex:1;text-align:center;font-size:12px;font-weight:700;color:var(--blue);text-transform:capitalize">${monthDate.toLocaleString("ru-RU",{month:"long",year:"numeric"})}</div><button onclick="if((S.analyticsDetailMonthOffset||0)<0){shiftAnalyticsDetailMonth(1)}" ${(S.analyticsDetailMonthOffset||0)>=0?"disabled":""} style="background:${(S.analyticsDetailMonthOffset||0)>=0?(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)"):(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};border:1px solid var(--wa-140);color:${(S.analyticsDetailMonthOffset||0)>=0?"var(--hint)":"#fff"};border-radius:9px;padding:7px 11px;cursor:${(S.analyticsDetailMonthOffset||0)>=0?"default":"pointer"}">→</button></div><div style="padding:18px 0;text-align:center;color:var(--hint);font-size:12px"><div class="spin" style="width:18px;height:18px;border-width:2px;margin:0 auto 8px"></div>Загрузка детализации месяца...</div></div>`;
  }
  const dailyTotals = _buildDailyTotalsForMonth(entries, monthDate);
  const maxVal=Math.max(...dailyTotals,1);
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1;border-radius:8px;background:var(--wa-20)"></div>`;
  for(let d=1; d<=daysInMon; d++){
    const val = dailyTotals[d-1] || 0;
    const isFuture = offset===0 && d>NOW.getDate();
    const intensity=val>0?Math.min(val/maxVal,1):0;
    const bg=isFuture?(window.OfUiDesign?OfUiDesign.ink(.03):"rgba(255,255,255,.03)"):val>0?`rgba(37,99,235,${0.1+intensity*0.45})`:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)");
    const click = (!isFuture && val>0) ? `showDayStatsSheet(${d}, ${y}, ${m})` : "void 0";
    cells += `<div onclick="${click}" style="aspect-ratio:1;border-radius:8px;background:${bg};border:1px solid var(--wa-60);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:${(!isFuture && val>0)?"pointer":"default"}"><span style="font-size:9px;color:${isFuture?(window.OfUiDesign?OfUiDesign.ink(.2):"rgba(255,255,255,.2)"):"rgba(255,255,255,.65)"}">${d}</span>${val>0?`<span style="font-size:8px;font-weight:700;color:#fff">$${val>=1000?(val/1000).toFixed(1)+"k":Math.round(val)}</span>`:""}</div>`;
  }
  return `<div style="margin-top:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><button onclick="shiftAnalyticsDetailMonth(-1)" style="background:var(--wa-80);border:1px solid var(--wa-140);color:#fff;border-radius:9px;padding:7px 11px;cursor:pointer">←</button><div style="flex:1;text-align:center;font-size:12px;font-weight:700;color:var(--blue);text-transform:capitalize">${monthDate.toLocaleString("ru-RU",{month:"long",year:"numeric"})}</div><button onclick="if((S.analyticsDetailMonthOffset||0)<0){shiftAnalyticsDetailMonth(1)}" ${(S.analyticsDetailMonthOffset||0)>=0?"disabled":""} style="background:${(S.analyticsDetailMonthOffset||0)>=0?(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)"):(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};border:1px solid var(--wa-140);color:${(S.analyticsDetailMonthOffset||0)>=0?"var(--hint)":"#fff"};border-radius:9px;padding:7px 11px;cursor:${(S.analyticsDetailMonthOffset||0)>=0?"default":"pointer"}">→</button></div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:4px">${wk.map(w=>`<div style="text-align:center;font-size:9px;color:var(--hint);font-weight:600;padding:4px 0">${w}</div>`).join("")}</div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${cells}</div></div>`;
}
function buildCalendar(dailyTotals, days, bestIdx, worstIdx){
  const year=NOW.getFullYear(), month=NOW.getMonth();
  const firstDow=(new Date(year,month,1).getDay()+6)%7;
  const daysInMon=new Date(year,month+1,0).getDate();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const maxVal=Math.max(...dailyTotals,1);
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1;border-radius:8px;background:var(--wa-20)"></div>`;
  for(let d=1;d<=daysInMon;d++){
    const val=dailyTotals[d-1]||0;
    const isToday=d===DAY_OF_MONTH;
    const isSelected=d===S.analyticsSelectedDay;
    const isBest=val>0&&val===dailyTotals[bestIdx];
    const isWorst=val>0&&val===dailyTotals[worstIdx];
    const hasFuture=d>DAY_OF_MONTH;
    const intensity=val>0?Math.min(val/maxVal,1):0;
    const bg=hasFuture?(window.OfUiDesign?OfUiDesign.ink(.03):"rgba(255,255,255,.03)"):val>0?`rgba(37,99,235,${0.1+intensity*0.45})`:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)");
    const border=isSelected?"2px solid var(--orange)":isToday?"2px solid var(--btn)":isBest?"2px solid rgba(74,222,128,.5)":isWorst?"2px solid rgba(248,113,113,.35)":"2px solid transparent";
    cells+=`<div onclick="${!hasFuture&&val>0?`selectAnalyticsDay(${d})`:"void 0"}" style="aspect-ratio:1;border-radius:8px;background:${bg};border:${border};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:${!hasFuture&&val>0?"pointer":"default"};position:relative">
      <span style="font-size:9px;color:${isToday?"var(--blue)":hasFuture?(window.OfUiDesign?OfUiDesign.ink(.15):"rgba(255,255,255,.15)"):"rgba(255,255,255,.5)"};font-weight:${isToday?"700":"400"}">${d}</span>
      ${val>0?`<span style="font-size:8px;font-weight:700;color:${isBest?"var(--green)":isWorst?"var(--red)":"#fff"}">${"$"+(val>=1000?(val/1000).toFixed(1)+"k":val)}</span>`:""}
      ${isBest?`<span style="font-size:7px;position:absolute;top:1px;right:2px">🔥</span>`:""}
      ${isWorst?`<span style="font-size:7px;position:absolute;top:1px;right:2px">📉</span>`:""}
    </div>`;
  }
  return `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:4px">
    ${wk.map(w=>`<div style="text-align:center;font-size:9px;color:var(--hint);font-weight:600;padding:4px 0">${w}</div>`).join("")}
  </div>
  <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${cells}</div>
  <div style="display:flex;gap:10px;margin-top:10px;font-size:10px;color:var(--hint);flex-wrap:wrap">
    <span style="display:flex;align-items:center;gap:3px"><span style="width:10px;height:10px;border-radius:3px;background:rgba(37,99,235,.55);display:inline-block"></span>Доход</span>
    <span>🔥 Лучший</span><span>📉 Худший</span>
    <span style="display:flex;align-items:center;gap:3px"><span style="width:10px;height:10px;border-radius:3px;border:2px solid var(--btn);display:inline-block"></span>Сегодня</span>
    <span style="display:flex;align-items:center;gap:3px"><span style="width:10px;height:10px;border-radius:3px;border:2px solid var(--orange);display:inline-block"></span>Выбранный день</span>
  </div>`;
}

function selectAnalyticsDay(day){
  S.analyticsSelectedDay=day;
  renderAnalytics();
}

function renderExportButtons(){
  return "";
}

function analyticsDeletedOperatorsList(){
  return typeof getDeletedOperatorsList === "function" ? getDeletedOperatorsList() : (DELETED_OPS || []);
}
function getAnalyticsSelectedOperator(){
  const uuid = String(S.analyticsSelectedOpUuid || "").trim();
  if(uuid){
    const byUuid = findOperatorByUuid(uuid);
    if(byUuid) return byUuid;
  }
  const byTg = findOperatorByTg(S.analyticsOpId);
  if(byTg) return byTg;
  const deleted = analyticsDeletedOperatorsList();
  const maps = buildAnalyticsOperatorPeriodTotals();
  const sortedActive = analyticsOperatorPickerItems(OPS, maps);
  const sortedDeleted = analyticsOperatorPickerItems(deleted, maps);
  const firstActiveUuid = sortedActive[0] && sortedActive[0][0];
  const firstDeletedUuid = sortedDeleted[0] && sortedDeleted[0][0];
  if(firstActiveUuid) return findOperatorByUuid(firstActiveUuid);
  if(firstDeletedUuid) return findOperatorByUuid(firstDeletedUuid);
  return OPS[0] || deleted[0] || null;
}
function isAnalyticsDeletedOperator(op){
  if(!op || !op._uuid) return false;
  if(typeof isDeletedOperatorUuid === "function" && isDeletedOperatorUuid(op._uuid)) return true;
  const id = String(op._uuid);
  return analyticsDeletedOperatorsList().some((d)=>String(d._uuid)===id);
}
function renderAnalyticsOperatorsPickerBar(op){
  const opIsDeleted = isAnalyticsDeletedOperator(op);
  const selActive = !opIsDeleted;
  const activeBtnLabel = selActive ? op.name : "Работающие";
  const deletedBtnLabel = opIsDeleted ? op.name : "Удалённые";
  return `<div class="jf-filter-bar jf-filter-bar--analytics-op" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px">
    <button type="button" class="jf-filter-btn jf-filter-btn--plain${selActive ? " is-active-pick" : ""}" onclick="openAnalyticsActiveOperatorPicker(this)" title="Выбор работающего оператора">
      <span class="jf-filter-btn-label">${escapeHtml(activeBtnLabel)}</span>
      <span class="jf-filter-btn-caret">▾</span>
    </button>
    <button type="button" class="jf-filter-btn jf-filter-btn--plain${opIsDeleted ? " is-active-pick" : ""}" onclick="openAnalyticsDeletedOperatorPicker(this)" title="Выбор удалённого оператора">
      <span class="jf-filter-btn-label">${escapeHtml(deletedBtnLabel)}</span>
      <span class="jf-filter-btn-caret">▾</span>
    </button>
  </div>`;
}
// Spec item 23: the Operators tab opens as an overview like the Models tab (count, revenue, shares, one card per
// operator); a card opens the existing detail screen. Totals use the same approved entries as the Models tab.
function buildAnalyticsOperatorsBreakdown(entriesArg){
  const entries = Array.isArray(entriesArg) ? entriesArg : getAnalyticsApprovedEntries();
  const groups = new Map();
  entries.forEach((e)=>{
    const byId = e.operatorId ? findOperatorByUuid(String(e.operatorId)) : null;
    const op = byId || (e.tg ? findOperatorByTg(e.tg) : null);
    const key = op ? String(op._uuid || op.tg) : "__none__";
    if(!groups.has(key)) groups.set(key, { op, entries: [] });
    groups.get(key).entries.push(e);
  });
  (OPS || []).forEach((op)=>{
    const key = String(op._uuid || op.tg);
    if(!groups.has(key)) groups.set(key, { op, entries: [] });
  });
  const total = sumEntriesAmount(entries);
  const rows = [...groups.values()].map((g)=>{
    const amount = sumEntriesAmount(g.entries);
    const kinds = buildTypeBreakdown(g.entries, amount).filter(k=>k.id !== "kpi" && k.amount > 0)
      .map(k=>({ ...k, pct: amount > 0 ? Math.round(k.amount / amount * 100) : 0 }));
    const kpi = new Map();
    g.entries.filter(e=>(e.typeId || "")==="kpi").forEach((e)=>{
      const sub = String(e.subtype || "Без подтипа").trim();
      kpi.set(sub, (kpi.get(sub) || 0) + 1);
    });
    const op = g.op;
    return {
      op,
      name: op ? String(op.name || "") : "Без оператора",
      deleted: op ? isAnalyticsDeletedOperator(op) : false,
      color: op?.color || "var(--blue)",
      amount,
      pct: total > 0 ? amount / total : 0,
      kinds,
      kpi: [...kpi.entries()].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])),
    };
  })
  // Deleted operators and the "no operator" bucket only when they brought money in this period.
  .filter(r=>r.amount > 0 || (r.op && !r.deleted))
  .sort((a,b)=>b.amount-a.amount || a.name.localeCompare(b.name, "ru"));
  return { rows, total };
}

// Owner, 2026-12-16: one card look for operators and models. Closed: name, share of revenue, revenue and the
// change against the same dates one month earlier (1-15 Dec -> 1-15 Nov); everything else when opened.
function _analyticsPrevRange(){
  if(S.analyticsPeriod === "alltime") return null;
  const { from, to } = getAnalyticsRange();
  if(!from || !to) return null;
  const back = (d, keepMonthEnd)=>{
    const last = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
    const isEnd = d.getDate() === new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return new Date(d.getFullYear(), d.getMonth() - 1, keepMonthEnd && isEnd ? last : Math.min(d.getDate(), last));
  };
  let prevTo = back(to, true);
  // A range that is still running is compared up to the end of the same payroll half one month earlier:
  // on 14 Dec «Месяц» (1-31 Dec, so far 1-14) is compared with 1-15 Nov (owner's example).
  const today = _startOfDay(new Date());
  if(to >= today){
    const halfEnd = today.getDate() <= 15 ? new Date(today.getFullYear(), today.getMonth(), 15)
      : new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const cap = back(halfEnd, true);
    if(cap < prevTo) prevTo = cap;
  }
  return { from: back(from, false), to: prevTo };
}
function _analyticsPrevLabel(r){
  if(!r) return "";
  const m = (d)=>d.toLocaleString("ru", { month: "short" });
  if(r.from.getMonth() === r.to.getMonth() && r.from.getFullYear() === r.to.getFullYear()){
    return r.from.getDate() === r.to.getDate() ? `${r.from.getDate()} ${m(r.from)}` : `${r.from.getDate()}-${r.to.getDate()} ${m(r.from)}`;
  }
  return `${r.from.getDate()} ${m(r.from)} - ${r.to.getDate()} ${m(r.to)}`;
}
// Approved entries of the previous range (null while loading).
function getAnalyticsPrevEntries(){
  const r = _analyticsPrevRange();
  if(!r || typeof IncomeApi === "undefined" || typeof IncomeApi.list !== "function") return null;
  const key = `${toIsoDate(r.from)}|${toIsoDate(r.to)}`;
  S.analyticsPrevEntries = S.analyticsPrevEntries || {};
  const cached = S.analyticsPrevEntries[key];
  if(Array.isArray(cached)) return _filterApprovedEntries(cached, r.from, r.to);
  if(cached === "loading") return null;
  S.analyticsPrevEntries[key] = "loading";
  IncomeApi.list({ from: toIsoDate(r.from), to: toIsoDate(r.to) })
    .then(res=>res.json().catch(()=>({})))
    .then(d=>{
      S.analyticsPrevEntries[key] = Array.isArray(d.entries)
        ? d.entries.map(e=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e) : [];
    })
    .catch(()=>{ S.analyticsPrevEntries[key] = []; })
    .finally(()=>{ if(S.page === "analytics" && (S.analyticsTab === "operators" || S.analyticsTab === "models")) renderAnalytics(); });
  return null;
}
function _analyticsDynamics(amount, prev){
  if(prev == null) return { pctHtml: "", moneyHtml: "" };
  const diff = Math.round(Number(amount || 0) - Number(prev || 0));
  const color = diff > 0 ? "var(--green)" : diff < 0 ? "var(--red)" : "var(--hint)";
  const sign = diff > 0 ? "+" : diff < 0 ? "-" : "";
  const money = `<span style="color:${color};font-weight:800">${sign}${fmtA(Math.abs(diff))}</span>`;
  let pct = "";
  if(Number(prev) > 0){
    const v = (Number(amount || 0) - Number(prev)) / Number(prev) * 100;
    pct = `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v).toFixed(1).replace(".", ",")}%`;
  } else if(Number(amount) > 0){
    pct = "новый";
  }
  return { pctHtml: pct ? `<span class="arank-dyn" style="color:${color}">${pct}</span>` : "", moneyHtml: money };
}
function toggleAnalyticsCard(key){
  if(!(S.analyticsOpenCards instanceof Set)) S.analyticsOpenCards = new Set();
  if(S.analyticsOpenCards.has(key)) S.analyticsOpenCards.delete(key);
  else S.analyticsOpenCards.add(key);
  renderAnalytics();
}
window.toggleAnalyticsCard = toggleAnalyticsCard;
function analyticsRankCardHtml(c){
  if(!(S.analyticsOpenCards instanceof Set)) S.analyticsOpenCards = new Set();
  const open = S.analyticsOpenCards.has(c.key);
  const top = c.amount > 0 && c.rank >= 1 && c.rank <= 3 ? c.rank : 0;
  const dyn = _analyticsDynamics(c.amount, c.prev);
  const sub = [`${Math.round((c.pct || 0) * 100)}% выручки агентства`];
  if(dyn.moneyHtml) sub.push(`${dyn.moneyHtml} к ${escapeHtml(c.prevLabel || "")}`);
  const badges = [
    top ? `<span class="arank-badge arank-badge-${top}">топ-${top} периода</span>` : "",
    ...(c.badges || []).map(b=>`<span class="arank-badge">${escapeHtml(b)}</span>`),
  ].join("");
  const keyJs = String(c.key).replace(/\\/g, "").replace(/'/g, "&#39;");
  return `<div class="card arank${top ? ` arank-top${top}` : ""}${open ? " open" : ""}">
      <div class="arank-head" onclick="toggleAnalyticsCard('${keyJs}')">
        ${c.avaHtml || ""}
        <div class="arank-main">
          <div class="arank-name"><span>${escapeHtml(c.name)}</span>${badges}</div>
          <div class="arank-sub">${sub.join(" · ")}</div>
        </div>
        <div class="arank-right">
          <b class="arank-amt">${fmtA(c.amount)}</b>${dyn.pctHtml}
          <span class="arank-chev">${open ? "▴" : "▾"}</span>
        </div>
      </div>
      ${open ? `<div class="arank-body">${c.bodyHtml || ""}</div>` : ""}
    </div>`;
}

function renderAnalyticsOperatorsOverview(){
  if(analyticsOperatorsModelsDataPending()) return renderAnalyticsTabLoadingCard();
  const { rows, total } = buildAnalyticsOperatorsBreakdown();
  const prevEntries = getAnalyticsPrevEntries();
  const prevByKey = new Map();
  if(Array.isArray(prevEntries)){
    buildAnalyticsOperatorsBreakdown(prevEntries).rows.forEach(r=>prevByKey.set(r.op ? String(r.op._uuid || r.op.tg) : "__none__", r.amount));
  }
  const prevLabel = _analyticsPrevLabel(_analyticsPrevRange());
  const { from:periodFrom, to:periodTo } = getAnalyticsRange();
  const activeCount = (OPS || []).length;
  const cards = rows.map((r, i)=>{
    const key = r.op ? String(r.op._uuid || r.op.tg) : "__none__";
    const goal = r.op && typeof operatorPlanForRange === "function" ? Number(operatorPlanForRange(r.op, periodFrom, periodTo) || 0) : 0;
    const click = r.op && r.op._uuid ? `selectAnalyticsOperatorByUuid('${String(r.op._uuid).replace(/'/g,"&#39;")}')` : "";
    const color = String(r.color || "#2563eb");
    const kindRows = r.kinds.length ? incomeKindRowsHtml(r.kinds.map(k=>({ ...k, label: k.label || k.name }))) : `<div style="font-size:11px;color:var(--hint)">Нет подтверждённых записей за период</div>`;
    const kpi = r.kpi.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${r.kpi.map(([name,count])=>`<span style="font-size:10px;background:rgba(139,92,246,.12);color:var(--c-c4b5fd,#c4b5fd);border:1px solid rgba(139,92,246,.28);padding:3px 7px;border-radius:8px;font-weight:800">${escapeHtml(name)}: ${count}</span>`).join("")}</div>` : "";
    const goalHtml = goal > 0 ? `<div style="font-size:11px;color:var(--hint);margin-top:9px">Цель <b style="color:var(--gold)">${fmtA(goal)}</b> · ${Math.round(r.amount / goal * 100)}%</div>
      <div style="height:4px;background:var(--wa-70);border-radius:2px;overflow:hidden;margin-top:4px"><div style="height:100%;width:${Math.max(3, Math.min(100, Math.round(r.amount / goal * 100)))}%;background:${color};border-radius:2px"></div></div>` : "";
    return analyticsRankCardHtml({
      key: "op:" + key, name: r.name, amount: r.amount, pct: r.pct, rank: i + 1,
      prev: Array.isArray(prevEntries) ? (prevByKey.get(key) || 0) : null, prevLabel,
      badges: r.deleted ? ["уволен"] : [],
      avaHtml: r.op ? opAva(r.op, 34) : `<div style="width:34px;height:34px;border-radius:50%;background:var(--wa-60);flex-shrink:0"></div>`,
      bodyHtml: `${kindRows}${kpi}${goalHtml}${click ? `<button type="button" class="sbtn" style="width:100%;margin-top:10px" onclick="${click}">Разбор оператора</button>` : ""}`,
    });
  }).join("");
  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px">👤 ОПЕРАТОРОВ</div>
        <div style="font-size:22px;font-weight:700;color:var(--num-neutral)">${activeCount}</div>
      </div>
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px">💰 ВЫРУЧКА</div>
        <div style="font-size:22px;font-weight:700;color:var(--green)">${fmtA(total)}</div>
      </div>
    </div>
    <div class="card"><div class="ct">Доли операторов</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center"><div style="position:relative;height:150px;width:100%;overflow:hidden"><canvas id="a-ops-share-chart"></canvas></div><div id="a-ops-share-legend" style="max-height:150px;overflow:auto;padding-right:4px"></div></div></div>
    ${cards || `<div class="empty"><div class="empty-icon">👤</div><div>Нет операторов</div></div>`}
  `;
}

let _aOpsShareChartInst = null;
let __analyticsOpsShareChartToken = 0;
function drawAnalyticsOperatorsShareChart(){
  const drawToken = ++__analyticsOpsShareChartToken;
  if(_aOpsShareChartInst){ _aOpsShareChartInst.destroy(); _aOpsShareChartInst = null; }
  const ctx = document.getElementById("a-ops-share-chart"); if(!ctx) return;
  const { rows, total } = buildAnalyticsOperatorsBreakdown();
  const withMoney = rows.filter(r=>r.amount > 0);
  if(!withMoney.length) return;
  // Top 4 by name, the rest as "Другие" (spec mockup).
  const top = withMoney.slice(0, 4);
  const rest = withMoney.slice(4);
  const parts = top.map(r=>({ name: r.name, amount: r.amount, color: String(r.color || "#2563eb") }));
  if(rest.length) parts.push({ name: "Другие", amount: rest.reduce((s,r)=>s+r.amount,0), color: "#64748b" });
  const solid = (c)=>/^#/.test(c) ? c : "#2563eb";
  const paint = ()=>{
    if(drawToken !== __analyticsOpsShareChartToken || !document.getElementById("a-ops-share-chart")?.isConnected) return;
    _aOpsShareChartInst = new Chart(ctx, { type: "doughnut",
      data: { labels: parts.map(p=>p.name), datasets: [{ data: parts.map(p=>Math.round(p.amount)), backgroundColor: parts.map(p=>solid(p.color)+"cc"), borderColor: parts.map(p=>solid(p.color)), borderWidth: 2, borderRadius: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: { duration: 400 }, cutout: "58%",
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c=>`${c.label}: ${fmtA(c.raw)} (${total>0?Math.round(c.raw/total*100):0}%)` }, backgroundColor: "rgba(0,0,0,.85)", titleColor: "#fff", bodyColor: "#94a3b8" } } } });
  };
  if(typeof Chart !== "undefined") paint();
  else if(window.MiniAppChartLoader) MiniAppChartLoader.ensureChartJs().then(paint).catch(()=>{});
  const legendEl = document.getElementById("a-ops-share-legend");
  if(legendEl){
    legendEl.innerHTML = parts.map(p=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 0;font-size:10px;line-height:1.2">
      <span style="display:flex;align-items:center;gap:5px;min-width:0"><span style="width:8px;height:8px;border-radius:50%;background:${solid(p.color)};flex-shrink:0"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</span></span>
      <span style="font-weight:800;color:var(--text);white-space:nowrap">${fmtA(p.amount)} · ${total>0?Math.round(p.amount/total*100):0}%</span>
    </div>`).join("");
  }
}

function showAnalyticsOperatorsOverview(){
  S.analyticsOpsMode = "list";
  renderAnalytics();
}

function renderAnalyticsOperators(){
  if(S.analyticsOpsMode !== "detail") return renderAnalyticsOperatorsOverview();
  const backBtn = `<button type="button" onclick="showAnalyticsOperatorsOverview()" style="background:none;border:none;color:var(--blue);font-size:13px;font-weight:800;padding:0 0 10px;cursor:pointer">‹ Все операторы</button>`;
  return backBtn + renderAnalyticsOperatorsDetail();
}

function renderAnalyticsOperatorsDetail(){
  const op=getAnalyticsSelectedOperator();
  if(!op) return '<div class="empty"><div class="empty-icon">👤</div><div>Нет операторов</div></div>';
  if(analyticsOperatorsModelsDataPending()){
    return renderAnalyticsOperatorsPickerBar(op) + renderAnalyticsTabLoadingCard();
  }
  const opIsDeleted = isAnalyticsDeletedOperator(op);
  const {from:periodFrom, to:periodTo} = getAnalyticsRange();
  const opEntries=getAnalyticsApprovedEntries({ opTg: op.tg, opId: op._uuid });
  const opTotal=sumEntriesAmount(opEntries);
  const dayRows=buildDailyRowsFromEntries(opEntries, periodFrom, periodTo);
  const opAvgDay=dayRows.length?Math.round(opTotal/dayRows.length):0;
  const positiveRows=dayRows.filter(r=>r.value>0);
  const bestRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value>a.value?b:a,positiveRows[0]):null;
  const worstRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value<a.value?b:a,positiveRows[0]):null;
  const twRows=dayRows.slice(-7), twTotal=twRows.reduce((s,r)=>s+(r.value||0),0);
  const pwRows=dayRows.slice(-14,-7), pwTotal=pwRows.length?pwRows.reduce((s,r)=>s+(r.value||0),0):0;
  const wkChg=changePct(twTotal, pwTotal);
  const periodGoal=typeof operatorPlanForRange === "function"
    ? operatorPlanForRange(op, periodFrom, periodTo)
    : 0;
  const pct=periodGoal>0?Math.min(Math.round(opTotal/periodGoal*100),100):0;
  const expNow=periodGoal;
  const opTempo=expNow>0?Math.round((opTotal/expNow-1)*100):0;
  const tClass=opTempo>=10?"ahead":opTempo<=-10?"behind":"ontrack";
  const prevRange=getPreviousRange(periodFrom, periodTo);
  const prevPeriodTotal=sumEntriesAmount(getApprovedEntriesByExplicitRange(prevRange.from, prevRange.to, {opTg: op.tg, opId: op._uuid}));
  const opChgPct=changePct(opTotal, prevPeriodTotal);

  const incomeByType = buildTypeBreakdown(opEntries, opTotal);
  const modelStats = buildModelBreakdown(opEntries, opTotal);

  const opPickerBtns = renderAnalyticsOperatorsPickerBar(op);

  return `
    ${opPickerBtns}

    <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
      ${opAva(op,44)}
      <div>
        <div style="font-size:18px;font-weight:700">${op.name}${opIsDeleted?` <span style="font-size:12px;color:var(--c-fca5a5,#fca5a5);font-weight:800">[уволен]</span>`:""}</div>
        <div style="font-size:12px;color:var(--hint);margin-top:3px;display:flex;align-items:center;gap:6px">${getPeriodLabel()}
          <span style="background:${opChgPct===null?(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)"):opChgPct>=0?"rgba(74,222,128,.15)":"rgba(248,113,113,.15)"};color:${changeBadgeColor(opChgPct)};font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px">${changeBadgeText(opChgPct)}</span>
        </div>
      </div>
      ${op.online?`<span style="margin-left:auto;display:flex;align-items:center;gap:5px;font-size:12px;color:var(--green)"><span class="online-dot"></span>онлайн</span>`:""}
    </div>

    <div class="tempo ${tClass}" style="margin-bottom:12px">
      ${tClass==="ahead"?"📈":tClass==="behind"?"⚠️":"⚡"}
      <span>${tClass==="ahead"?`Опережение на ${opTempo}%`:tClass==="behind"?`Отстаёт на ${Math.abs(opTempo)}%`:`По плану (+${opTempo}%)`}</span>
    </div>

    <div class="card" style="margin-bottom:12px">
      <div style="font-size:32px;font-weight:800;color:var(--green)">${fmtA(opTotal)}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${getPeriodLabel()} · план ${fmtA(periodGoal)}</div>
    </div>

    <div class="card" style="margin-bottom:10px">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--wa-60)">
        <div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">📊 СР. В ДЕНЬ</div>
        <div style="font-size:20px;font-weight:700;color:var(--green)">${fmtA(opAvgDay)}</div></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--wa-60)">
        <div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">🔥 ЛУЧШИЙ ДЕНЬ</div>
        <div style="font-size:20px;font-weight:700;color:var(--green)">${fmtA(bestRow?bestRow.value:0)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:1px">${bestRow?bestRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-"}</div></div>
        ${bestRow?`<button onclick="showDayStatsSheet(${bestRow.date.getDate()}, ${bestRow.date.getFullYear()}, ${bestRow.date.getMonth()})" style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.25);color:var(--green);font-size:11px;font-weight:700;padding:7px 12px;border-radius:10px;cursor:pointer">→</button>`:`<span style="font-size:11px;color:var(--hint)">-</span>`}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0 2px">
        <div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">📉 ХУДШИЙ ДЕНЬ</div>
        <div style="font-size:20px;font-weight:700;color:var(--red)">${fmtA(worstRow?worstRow.value:0)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:1px">${worstRow?worstRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-"}</div></div>
        ${worstRow?`<button onclick="showDayStatsSheet(${worstRow.date.getDate()}, ${worstRow.date.getFullYear()}, ${worstRow.date.getMonth()})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.25);color:var(--red);font-size:11px;font-weight:700;padding:7px 12px;border-radius:10px;cursor:pointer">→</button>`:`<span style="font-size:11px;color:var(--hint)">-</span>`}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr;gap:8px;margin-bottom:10px">
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">📅 ЭТА НЕДЕЛЯ</div>
        <div style="font-size:18px;font-weight:700;color:var(--green)">${fmtA(twTotal)}</div>
        <div style="font-size:10px;margin-top:2px;color:${changeBadgeColor(wkChg)}">${wkChg===null?"нет данных":`${wkChg>=0?"+":""}${wkChg}% vs пред. нед.`}</div>
      </div>
    </div>

    <div class="card">
      <div class="ct">По дням</div>
      <div style="position:relative;height:130px;width:100%;overflow:hidden"><canvas id="a-op-chart"></canvas></div>
    </div>

    <div class="card">
      <div class="ct">Доход по типу</div>
      ${incomeByType.map(it=>{
        const amt=Math.round(it.amount||0);
        return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--wa-40)">
          <span style="font-size:14px;flex-shrink:0">${it.icon}</span>
          <div style="flex:1">
            <div style="display:flex;justify-content:space-between;margin-bottom:3px">
              <span style="font-size:12px">${it.name}</span>
              <span style="font-size:12px;font-weight:700;color:${it.color}">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${it.pct}%)</span></span>
            </div>
            <div style="height:3px;background:var(--wa-70);border-radius:2px;overflow:hidden">
              <div style="height:100%;width:${Math.max(4,it.pct)}%;background:${it.color};border-radius:2px"></div>
            </div>
          </div>
        </div>`;
      }).join("")}
    </div>

    <div class="card">
      <div class="ct">По моделям</div>
      ${modelStats.map(m=>{
        const amt=Math.round(m.amount||0);
        const pctm=Math.round((m.pct||0)*100);
        return `<div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <div style="display:flex;align-items:center;gap:7px"><span style="width:9px;height:9px;border-radius:50%;background:${m.color};display:inline-block"></span><span style="font-size:13px;font-weight:600">${m.name}</span></div>
            <span style="font-size:13px;font-weight:700;color:var(--green)">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${pctm}%)</span></span>
          </div>
          <div style="display:flex;gap:5px">
            <span style="font-size:10px;color:var(--hint);background:var(--wa-50);padding:2px 7px;border-radius:5px">🧾 ${m.count} оп.</span>
          </div>
          ${incomeKindRowsHtml(m.kinds)}
        </div>`;
      }).join("")}
    </div>
    `;
}

// Spec item 17: pages grouped under their model (person). A group row = sum of its pages and opens into
// the pages; each page shows its platforms (OnlyFans, Fansly...), Crypto and Crypto by requisite. Pages without a model are
// listed on their own as before. Sum of a model = sum of its pages.
function buildAnalyticsModelUnits(entries, totalRev){
  const pages = buildModelBreakdown(entries, totalRev);
  const pageInfo = (p)=>(typeof findModelRef === "function" ? findModelRef(p.modelId || p.name) : null);
  const groups = new Map();
  const units = [];
  pages.forEach((p)=>{
    const ref = pageInfo(p);
    const page = { ...p };
    if(ref && ref.groupId){
      if(!groups.has(ref.groupId)){
        const g = { type: "group", id: ref.groupId, name: ref.groupName || "Модель", color: modelColorByName(ref.groupName || ""), amount: 0, pages: [] };
        groups.set(ref.groupId, g);
        units.push(g);
      }
      const g = groups.get(ref.groupId);
      g.pages.push(page);
      g.amount += Number(p.amount || 0);
    } else {
      units.push({ type: "page", id: p.modelId || p.name, name: p.name, color: p.color, amount: Number(p.amount || 0), pages: [page], deleted: p.deleted });
    }
  });
  // Pages of a model without income in the period are listed with $0 (they are still that model's pages).
  (MODELS || []).forEach((m)=>{
    if(!m.groupId || !m.active) return;
    let g = groups.get(m.groupId);
    if(!g){
      g = { type: "group", id: m.groupId, name: m.groupName || "Модель", color: modelColorByName(m.groupName || ""), amount: 0, pages: [] };
      groups.set(m.groupId, g);
      units.push(g);
    }
    if(!g.pages.some(p=>String(p.modelId) === String(m._uuid) || p.name === m.name)){
      g.pages.push({ name: m.name, modelId: m._uuid, amount: 0, kinds: [], color: modelColorByName(m.name) });
    }
  });
  const total = units.reduce((s,u)=>s + u.amount, 0) || Number(totalRev || 0);
  units.forEach((u)=>{
    u.pct = total > 0 ? u.amount / total : 0;
    u.pages.sort((a,b)=>Number(b.amount||0) - Number(a.amount||0) || String(a.name).localeCompare(String(b.name), "ru"));
  });
  units.sort((a,b)=>b.amount - a.amount);
  return units;
}

// Vlad's comment on item 12: one row per kind ("Crypto · TG Wallet  $371 · 28%"), like the page card (item 16),
// instead of one long line.
function _analyticsKindRows(kinds){
  const list = (kinds || []).filter(k=>Number(k.amount||0) > 0);
  const total = list.reduce((s,k)=>s + Number(k.amount||0), 0);
  const rows = list.map(k=>({ ...k, pct: total > 0 ? Math.round(Number(k.amount||0) / total * 100) : 0 }))
    .sort((a,b)=>Number(b.amount||0) - Number(a.amount||0));
  return typeof incomeKindRowsHtml === "function" ? incomeKindRowsHtml(rows) : _analyticsPageMoneyLines(rows);
}
function _analyticsPageMoneyLines(kinds){
  const list = (kinds || []).filter(k=>Number(k.amount||0) > 0);
  const platformParts = list.filter(k=>k.base === "standard").map(k=>`${escapeHtml(k.label)} ${fmtA(Math.round(k.amount))}`);
  const alt = list.filter(k=>k.base === "alt");
  const altTotal = alt.reduce((s,k)=>s + Number(k.amount||0), 0);
  const top = platformParts.concat(altTotal > 0 ? [`<span style="color:var(--gold)">Crypto ${fmtA(Math.round(altTotal))}</span>`] : []).join(" · ");
  const altLine = alt.map(k=>`${escapeHtml(String(k.label).replace(/^Crypto · /, ""))} ${fmtA(Math.round(k.amount))}`).join(" · ");
  return `${top ? `<div style="font-size:10px;color:var(--hint);margin-top:2px">${top}</div>` : ""}${altLine ? `<div style="font-size:10px;color:var(--hint);margin-top:1px">↳ ${altLine}</div>` : ""}`;
}

// Model groups (pages of one model) are needed to group pages into models.
let __analyticsModelExtras = { loadedAt: 0, loading: false };
function ensureAnalyticsModelExtras(force=false){
  const fresh = __analyticsModelExtras.loadedAt && (Date.now() - __analyticsModelExtras.loadedAt) < 60000;
  if((fresh && !force) || __analyticsModelExtras.loading || typeof loadModelGroupsFull !== "function") return;
  __analyticsModelExtras.loading = true;
  Promise.resolve(loadModelGroupsFull()).catch(()=>null).finally(()=>{
    __analyticsModelExtras.loading = false;
    __analyticsModelExtras.loadedAt = Date.now();
    if(S.page === "analytics" && S.analyticsTab === "models") renderAnalytics();
  });
}

function toggleAnalyticsModelGroup(id){
  if(!(S.analyticsOpenModelGroups instanceof Set)) S.analyticsOpenModelGroups = new Set();
  const key = String(id);
  if(S.analyticsOpenModelGroups.has(key)) S.analyticsOpenModelGroups.delete(key);
  else S.analyticsOpenModelGroups.add(key);
  renderAnalytics();
}
window.toggleAnalyticsModelGroup = toggleAnalyticsModelGroup;

function renderAnalyticsModels(){
  if(analyticsOperatorsModelsDataPending()) return renderAnalyticsTabLoadingCard();
  const approvedEntries=getAnalyticsApprovedEntries();
  const totalRev=sumEntriesAmount(approvedEntries);
  const units=buildAnalyticsModelUnits(approvedEntries, totalRev);
  ensureAnalyticsModelExtras();
  const kpiByModel=new Map();
  approvedEntries.filter(e=>(e.typeId||"")==="kpi").forEach(e=>{
    const model=e.model||"-";
    const subtype=(e.subtype||"Без подтипа").trim();
    if(!kpiByModel.has(model)) kpiByModel.set(model,new Map());
    const m=kpiByModel.get(model);
    m.set(subtype,(m.get(subtype)||0)+1);
  });
  if(!(S.analyticsOpenModelGroups instanceof Set)) S.analyticsOpenModelGroups = new Set();
  const personCount = units.length ? new Set(units.map(u=>u.type+":"+u.id)).size : 0;
  const groupedPages = (MODELS || []).filter(m=>m.groupId).length;

  const kpiChips = (pages)=>{
    const merged = new Map();
    pages.forEach(p=>(kpiByModel.get(p.name)||new Map()).forEach((c,n)=>merged.set(n,(merged.get(n)||0)+c)));
    const kpis = Array.from(merged.entries()).sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]));
    return `<div style="margin-top:9px;padding-top:8px;border-top:1px solid var(--wa-60)">
          <div style="font-size:10px;color:var(--hint);font-weight:800;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px">KPI по модели</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${kpis.length?kpis.map(([name,count])=>`<span style="font-size:10px;background:rgba(139,92,246,.12);color:var(--c-c4b5fd,#c4b5fd);border:1px solid rgba(139,92,246,.28);padding:4px 8px;border-radius:8px;font-weight:800">${escapeHtml(name)}: ${count}</span>`).join(""):`<span style="font-size:11px;color:var(--hint)">Нет KPI за период</span>`}
          </div>
        </div>`;
  };

  // Opened model: its pages, and inside each page the requisites the money came through (owner, 2026-12-16).
  const pagesBody = (u)=>u.pages.map(p=>`<div class="arank-page">
        <div class="arank-page-head"><span>${escapeHtml(p.name)}${p.deleted ? " (удалена)" : ""}</span><b>${fmtA(Math.round(p.amount||0))}</b></div>
        ${_analyticsKindRows(p.kinds) || `<div style="font-size:11px;color:var(--hint);padding:2px 0">Нет поступлений за период</div>`}
      </div>`).join("");
  const prevEntries = getAnalyticsPrevEntries();
  const prevByKey = new Map();
  if(Array.isArray(prevEntries)){
    buildAnalyticsModelUnits(prevEntries, sumEntriesAmount(prevEntries)).forEach(u=>prevByKey.set(u.type + ":" + u.id, u.amount));
  }
  const prevLabel = _analyticsPrevLabel(_analyticsPrevRange());
  const unitCard = (u, i)=>analyticsRankCardHtml({
    key: "model:" + u.type + ":" + u.id,
    name: u.name + (u.type === "group" ? ` · ${u.pages.length} стр.` : (u.deleted ? " (удалена)" : "")),
    amount: Math.round(u.amount || 0), pct: u.pct, rank: i + 1,
    prev: Array.isArray(prevEntries) ? (prevByKey.get(u.type + ":" + u.id) || 0) : null, prevLabel,
    avaHtml: `<div style="width:12px;height:12px;border-radius:50%;background:${u.color};flex-shrink:0"></div>`,
    bodyHtml: pagesBody(u) + kpiChips(u.pages),
  });

  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px">📋 МОДЕЛЕЙ</div>
        <div style="font-size:22px;font-weight:700;color:var(--num-neutral)">${groupedPages ? personCount : MODELS.length}</div>
        ${groupedPages ? `<div style="font-size:10px;color:var(--hint)">страниц: ${MODELS.length}</div>` : ""}
      </div>
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px">💰 ВЫРУЧКА</div>
        <div style="font-size:22px;font-weight:700;color:var(--green)">${fmtA(totalRev)}</div>
      </div>
    </div>

    <div class="card"><div class="ct">Доли моделей</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center"><div style="position:relative;height:150px;width:100%;overflow:hidden"><canvas id="a-mod-chart"></canvas></div><div id="a-mod-legend" style="max-height:150px;overflow:auto;padding-right:4px"></div></div></div>

    ${units.map(unitCard).join("")}
    `;
}

function drawAnalyticsFinanceChart(){
  const vm = getAnalyticsScreenVm();
  let points = [];
  if(vm && Array.isArray(vm.daily) && vm.daily.length){
    points = vm.daily.map((row)=>({
      k: String(row.day || row.date || row.d || ""),
      v: Number(row.amount || row.total || 0),
      d: new Date(String(row.day || row.date || row.d || "") + "T00:00:00"),
    })).filter((p)=>p.k && !isNaN(p.d.getTime())).sort((a,b)=>a.d-b.d);
  }else{
    const approvedEntries = getAnalyticsApprovedEntries();
    const map = new Map();
    approvedEntries.forEach(e=>{
      const d = _entryDate(e);
      if(!d) return;
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
      map.set(k, (map.get(k)||0) + Math.max(0, Number(e.amt||0)));
    });
    points = Array.from(map.entries())
      .map(([k,v])=>({k, v, d:new Date(`${k}T00:00:00`)}))
      .sort((a,b)=>a.d-b.d);
  }
  const labels = points.map(p=>p.d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}));
  const dt = points.map(p=>Math.round(p.v));
  const ctx=document.getElementById("a-finance-chart"); if(!ctx) return;
  if(_aChartInst && _aChartInst.canvas === ctx){
    _aChartInst.data.labels = labels;
    _aChartInst.data.datasets[0].data = dt;
    _aChartInst.options.animation = false;
    _aChartInst.update("none");
    return;
  }
  if(_aChartInst){ _aChartInst.destroy(); _aChartInst=null; }
  const drawFinanceChart = () => {
  _aChartInst=new Chart(ctx,{type:"bar",
    data:{labels,datasets:[{data:dt,backgroundColor:"rgba(96,165,250,.5)",borderColor:"#60a5fa",borderWidth:1,borderRadius:3}]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>fmtA(c.raw)},backgroundColor:"rgba(0,0,0,.85)",titleColor:"#fff",bodyColor:"#94a3b8"}},
      scales:{x:{grid:{display:false},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),font:{size:9},maxTicksLimit:10}},y:{grid:{color:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),font:{size:9},callback:v=>"$"+v}}}}});
  };
  if(window.MiniAppChartLoader){
    MiniAppChartLoader.ensureChartJs().then(drawFinanceChart).catch(()=>{});
  } else {
    drawFinanceChart();
  }
}

function drawAnalyticsOpChart(){
  if(_aOpChartInst){ _aOpChartInst.destroy(); _aOpChartInst=null; }
  const op= getAnalyticsSelectedOperator(); if(!op) return;
  const {from:periodFrom, to:periodTo}=getAnalyticsRange();
  const rows=buildDailyRowsFromEntries(getAnalyticsApprovedEntries({opTg:op.tg, opId:op._uuid}), periodFrom, periodTo);
  const data=rows.map(r=>Math.round(r.value||0));
  const planLine=rows.map(r=>Math.round(
    typeof operatorPlanForRange === "function" ? operatorPlanForRange(op, r.date, r.date) : 0
  ));
  const ctx=document.getElementById("a-op-chart"); if(!ctx) return;
  const paint = () => {
    if(typeof Chart === "undefined") return;
    _aOpChartInst=new Chart(ctx,{type:"bar",
      data:{labels:rows.map(r=>r.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})),datasets:[
        {data,backgroundColor:"rgba(251,146,60,.55)",borderColor:"#fb923c",borderWidth:1,borderRadius:3},
        {data:planLine,type:"line",borderColor:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),borderDash:[4,3],borderWidth:1.5,fill:false,pointRadius:0,label:"План"}]},
      options:{responsive:true,maintainAspectRatio:false,animation:{duration:300},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>`${c.dataset.label||"Факт"}: ${fmtA(c.raw)}`},backgroundColor:"rgba(0,0,0,.85)",titleColor:"#fff",bodyColor:"#94a3b8"}},
        scales:{x:{grid:{display:false},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),font:{size:9},maxTicksLimit:10}},y:{grid:{color:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),font:{size:9},callback:v=>"$"+v}}}}});
  };
  if(window.MiniAppChartLoader){
    MiniAppChartLoader.ensureChartJs().then(paint).catch(()=>{});
  } else {
    paint();
  }
}

function drawAnalyticsModelsChart(){
  const drawToken = ++__analyticsModelsChartToken;
  if(_aModChartInst){ _aModChartInst.destroy(); _aModChartInst=null; }
  const approvedEntries=getAnalyticsApprovedEntries();
  const totalRev=sumEntriesAmount(approvedEntries);
  // Spec item 17: shares by model (person); pages without a model count on their own.
  const mData=buildAnalyticsModelUnits(approvedEntries, totalRev).filter(u=>u.amount>0)
    .map(u=>({ name: u.name, amount: u.amount, color: u.color, deleted: !!u.deleted }));
  const ctx=document.getElementById("a-mod-chart"); if(!ctx) return;
  if(!mData.length) return;
  const labels=mData.map(m=>`${m.name}${m.deleted ? " (удалена)" : ""}`);
  const chartData={
    labels,
    datasets:[{
      data:mData.map(m=>Math.round(m.amount||0)),
      backgroundColor:mData.map(m=>m.color+"cc"),
      borderColor:mData.map(m=>m.color),
      borderWidth:2,
      borderRadius:4,
    }],
  };
  const paint=()=>{
    if(drawToken!==__analyticsModelsChartToken || !document.getElementById("a-mod-chart")?.isConnected) return;
    _aModChartInst=new Chart(ctx,{type:"doughnut",data:chartData,
      options:{responsive:true,maintainAspectRatio:false,animation:{duration:400},cutout:"58%",
        plugins:{legend:{display:false},
          tooltip:{callbacks:{label:c=>`${c.label}: ${fmtA(c.raw)} (${totalRev>0?Math.round(c.raw/totalRev*100):0}%)`},backgroundColor:"rgba(0,0,0,.85)",titleColor:"#fff",bodyColor:"#94a3b8"}}}});
  };
  if(typeof Chart !== "undefined") paint();
  else if(window.MiniAppChartLoader) MiniAppChartLoader.ensureChartJs().then(paint).catch(()=>{});
  const legendEl = document.getElementById("a-mod-legend");
  if(legendEl){
    legendEl.innerHTML = mData.map(m=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 0;font-size:10px;line-height:1.2">
      <span style="display:flex;align-items:center;gap:5px;min-width:0"><span style="width:8px;height:8px;border-radius:50%;background:${m.color};flex-shrink:0"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(m.name)}${m.deleted ? " (удалена)" : ""}</span></span>
      <span style="font-weight:800;color:var(--text);white-space:nowrap">${fmtA(m.amount||0)}</span>
    </div>`).join("");
  }
}

function _analyticsExpenseFilterBarHtml(){
  const J = window.JournalFilterSheets;
  const f = _ensureAnalyticsExpenseFilters();
  const { from, to } = getAnalyticsRange();
  const ranged = (EXPENSES || []).filter(e=>_expenseInRange(e, from, to));
  const typeMap = Object.fromEntries([...new Set(ranged.map(e=>String(e.type||"")).filter(Boolean))].map(v=>[v,v]));
  const modelMap = Object.fromEntries([...new Set(ranged.map(e=>String(e.model||"")).filter(Boolean))].map(v=>[v,v]));
  const socialMap = Object.fromEntries([...new Set(ranged.map(e=>String(e.social||"")).filter(Boolean))].map(v=>[v,v]));
  if(!J){
    return `<button onclick="showAnalyticsExpenseFilterSheet()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:10px;font-weight:800;padding:6px 8px;border-radius:8px;cursor:pointer">Фильтр</button>`;
  }
  const state = { types: f.types, models: f.models, operators: f.socials };
  return J.renderFilterBar(state, [
    { id: "type", all: "Все типы", map: typeMap },
    { id: "model", all: "Все модели", map: modelMap },
    { id: "operator", all: "Все источники", map: socialMap },
  ], {
    open: (dim) => `showAnalyticsExpenseFilterPopover('${dim.id}', this)`,
    reset: "_resetAnalyticsExpenseFilters()",
  });
}

function showAnalyticsExpenseFilterPopover(dimension, anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const f = _ensureAnalyticsExpenseFilters();
  const state = { types: f.types, models: f.models, operators: f.socials };
  const { from, to } = getAnalyticsRange();
  const ranged = (EXPENSES || []).filter(e=>_expenseInRange(e, from, to));
  if(dimension==="type"){
    const items = [...new Set(ranged.map(e=>String(e.type||"")).filter(Boolean))].sort().map(v=>[v,v]);
    J.showJournalFilterPopover("type", { title: "Тип расхода", items }, state, (draft)=>{
      S.analyticsExpenseFilters = { types: draft.types, models: draft.models, socials: draft.operators };
      renderAnalytics();
    }, anchorBtn);
    return;
  }
  if(dimension==="model"){
    const items = [...new Set(ranged.map(e=>String(e.model||"")).filter(Boolean))].sort().map(v=>[v,v]);
    J.showJournalFilterPopover("model", { title: "Модель", items }, state, (draft)=>{
      S.analyticsExpenseFilters = { types: draft.types, models: draft.models, socials: draft.operators };
      renderAnalytics();
    }, anchorBtn);
    return;
  }
  if(dimension==="operator"){
    const items = [...new Set(ranged.map(e=>String(e.social||"")).filter(Boolean))].sort().map(v=>[v,v]);
    J.showJournalFilterPopover("operator", { title: "Источник", items }, state, (draft)=>{
      S.analyticsExpenseFilters = { types: draft.types, models: draft.models, socials: draft.operators };
      renderAnalytics();
    }, anchorBtn);
  }
}

function _resetAnalyticsExpenseFilters(){
  S.analyticsExpenseFilters = { types: new Set(), models: new Set(), socials: new Set() };
  if(window.JournalFilterSheets) window.JournalFilterSheets.closeJournalFilterPopover();
  renderAnalytics();
}

function showAnalyticsExpenseFilterSheet(){
  showAnalyticsExpenseFilterPopover("type", null);
}

function showAnalyticsFilterSheet(){
  S.analyticsFilterOpen=true;
  renderAnalytics();
}

function setAnalyticsPeriod(p){
  S.analyticsPeriod=p;
  S.analyticsPeriodShift=0;
  S.analyticsFilterOpen=false;
  if(p!=="custom"){ S.analyticsCustomFrom=""; S.analyticsCustomTo=""; }
  closeSheet();
  window.MiniAppStore?.invalidateScreens?.(["analytics"]);
  // Paint from the already loaded entries immediately. Network refresh runs
  // in the background so a global filter never blocks the analytics shell.
  renderAnalytics();
  reloadAnalyticsScreen(true).then(()=>renderAnalytics()).catch(()=>null);
}

function shiftAnalyticsGlobalPeriod(delta){
  const p = String(S.analyticsPeriod || "month");
  if(!["yesterday","week","month"].includes(p)) return;
  const step = Number(delta || 0);
  S.analyticsPeriodShift = Number(S.analyticsPeriodShift || 0) + step;
  renderAnalytics();
  reloadAnalyticsScreen(true).then(()=>renderAnalytics()).catch(()=>null);
}
function toggleAnalyticsModelIncomeSort(){
  S.analyticsModelIncomeSort = S.analyticsModelIncomeSort === "asc" ? "desc" : "asc";
  renderAnalytics();
}
function applyCustomPeriod(){
  const from=S.analyticsCustomFrom||"";
  const to=S.analyticsCustomTo||"";
  if(!from){ toast("Укажите начало периода"); return; }
  S.analyticsPeriod="custom"; S.analyticsCustomFrom=from; S.analyticsCustomTo=to||from;
  S.analyticsPeriodShift=0;
  S.analyticsFilterOpen=false;
  window.MiniAppStore?.invalidateScreens?.(["analytics"]);
  renderAnalytics();
  reloadAnalyticsScreen(true).then(()=>renderAnalytics()).catch(()=>null);
}
function buildAnalyticsOperatorPeriodTotals(){
  const byTg = new Map();
  const byId = new Map();
  getAnalyticsApprovedEntries().forEach((e)=>{
    const amt = Math.max(0, Number(e.amt || 0));
    const tg = String(e.tg || "");
    const id = String(e.operatorId || "");
    if(tg) byTg.set(tg, (byTg.get(tg) || 0) + amt);
    if(id) byId.set(id, (byId.get(id) || 0) + amt);
  });
  return { byTg, byId };
}
function analyticsOperatorPeriodTotal(op, maps){
  if(!op) return 0;
  const id = String(op._uuid || "");
  const tg = String(op.tg || "");
  let total = 0;
  if(id && maps.byId.has(id)) total = Math.max(total, maps.byId.get(id) || 0);
  if(tg && maps.byTg.has(tg)) total = Math.max(total, maps.byTg.get(tg) || 0);
  return total;
}
function analyticsOperatorPickerLabel(op, maps){
  const total = analyticsOperatorPeriodTotal(op, maps);
  return `${op.name} · ${fmtA(total)}`;
}
function analyticsOperatorPickerItems(operators, maps){
  return (operators || [])
    .slice()
    .sort((a, b)=> analyticsOperatorPeriodTotal(b, maps) - analyticsOperatorPeriodTotal(a, maps))
    .map((o)=>[String(o._uuid), analyticsOperatorPickerLabel(o, maps)]);
}
function showAnalyticsActiveOperatorPickerPop(anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const maps = buildAnalyticsOperatorPeriodTotals();
  const items = analyticsOperatorPickerItems(OPS, maps);
  const sel = getAnalyticsSelectedOperator();
  const selActive = sel && !isAnalyticsDeletedOperator(sel);
  J.showJournalSingleSelectPopover(anchorBtn, {
    title: "Работающие",
    items,
    selectedId: selActive ? String(sel._uuid || "") : "",
    onPick: (uuid)=>selectAnalyticsOperatorByUuid(uuid),
  });
}
function showAnalyticsDeletedOperatorPickerPop(anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const maps = buildAnalyticsOperatorPeriodTotals();
  const items = analyticsOperatorPickerItems(analyticsDeletedOperatorsList(), maps);
  const sel = getAnalyticsSelectedOperator();
  const selDeleted = sel && isAnalyticsDeletedOperator(sel);
  J.showJournalSingleSelectPopover(anchorBtn, {
    title: "Удалённые",
    items,
    selectedId: selDeleted ? String(sel._uuid || "") : "",
    onPick: (uuid)=>selectAnalyticsOperatorByUuid(uuid),
  });
}
function openAnalyticsActiveOperatorPicker(anchorBtn){
  showAnalyticsActiveOperatorPickerPop(anchorBtn);
}
async function openAnalyticsDeletedOperatorPicker(anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  if(typeof ensureDeletedOperatorsLoaded === "function"){
    await ensureDeletedOperatorsLoaded().catch(()=>null);
  }
  if(!analyticsDeletedOperatorsList().length && typeof loadDeletedOperators === "function"){
    await loadDeletedOperators().catch(()=>null);
  }
  if(S.page !== "analytics") return;
  showAnalyticsDeletedOperatorPickerPop(anchorBtn);
}
function selectAnalyticsOperatorByUuid(opUuid){
  const op = findOperatorByUuid(opUuid);
  if(!op) return;
  S.analyticsSelectedOpUuid = String(op._uuid || "");
  S.analyticsOpId = op.tg || 0;
  S.analyticsOpsMode = "detail";
  renderAnalytics();
}
function selectAnalyticsOp(tg){
  const op = findOperatorByTg(tg);
  if(!op) return;
  S.analyticsSelectedOpUuid = String(op._uuid || "");
  S.analyticsOpId = op.tg || 0;
  S.analyticsOpsMode = "detail";
  renderAnalytics();
}
function setAnalyticsTab(t){
  const next = String(t || "finance");
  if(String(S.analyticsTab || "finance") === next) return;
  S.analyticsTab = next;
  if(next === "operators") S.analyticsOpsMode = "list";
  const el = document.getElementById("page-analytics");
  if(S.page === "analytics" && el && analyticsCanSoftPaint()){
    const token = ++__renderAnalyticsToken;
    clearTimeout(__renderAnalyticsTimer);
    if(analyticsNeedsIncomeEntries() && !analyticsHasOperatorsModelsEntries()){
      __analyticsTabDataLoading = true;
    }
    _paintAnalyticsPage(el);
    analyticsRefreshAfterAsync(token);
    return;
  }
  renderAnalytics();
}
window.setAnalyticsTab = setAnalyticsTab;

