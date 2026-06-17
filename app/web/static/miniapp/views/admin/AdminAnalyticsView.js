// ═══════════════════════════════════════════════════════════════
// ANALYTICS PAGE
// ═══════════════════════════════════════════════════════════════
let _aChartInst=null, _aOpChartInst=null, _aModChartInst=null;
let __renderAnalyticsTimer=null;
let __renderAnalyticsToken=0;
let __analyticsSoftRefreshPromise=null;

function getPeriodLabel(){
  const p=S.analyticsPeriod;
  if(p==="today") return "Сегодня";
  if(p==="yesterday") return "Вчера";
  if(p==="week") return "Эта неделя";
  if(p==="month") return NOW.toLocaleString("ru",{month:"long",year:"numeric"});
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
    return `${fmt(S.analyticsCustomFrom)} — ${S.analyticsCustomTo?fmt(S.analyticsCustomTo):"..."}`;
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

function renderAnalytics(){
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
    el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка аналитики...</div></div>`;
    const loadAnalytics = typeof reloadAnalyticsScreen === "function"
      ? ()=>reloadAnalyticsScreen(false)
      : null;
    if(loadAnalytics){
      loadAnalytics()
        .then(()=>renderAnalytics())
        .catch(()=>{ if(S.page==="analytics") setTimeout(()=>renderAnalytics(), 2000); });
    }
    return;
  }
  void Promise.all([
    ensureAnalyticsIncomeEntries(),
    ensureAnalyticsResolvedEntries(false),
  ]).then(()=>{
    if(token !== __renderAnalyticsToken || S.page !== "analytics") return;
    _paintAnalyticsPage(el);
  });
}

function _paintAnalyticsPage(el){
  const t=S.analyticsTab;
  const periodLabel=getPeriodLabel();

  const periods=[
    {id:"yesterday",label:"Вчера"},
    {id:"week",label:"Неделя"},
    {id:"month",label:"Месяц"},
    {id:"custom",label:"Период"},
  ];
  const filterBtn=`<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px">
    ${periods.map(p=>`<button onclick="${p.id==="custom"?"showAnalyticsFilterSheet()":"setAnalyticsPeriod('"+p.id+"')"}" class="tab ${S.analyticsPeriod===p.id?"active":""}" style="min-width:0;padding:10px 6px;font-size:12px">${p.label}</button>`).join("")}
  </div>
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
    <div style="font-size:12px;color:var(--hint);font-weight:800">${periodLabel}</div>
    ${t==="finance"?`<button onclick="S.analyticsDetailOpen=!S.analyticsDetailOpen; renderAnalytics();" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);color:var(--blue);font-size:11px;font-weight:800;padding:7px 10px;border-radius:10px;cursor:pointer">${S.analyticsDetailOpen?"Скрыть детализацию":"Быстрая детализация"}</button>`:""}
  </div>
  ${t==="finance" && S.analyticsDetailOpen ? `<div class="card"><div id="analytics-finance-detail-calendar">${renderAnalyticsFinanceCalendar()}</div></div>` : ""}`;

  const tabs=`<div class="tabs" style="margin-bottom:14px">
    <button class="tab ${t==="finance"?"active":""}" onclick="setAnalyticsTab('finance')">💰 Финансы</button>
    <button class="tab ${t==="operators"?"active":""}" onclick="setAnalyticsTab('operators')">👤 Операторы</button>
    <button class="tab ${t==="models"?"active":""}" onclick="setAnalyticsTab('models')">⭐ Модели</button>
  </div>`;

  let content2="";
  if(t==="finance") content2=renderAnalyticsFinance();
  else if(t==="operators") content2=renderAnalyticsOperators();
  else if(t==="models") content2=renderAnalyticsModels();

  el.innerHTML=filterBtn+tabs+content2;

  requestAnimationFrame(()=>{
    if(t==="finance") drawAnalyticsFinanceChart();
    else if(t==="operators") drawAnalyticsOpChart();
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
    cells+=`<button onclick="pickAnalyticsDay(${d})" style="aspect-ratio:1;border-radius:10px;border:1px solid ${isEdge?"rgba(245,158,11,.55)":inRange?"rgba(245,158,11,.24)":"rgba(255,255,255,.06)"};background:${isEdge?"rgba(245,158,11,.2)":inRange?"rgba(245,158,11,.1)":"rgba(255,255,255,.04)"};color:${isEdge?"var(--orange)":inRange?"#fbbf24":"var(--text)"};font-size:12px;font-weight:${isEdge||inRange?"800":"600"};cursor:pointer">${d}</button>`;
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
       <div style="font-size:12px;color:var(--hint);margin-top:3px">Период ${item.shiftPeriodStart || "—"} — ${item.shiftPeriodEnd || "—"}${(item.shiftDates||[]).length?` · ${item.shiftDates.length} дн.`:""}</div>`
    : `<div style="font-size:13px;font-weight:700">${item.operator} · ${item.model}</div>
       <div style="font-size:12px;color:var(--hint);margin-top:3px">${item.kind==="split"?`Разделение · ${fmtPay(item.amt)}${item.splitWithName?` · с ${item.splitWithName}`:""} · `:""}${item.type}${item.subtype?` · ${item.subtype}`:""}${item.amt && item.kind!=="split"?` · ${fmtPay(item.amt)}`:""}</div>
       ${renderIncomeNoteDetails(item.note || "", {margin:"8px 0 0", size:"10px"})}`;
  showSheet(`<h3>${titleText}</h3>
    ${isCancel?`<div style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.3);color:var(--red);border-radius:12px;padding:9px 11px;margin-bottom:10px;font-size:12px;font-weight:900;text-transform:uppercase">Отмена ранее внесенного платежа</div>`:""}
    <div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px 12px;margin-bottom:12px">
      ${summary}
    </div>
    <div style="font-size:12px;color:var(--hint);margin-bottom:10px">Вы уверены, что хотите ${actionLabel} эту заявку?</div>
    <button class="sheetbtn" onclick="${action==="approve"?"approveAdminPayment":"rejectAdminPayment"}(${idx})">${isCancel?(action==="approve"?"Подтвердить отмену":"Отклонить отмену"):(action==="approve"?"Подтвердить":(isShift?"Вернуть":"Отклонить"))}</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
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
      toast("Ошибка: "+(d.error||"не удалось подтвердить"));
      return;
    }
    closeSheet();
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

async function rejectAdminPayment(idx){
  const item=S.adminPaymentApprovals[idx];
  if(!item) return;
  try{
    const r = await NotificationApi.adminReject(item._uuid, {comment:"Отклонено администратором"});
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось отклонить")); return; }
    closeSheet();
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
      <input type="number" id="expense-amount" placeholder="0" step="0.01">
    </div>
    <div class="field">
      <label>Тип</label>
      <select id="expense-type">
        <option value="Реклама">Реклама</option>
        <option value="Прочее">Прочее</option>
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
  const amount=parseFloat(document.getElementById("expense-amount")?.value||"0")||0;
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
  return monthExpenses.map(e=>`<div style="padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06)">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px">
            <span style="font-size:12px;font-weight:700;color:${e.type==="Реклама"?"var(--red)":"var(--orange)"}">${e.type}</span>
            <span style="font-size:10px;color:var(--hint);background:rgba(255,255,255,.05);padding:2px 7px;border-radius:999px">${e.date}</span>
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
  const f = _financeForecast(monthTotal, NOW.getDate(), DAYS_IN_MONTH);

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
        ? {name:`Crypto · ${e.subtype||"Без подтипа"}`, color:"#f59e0b", icon:"💳"}
        : (INCOME_TYPE_META[e.typeId||"standard"] || {label:e.type||"Доход", color:"#60a5fa", icon:"•"});
      const prev=map.get(key)||{id:key,name:meta.name||meta.label,color:meta.color,icon:meta.icon,amount:0,count:0};
      prev.amount += Math.max(0, Number(e.amt||0));
      prev.count += 1;
      map.set(key,prev);
    });
    const total=Array.from(map.values()).reduce((s,x)=>s+x.amount,0) || revNoKpiTotal;
    return Array.from(map.values()).sort((a,b)=>b.amount-a.amount).map(x=>({...x,pct:total>0?Math.round(x.amount/total*100):0}));
  })();
  const modelTypeTotals = revNoKpiEntries.reduce((acc, e)=>{
    const name = (e.model || "—").trim() || "—";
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
    <button onclick="toggleAnalyticsModelIncomeSort()" title="${modelIncomeSort==="asc"?"От меньшего к большему":"От большего к меньшему"}" style="width:24px;height:24px;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:var(--text);font-size:12px;font-weight:900;line-height:1;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;flex-shrink:0">${modelIncomeSort==="asc"?"↑":"↓"}</button>
  </div><div style="display:grid;gap:6px">${modelStats.length?modelStats.map(m=>{
    const pct=Math.round((m.pct||0)*100);
    const amt=Math.round(m.amount||0);
    const onlyfans=Math.round(m.standardAmount||0);
    const crypto=Math.round(m.altAmount||0);
    return `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(124px,.9fr) 62px;gap:8px;align-items:center;padding:7px 8px;border:1px solid rgba(255,255,255,.06);border-radius:10px;background:rgba(255,255,255,.03)">
      <div style="min-width:0;display:flex;align-items:center;gap:7px"><span style="width:8px;height:8px;border-radius:50%;background:${m.color};flex-shrink:0"></span><span style="font-size:11px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${m.name}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;min-width:0">
        <div style="background:rgba(96,165,250,.10);border:1px solid rgba(96,165,250,.18);border-radius:8px;padding:4px 6px;min-width:0"><div style="font-size:8px;color:#93c5fd;font-weight:900;text-transform:uppercase;letter-spacing:.3px">OnlyFans</div><div style="font-size:10px;color:var(--green);font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${fmtA(onlyfans)}</div></div>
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
  return `
    <div style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);border-radius:16px;padding:16px;margin-bottom:10px">
      <div style="font-size:11px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Общая выручка · ${getPeriodLabel()}</div>
      <div style="font-size:36px;font-weight:800;color:var(--green);margin-bottom:4px">${fmtA(totalRev)}</div>
      <div style="font-size:12px;color:var(--hint);margin-bottom:0">Прогноз месяца: <b style="color:var(--red)">${fmtA(f.projected)}</b>${forecastText}</div>
    </div>

    <div class="card" style="margin-bottom:10px">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)"><div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">📊 СР. В ДЕНЬ</div><div style="font-size:22px;font-weight:700;color:var(--green)">${fmtA(avgDay)}</div></div></div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)"><div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">🔥 ЛУЧШИЙ ДЕНЬ</div><div style="font-size:22px;font-weight:700;color:var(--green)">${fmtA(bestDay?bestDay.value:0)}</div><div style="font-size:11px;color:var(--hint);margin-top:2px">${bestDay?bestDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"—"}</div></div>${bestDay?`<button onclick="showDayStatsSheet(${bestDay.date.getDate()}, ${bestDay.date.getFullYear()}, ${bestDay.date.getMonth()})" style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.25);color:var(--green);font-size:11px;font-weight:700;padding:7px 12px;border-radius:10px;cursor:pointer">Смотреть →</button>`:`<span style="font-size:11px;color:var(--hint)">—</span>`}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0 2px"><div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">📉 ХУДШИЙ ДЕНЬ</div><div style="font-size:22px;font-weight:700;color:var(--red)">${fmtA(worstDay?worstDay.value:0)}</div><div style="font-size:11px;color:var(--hint);margin-top:2px">${worstDay?worstDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"—"}</div></div>${worstDay?`<button onclick="showDayStatsSheet(${worstDay.date.getDate()}, ${worstDay.date.getFullYear()}, ${worstDay.date.getMonth()})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.25);color:var(--red);font-size:11px;font-weight:700;padding:7px 12px;border-radius:10px;cursor:pointer">Смотреть →</button>`:`<span style="font-size:11px;color:var(--hint)">—</span>`}</div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px">
      <div class="card" style="margin-bottom:0"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:5px">💰 ПРИБЫЛЬ</div><div style="font-size:16px;font-weight:700;color:var(--green)">${fmtA(netProfit)}</div><div style="font-size:9px;color:var(--hint);margin-top:2px">${margin}% маржа</div></div>
      <div class="card" style="margin-bottom:0"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:5px">💸 ФОТ</div><div style="font-size:16px;font-weight:700;color:var(--red)">${fmtA(totalSalaries)}</div><div style="font-size:9px;color:var(--hint);margin-top:2px">${totalRev>0?Math.round(totalSalaries/totalRev*100):0}% выручки</div></div>
      <div class="card" style="margin-bottom:0"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:5px">📤 РАСХОДЫ</div><div style="font-size:16px;font-weight:700;color:var(--red)">${fmtA(totalExpenses)}</div><div style="font-size:9px;color:var(--hint);margin-top:2px">${expRatio}% выручки</div></div>
    </div>

    <div class="card"><div class="ct">Выручка по дням</div><div style="position:relative;height:130px;width:100%;overflow:hidden"><canvas id="a-finance-chart"></canvas></div></div>

    ${modelIncomeCard}

    <div class="card">
      <div class="ct">Структура дохода</div>
      ${(incomeBreakdown.length?incomeBreakdown:[{icon:"—",name:"Нет данных",amount:0,pct:0,color:"var(--hint)"}]).map(it=>{
        const amt=Math.round(it.amount||0);
        return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.04)"><span style="font-size:15px;flex-shrink:0">${it.icon}</span><div style="flex:1"><div style="display:flex;justify-content:space-between;margin-bottom:3px"><span style="font-size:13px">${it.name}</span><span style="font-size:13px;font-weight:700">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${it.pct}%)</span></span></div><div style="height:4px;background:rgba(255,255,255,.07);border-radius:2px;overflow:hidden"><div style="height:100%;width:${Math.max(4,it.pct)}%;background:${it.color};border-radius:2px"></div></div></div></div>`;
      }).join("")}
    </div>

    <div class="card"><div class="ct">KPI по подтипам (кол-во)</div>${kpiRows.length ? kpiRows.map(([name,count])=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05)"><span style="font-size:13px">${name}</span><span style="font-size:13px;font-weight:700;color:var(--num-neutral)">${count}</span></div>`).join("") : `<div style="font-size:12px;color:var(--hint)">За выбранный период KPI не зафиксированы</div>`}</div>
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
    return `<div style="margin-top:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><button onclick="shiftAnalyticsDetailMonth(-1)" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#fff;border-radius:9px;padding:7px 11px;cursor:pointer">←</button><div style="flex:1;text-align:center;font-size:12px;font-weight:700;color:var(--blue);text-transform:capitalize">${monthDate.toLocaleString("ru-RU",{month:"long",year:"numeric"})}</div><button onclick="if((S.analyticsDetailMonthOffset||0)<0){shiftAnalyticsDetailMonth(1)}" ${(S.analyticsDetailMonthOffset||0)>=0?"disabled":""} style="background:${(S.analyticsDetailMonthOffset||0)>=0?"rgba(255,255,255,.04)":"rgba(255,255,255,.08)"};border:1px solid rgba(255,255,255,.14);color:${(S.analyticsDetailMonthOffset||0)>=0?"var(--hint)":"#fff"};border-radius:9px;padding:7px 11px;cursor:${(S.analyticsDetailMonthOffset||0)>=0?"default":"pointer"}">→</button></div><div style="padding:18px 0;text-align:center;color:var(--hint);font-size:12px"><div class="spin" style="width:18px;height:18px;border-width:2px;margin:0 auto 8px"></div>Загрузка детализации месяца...</div></div>`;
  }
  const dailyTotals = _buildDailyTotalsForMonth(entries, monthDate);
  const maxVal=Math.max(...dailyTotals,1);
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1;border-radius:8px;background:rgba(255,255,255,.02)"></div>`;
  for(let d=1; d<=daysInMon; d++){
    const val = dailyTotals[d-1] || 0;
    const isFuture = offset===0 && d>NOW.getDate();
    const intensity=val>0?Math.min(val/maxVal,1):0;
    const bg=isFuture?"rgba(255,255,255,.03)":val>0?`rgba(37,99,235,${0.1+intensity*0.45})`:"rgba(255,255,255,.04)";
    const click = (!isFuture && val>0) ? `showDayStatsSheet(${d}, ${y}, ${m})` : "void 0";
    cells += `<div onclick="${click}" style="aspect-ratio:1;border-radius:8px;background:${bg};border:1px solid rgba(255,255,255,.06);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:${(!isFuture && val>0)?"pointer":"default"}"><span style="font-size:9px;color:${isFuture?"rgba(255,255,255,.2)":"rgba(255,255,255,.65)"}">${d}</span>${val>0?`<span style="font-size:8px;font-weight:700;color:#fff">$${val>=1000?(val/1000).toFixed(1)+"k":Math.round(val)}</span>`:""}</div>`;
  }
  return `<div style="margin-top:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><button onclick="shiftAnalyticsDetailMonth(-1)" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#fff;border-radius:9px;padding:7px 11px;cursor:pointer">←</button><div style="flex:1;text-align:center;font-size:12px;font-weight:700;color:var(--blue);text-transform:capitalize">${monthDate.toLocaleString("ru-RU",{month:"long",year:"numeric"})}</div><button onclick="if((S.analyticsDetailMonthOffset||0)<0){shiftAnalyticsDetailMonth(1)}" ${(S.analyticsDetailMonthOffset||0)>=0?"disabled":""} style="background:${(S.analyticsDetailMonthOffset||0)>=0?"rgba(255,255,255,.04)":"rgba(255,255,255,.08)"};border:1px solid rgba(255,255,255,.14);color:${(S.analyticsDetailMonthOffset||0)>=0?"var(--hint)":"#fff"};border-radius:9px;padding:7px 11px;cursor:${(S.analyticsDetailMonthOffset||0)>=0?"default":"pointer"}">→</button></div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:4px">${wk.map(w=>`<div style="text-align:center;font-size:9px;color:var(--hint);font-weight:600;padding:4px 0">${w}</div>`).join("")}</div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${cells}</div></div>`;
}
function buildCalendar(dailyTotals, days, bestIdx, worstIdx){
  const year=NOW.getFullYear(), month=NOW.getMonth();
  const firstDow=(new Date(year,month,1).getDay()+6)%7;
  const daysInMon=new Date(year,month+1,0).getDate();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const maxVal=Math.max(...dailyTotals,1);
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1;border-radius:8px;background:rgba(255,255,255,.02)"></div>`;
  for(let d=1;d<=daysInMon;d++){
    const val=dailyTotals[d-1]||0;
    const isToday=d===DAY_OF_MONTH;
    const isSelected=d===S.analyticsSelectedDay;
    const isBest=val>0&&val===dailyTotals[bestIdx];
    const isWorst=val>0&&val===dailyTotals[worstIdx];
    const hasFuture=d>DAY_OF_MONTH;
    const intensity=val>0?Math.min(val/maxVal,1):0;
    const bg=hasFuture?"rgba(255,255,255,.03)":val>0?`rgba(37,99,235,${0.1+intensity*0.45})`:"rgba(255,255,255,.04)";
    const border=isSelected?"2px solid var(--orange)":isToday?"2px solid var(--btn)":isBest?"2px solid rgba(74,222,128,.5)":isWorst?"2px solid rgba(248,113,113,.35)":"2px solid transparent";
    cells+=`<div onclick="${!hasFuture&&val>0?`selectAnalyticsDay(${d})`:"void 0"}" style="aspect-ratio:1;border-radius:8px;background:${bg};border:${border};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:${!hasFuture&&val>0?"pointer":"default"};position:relative">
      <span style="font-size:9px;color:${isToday?"var(--blue)":hasFuture?"rgba(255,255,255,.15)":"rgba(255,255,255,.5)"};font-weight:${isToday?"700":"400"}">${d}</span>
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

function renderAnalyticsOperators(){
  const op=OPS.find(o=>o.tg===S.analyticsOpId)||OPS[0];
  if(!op) return '<div class="empty"><div class="empty-icon">👤</div><div>Нет операторов</div></div>';
  const {from:periodFrom, to:periodTo} = getAnalyticsRange();
  const targetInfo=getTeamOperatorTarget(op);
  const currentGoal=Number(targetInfo.targetAmount||op.goal||0);
  const opEntries=getAnalyticsApprovedEntries({ opTg: op.tg });
  const opTotal=sumEntriesAmount(opEntries);
  const dayRows=buildDailyRowsFromEntries(opEntries, periodFrom, periodTo);
  const opAvgDay=dayRows.length?Math.round(opTotal/dayRows.length):0;
  const positiveRows=dayRows.filter(r=>r.value>0);
  const bestRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value>a.value?b:a,positiveRows[0]):null;
  const worstRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value<a.value?b:a,positiveRows[0]):null;
  const twRows=dayRows.slice(-7), twTotal=twRows.reduce((s,r)=>s+(r.value||0),0);
  const pwRows=dayRows.slice(-14,-7), pwTotal=pwRows.length?pwRows.reduce((s,r)=>s+(r.value||0),0):0;
  const wkChg=changePct(twTotal, pwTotal);
  const periodDays=Math.max(1, dayRows.length || 1);
  const periodGoal=S.analyticsPeriod==="month" || S.analyticsPeriod==="custom"
    ? currentGoal
    : currentGoal*(periodDays/Math.max(getTeamGoalPeriodInfo().daysTotal,1));
  const pct=periodGoal>0?Math.min(Math.round(opTotal/periodGoal*100),100):0;
  const expNow=periodGoal;
  const opTempo=expNow>0?Math.round((opTotal/expNow-1)*100):0;
  const tClass=opTempo>=10?"ahead":opTempo<=-10?"behind":"ontrack";
  const prevRange=getPreviousRange(periodFrom, periodTo);
  const prevPeriodTotal=sumEntriesAmount(getApprovedEntriesByExplicitRange(prevRange.from, prevRange.to, {opTg: op.tg}));
  const opChgPct=changePct(opTotal, prevPeriodTotal);

  const incomeByType = buildTypeBreakdown(opEntries, opTotal);
  const modelStats = buildModelBreakdown(opEntries, opTotal);
  const allPeriodTotals = new Map();
  getAnalyticsApprovedEntries().forEach(e=>{
    const key=String(e.tg||"");
    allPeriodTotals.set(key, (allPeriodTotals.get(key)||0)+Math.max(0,Number(e.amt||0)));
  });

  const selOp=op;
  const opDropdownBtn=`<div style="position:relative;margin-bottom:14px" id="op-dd-wrap">
    <button onclick="toggleOpDropdown()" style="width:100%;display:flex;align-items:center;gap:10px;background:var(--sec);border:1.5px solid rgba(37,99,235,.4);border-radius:12px;padding:10px 14px;cursor:pointer;color:var(--text)">
      ${personAva(selOp, 28)}
      <div style="flex:1;text-align:left">
        <div style="font-size:14px;font-weight:700">${selOp.name}</div>
        <div style="font-size:11px;color:var(--hint);margin-top:1px">цель ${fmtA(periodGoal)} · ${pct}%</div>
      </div>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--hint)" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
    </button>
    <div id="op-dropdown" style="display:none;position:absolute;top:calc(100% + 4px);left:0;right:0;background:#2a2a2e;border:1px solid rgba(255,255,255,.12);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.5);z-index:300;overflow:hidden">
      ${OPS.map(o=>{
        const oTotal=allPeriodTotals.get(String(o.tg||""))||0;
        const oTarget=getTeamOperatorTarget(o);
        const oGoal=(Number(oTarget.targetAmount||o.goal||0))*(S.analyticsPeriod==="week"||S.analyticsPeriod==="yesterday"?periodDays/Math.max(getTeamGoalPeriodInfo().daysTotal,1):1);
        const opPct=oGoal>0?Math.round(oTotal/oGoal*100):0;
        return `<div onclick="selectAnalyticsOp(${o.tg})" style="display:flex;align-items:center;gap:10px;padding:10px 14px;cursor:pointer;background:${o.tg===S.analyticsOpId?"rgba(37,99,235,.15)":"transparent"};border-bottom:1px solid rgba(255,255,255,.04)" ontouchstart="this.style.background='rgba(255,255,255,.07)'" ontouchend="this.style.background='${o.tg===S.analyticsOpId?"rgba(37,99,235,.15)":"transparent"}'">
          ${personAva(o, 24)}
          <div style="flex:1">
            <div style="font-size:13px;font-weight:600">${o.name}</div>
            <div style="font-size:10px;color:var(--hint);margin-top:1px">${fmtA(oTotal)} · ${opPct}%</div>
          </div>
          ${o.tg===S.analyticsOpId?`<span style="color:var(--blue);font-size:14px">✓</span>`:""}
          ${o.online?`<span class="online-dot"></span>`:""}
        </div>`;
      }).join("")}
    </div>
  </div>`;

  return `
    ${opDropdownBtn}

    <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
      ${opAva(op,44)}
      <div>
        <div style="font-size:18px;font-weight:700">${op.name}</div>
        <div style="font-size:12px;color:var(--hint);margin-top:3px;display:flex;align-items:center;gap:6px">${getPeriodLabel()}
          <span style="background:${opChgPct===null?"rgba(255,255,255,.06)":opChgPct>=0?"rgba(74,222,128,.15)":"rgba(248,113,113,.15)"};color:${changeBadgeColor(opChgPct)};font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px">${changeBadgeText(opChgPct)}</span>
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
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)">
        <div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">📊 СР. В ДЕНЬ</div>
        <div style="font-size:20px;font-weight:700;color:var(--green)">${fmtA(opAvgDay)}</div></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)">
        <div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">🔥 ЛУЧШИЙ ДЕНЬ</div>
        <div style="font-size:20px;font-weight:700;color:var(--green)">${fmtA(bestRow?bestRow.value:0)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:1px">${bestRow?bestRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"—"}</div></div>
        ${bestRow?`<button onclick="showDayStatsSheet(${bestRow.date.getDate()}, ${bestRow.date.getFullYear()}, ${bestRow.date.getMonth()})" style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.25);color:var(--green);font-size:11px;font-weight:700;padding:7px 12px;border-radius:10px;cursor:pointer">→</button>`:`<span style="font-size:11px;color:var(--hint)">—</span>`}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0 2px">
        <div><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px">📉 ХУДШИЙ ДЕНЬ</div>
        <div style="font-size:20px;font-weight:700;color:var(--red)">${fmtA(worstRow?worstRow.value:0)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:1px">${worstRow?worstRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"—"}</div></div>
        ${worstRow?`<button onclick="showDayStatsSheet(${worstRow.date.getDate()}, ${worstRow.date.getFullYear()}, ${worstRow.date.getMonth()})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.25);color:var(--red);font-size:11px;font-weight:700;padding:7px 12px;border-radius:10px;cursor:pointer">→</button>`:`<span style="font-size:11px;color:var(--hint)">—</span>`}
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
        return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.04)">
          <span style="font-size:14px;flex-shrink:0">${it.icon}</span>
          <div style="flex:1">
            <div style="display:flex;justify-content:space-between;margin-bottom:3px">
              <span style="font-size:12px">${it.name}</span>
              <span style="font-size:12px;font-weight:700;color:${it.color}">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${it.pct}%)</span></span>
            </div>
            <div style="height:3px;background:rgba(255,255,255,.07);border-radius:2px;overflow:hidden">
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
            <span style="font-size:10px;color:var(--hint);background:rgba(255,255,255,.05);padding:2px 7px;border-radius:5px">🧾 ${m.count} оп.</span>
            <span style="font-size:10px;color:var(--hint);background:rgba(255,255,255,.05);padding:2px 7px;border-radius:5px">📊 ${pctm}%</span>
          </div>
        </div>`;
      }).join("")}
    </div>
    `;
}

function renderAnalyticsModels(){
  const approvedEntries=getAnalyticsApprovedEntries();
  const totalRev=sumEntriesAmount(approvedEntries);
  const modelStats=buildModelBreakdown(approvedEntries, totalRev);
  const kpiByModel=new Map();
  approvedEntries.filter(e=>(e.typeId||"")==="kpi").forEach(e=>{
    const model=e.model||"—";
    const subtype=(e.subtype||"Без подтипа").trim();
    if(!kpiByModel.has(model)) kpiByModel.set(model,new Map());
    const m=kpiByModel.get(model);
    m.set(subtype,(m.get(subtype)||0)+1);
  });

  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px">📋 МОДЕЛЕЙ</div>
        <div style="font-size:22px;font-weight:700;color:var(--num-neutral)">${MODELS.length}</div>
      </div>
      <div class="card" style="margin-bottom:0">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px">💰 ВЫРУЧКА</div>
        <div style="font-size:22px;font-weight:700;color:var(--green)">${fmtA(totalRev)}</div>
      </div>
    </div>

    <div class="card"><div class="ct">Доли моделей</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center"><div style="position:relative;height:150px;width:100%;overflow:hidden"><canvas id="a-mod-chart"></canvas></div><div id="a-mod-legend" style="max-height:150px;overflow:auto;padding-right:4px"></div></div></div>

    ${modelStats.map(m=>{
      const amt=Math.round(m.amount||0);
      const pct=Math.round((m.pct||0)*100);
      const kpis=Array.from((kpiByModel.get(m.name)||new Map()).entries()).sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]));
      return `<div class="card" style="margin-bottom:10px">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
          <div style="width:12px;height:12px;border-radius:50%;background:${m.color};flex-shrink:0"></div>
          <div style="flex:1">
            <div style="font-size:15px;font-weight:700">${m.name}</div>
            <div style="font-size:11px;color:var(--hint)">${pct}% выручки агентства</div>
          </div>
          <div style="font-size:17px;font-weight:800;color:var(--green)">${fmtA(amt)}</div>
        </div>
        <div style="height:4px;background:rgba(255,255,255,.07);border-radius:2px;overflow:hidden;margin-bottom:10px">
          <div style="height:100%;width:${Math.max(4,pct)}%;background:${m.color};border-radius:2px"></div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${(m.types||[]).map(t=>`<span style="font-size:10px;background:${m.color}14;color:${m.color};border:1px solid ${m.color}33;padding:4px 9px;border-radius:8px;font-weight:600">${t[0]} · ${t[1]}%</span>`).join("") || `<span style="font-size:10px;color:var(--hint)">Нет детализации по типам</span>`}
        </div>
        <div style="margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,.06)">
          <div style="font-size:10px;color:var(--hint);font-weight:800;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px">KPI по модели</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${kpis.length?kpis.map(([name,count])=>`<span style="font-size:10px;background:rgba(139,92,246,.12);color:#c4b5fd;border:1px solid rgba(139,92,246,.28);padding:4px 8px;border-radius:8px;font-weight:800">${name}: ${count}</span>`).join(""):`<span style="font-size:10px;color:var(--hint)">KPI нет</span>`}
          </div>
        </div>
      </div>`;
    }).join("")}
    `;
}

function drawAnalyticsFinanceChart(){
  if(_aChartInst){ _aChartInst.destroy(); _aChartInst=null; }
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
  const drawFinanceChart = () => {
  _aChartInst=new Chart(ctx,{type:"bar",
    data:{labels,datasets:[{data:dt,backgroundColor:"rgba(96,165,250,.5)",borderColor:"#60a5fa",borderWidth:1,borderRadius:3}]},
    options:{responsive:true,maintainAspectRatio:false,animation:{duration:300},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>fmtA(c.raw)},backgroundColor:"rgba(0,0,0,.85)",titleColor:"#fff",bodyColor:"#94a3b8"}},
      scales:{x:{grid:{display:false},ticks:{color:"rgba(255,255,255,.3)",font:{size:9},maxTicksLimit:10}},y:{grid:{color:"rgba(255,255,255,.04)"},ticks:{color:"rgba(255,255,255,.3)",font:{size:9},callback:v=>"$"+v}}}}});
  };
  if(window.MiniAppChartLoader){
    MiniAppChartLoader.ensureChartJs().then(drawFinanceChart).catch(()=>{});
  } else {
    drawFinanceChart();
  }
}

function drawAnalyticsOpChart(){
  if(_aOpChartInst){ _aOpChartInst.destroy(); _aOpChartInst=null; }
  const op=OPS.find(o=>o.tg===S.analyticsOpId)||OPS[0]; if(!op) return;
  const {from:periodFrom, to:periodTo}=getAnalyticsRange();
  const rows=buildDailyRowsFromEntries(getAnalyticsApprovedEntries({opTg:op.tg}), periodFrom, periodTo);
  const data=rows.map(r=>Math.round(r.value||0));
  const targetInfo=getTeamOperatorTarget(op);
  const goalInfo=getTeamGoalPeriodInfo();
  const planLine=rows.map(()=>Math.round((Number(targetInfo.targetAmount||op.goal||0))/Math.max(goalInfo.daysTotal||DAYS_IN_MONTH,1)));
  const ctx=document.getElementById("a-op-chart"); if(!ctx) return;
  _aOpChartInst=new Chart(ctx,{type:"bar",
    data:{labels:rows.map(r=>r.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})),datasets:[
      {data,backgroundColor:"rgba(251,146,60,.55)",borderColor:"#fb923c",borderWidth:1,borderRadius:3},
      {data:planLine,type:"line",borderColor:"rgba(255,255,255,.3)",borderDash:[4,3],borderWidth:1.5,fill:false,pointRadius:0,label:"План"}]},
    options:{responsive:true,maintainAspectRatio:false,animation:{duration:300},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>`${c.dataset.label||"Факт"}: ${fmtA(c.raw)}`},backgroundColor:"rgba(0,0,0,.85)",titleColor:"#fff",bodyColor:"#94a3b8"}},
      scales:{x:{grid:{display:false},ticks:{color:"rgba(255,255,255,.3)",font:{size:9},maxTicksLimit:10}},y:{grid:{color:"rgba(255,255,255,.04)"},ticks:{color:"rgba(255,255,255,.3)",font:{size:9},callback:v=>"$"+v}}}}});
}

function drawAnalyticsModelsChart(){
  if(_aModChartInst){ _aModChartInst.destroy(); _aModChartInst=null; }
  const approvedEntries=getAnalyticsApprovedEntries();
  const totalRev=sumEntriesAmount(approvedEntries);
  const mData=buildModelBreakdown(approvedEntries, totalRev);
  const ctx=document.getElementById("a-mod-chart"); if(!ctx) return;
  if(!mData.length) return;
  _aModChartInst=new Chart(ctx,{type:"doughnut",
    data:{labels:mData.map(m=>m.name),datasets:[{data:mData.map(m=>Math.round(m.amount||0)),backgroundColor:mData.map(m=>m.color+"cc"),borderColor:mData.map(m=>m.color),borderWidth:2,borderRadius:4}]},
    options:{responsive:true,maintainAspectRatio:false,animation:{duration:400},cutout:"58%",
      plugins:{legend:{display:false},
        tooltip:{callbacks:{label:c=>`${c.label}: ${fmtA(c.raw)} (${totalRev>0?Math.round(c.raw/totalRev*100):0}%)`},backgroundColor:"rgba(0,0,0,.85)",titleColor:"#fff",bodyColor:"#94a3b8"}}}});
  const legendEl = document.getElementById("a-mod-legend");
  if(legendEl){
    legendEl.innerHTML = mData.map(m=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 0;font-size:10px;line-height:1.2">
      <span style="display:flex;align-items:center;gap:5px;min-width:0"><span style="width:8px;height:8px;border-radius:50%;background:${m.color};flex-shrink:0"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(m.name)}</span></span>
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
  const fmtPeriodDate=v=>{
    const d=_dateFromDM(v||"");
    return d?d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric"}):"—";
  };
  const periods=[
    {id:"alltime",label:"За все время"},
    {id:"today",label:"Сегодня"},
    {id:"yesterday",label:"Вчера"},
    {id:"week",label:"7 дней"},
    {id:"month",label:"Этот месяц"},
    {id:"prevmonth",label:"Прошлый месяц"}
  ];
  showSheet(`<h3>Период аналитики</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      ${periods.map(p=>`<button onclick="setAnalyticsPeriod('${p.id}')" style="padding:8px 12px;border-radius:999px;border:1px solid ${S.analyticsPeriod===p.id?"rgba(96,165,250,.45)":"rgba(255,255,255,.08)"};background:${S.analyticsPeriod===p.id?"rgba(37,99,235,.18)":"rgba(255,255,255,.04)"};color:${S.analyticsPeriod===p.id?"var(--blue)":"var(--text)"};font-size:12px;font-weight:700;cursor:pointer">${p.label}</button>`).join("")}
    </div>
    <div style="font-size:11px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">Календарь периода</div>
    ${renderAnalyticsCalendarPicker()}
    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:12px;font-size:12px;color:var(--hint)">
      <span>С: <b style="color:var(--text)">${fmtPeriodDate(S.analyticsCustomFrom)}</b></span>
      <span>По: <b style="color:var(--text)">${fmtPeriodDate(S.analyticsCustomTo)}</b></span>
    </div>
    <button class="sheetbtn" onclick="applyCustomPeriod()">Применить период</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

function setAnalyticsPeriod(p){
  S.analyticsPeriod=p;
  if(p!=="custom"){ S.analyticsCustomFrom=""; S.analyticsCustomTo=""; }
  closeSheet();
  window.MiniAppStore?.invalidateScreens?.(["analytics"]);
  reloadAnalyticsScreen(true).then(()=>renderAnalytics()).catch(()=>renderAnalytics());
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
  closeSheet();
  window.MiniAppStore?.invalidateScreens?.(["analytics"]);
  reloadAnalyticsScreen(true).then(()=>renderAnalytics()).catch(()=>renderAnalytics());
}
function toggleOpDropdown(){
  const dd=document.getElementById("op-dropdown");
  if(!dd) return;
  dd.style.display=dd.style.display==="none"?"block":"none";
  // Close on outside click
  if(dd.style.display==="block"){
    setTimeout(()=>{
      document.addEventListener("click",function h(e){
        const wrap=document.getElementById("op-dd-wrap");
        if(wrap&&!wrap.contains(e.target)){ dd.style.display="none"; document.removeEventListener("click",h); }
      });
    },10);
  }
}
function selectAnalyticsOp(tg){
  S.analyticsOpId=tg;
  const dd=document.getElementById("op-dropdown");
  if(dd) dd.style.display="none";
  renderAnalytics();
}
function setAnalyticsTab(t){ S.analyticsTab=t; renderAnalytics(); }

