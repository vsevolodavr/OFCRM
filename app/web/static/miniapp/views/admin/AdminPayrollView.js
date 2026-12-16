// ═══════════════════════════════════════════════════════════════
// SALARY PAGE
// ═══════════════════════════════════════════════════════════════
function getPayrollArrays(){
  const vm = getSalaryScreenVm();
  return {
    ops: Array.isArray(vm?.operators) ? vm.operators : [],
    mods: Array.isArray(vm?.models) ? vm.models : [],
  };
}

function findOperatorPayroll(op){
  const { ops } = getPayrollArrays();
  return ops.find((p) => String(p.operator_id) === String(op?._uuid)) || {};
}

function findModelPayroll(modelId){
  const { mods } = getPayrollArrays();
  return mods.find((p) => String(p.model_id) === String(modelId)) || {};
}

function renderExpensesMock(){
  return `<div class="expenses-mock">
    <div class="expenses-mock-hero">
      <div><div class="expenses-mock-kicker">Расходы агентства</div><div class="expenses-mock-total">-</div><div class="expenses-mock-caption">данные появятся после подключения учёта</div></div>
      <div class="expenses-mock-orbit">$</div>
    </div>
    <div class="expenses-mock-grid">
      <div><span>Реклама</span><b>-</b></div><div><span>Сервисы</span><b>-</b></div><div><span>Прочее</span><b>-</b></div>
    </div>
    <div class="expenses-mock-chart"><div class="expenses-mock-chart-title">Динамика расходов</div><div class="expenses-mock-bars">${[34,52,42,68,48,76,58].map((h,i)=>`<i style="height:${h}%;animation-delay:${i*45}ms"></i>`).join("")}</div><div class="expenses-mock-axis"><span>1 нед.</span><span>2 нед.</span><span>3 нед.</span><span>4 нед.</span></div></div>
  </div>`;
}

function renderSalary(){
  const el=document.getElementById("page-salary");
  if(!el) return;
  const vm = getSalaryScreenVm();
  const ready = vm && (typeof salaryScreenReady === "function" ? salaryScreenReady(vm) : !!vm.ok);
  if(!ready){
    const err = typeof screenLoadError === "function" ? screenLoadError("salary") : null;
    if(err && typeof screenErrorHtml === "function"){
      el.innerHTML = screenErrorHtml("salary", "Зарплаты", err);
      return;
    }
    el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка зарплат...</div></div>`;
    const loadSalary = typeof ensureScreenLoaded === "function"
      ? ()=>ensureScreenLoaded("salary", { tries: 1, delayMs: 800, force: false, keepStale: true })
      : (typeof loadScreenData === "function" ? ()=>loadScreenData("salary", { force: false, keepStale: true }) : null);
    if(loadSalary){
      loadSalary()
        .then(()=>renderSalary())
        .catch(()=>{ if(S.page === "salary") setTimeout(()=>renderSalary(), 2000); });
    }
    return;
  }
  const payrollOps = Array.isArray(vm.operators) ? vm.operators : [];
  const payrollMods = Array.isArray(vm.models) ? vm.models : [];
  const t=S.salaryTab||"ops";
  const currentOps=payrollOps.reduce((s,p)=>s+Number(p.base_amount ?? p.total_amount ?? 0),0);
  const currentMods=payrollMods.reduce((s,m)=>s+Number(m.total_amount||0),0);
  const currentOpsRevenue=payrollOps.reduce((s,p)=>s+Number(p.revenue_amount||0),0);
  const currentModsRevenue=payrollMods.reduce((s,m)=>s+Number(m.revenue_amount||0),0);
  const previousOpsRevenue=payrollOps.reduce((s,p)=>s+Number(p.previous_period_revenue||0),0);
  const previousModsRevenue=payrollMods.reduce((s,m)=>s+Number(m.previous_period_revenue||0),0);
  const previousOps=payrollOps.reduce((s,p)=>s+Number(p.previous_period_total||0),0);
  const previousMods=payrollMods.reduce((s,m)=>s+Number(m.previous_period_total||0),0);
  const previousPendingOps=payrollOps.reduce((s,p)=>s+Number(p.previous_period_pending_count||0),0);
  const previousPendingMods=payrollMods.reduce((s,m)=>s+Number(m.previous_period_pending_count||0),0);
  const currentPeriodTotal=t==="mods"?currentMods:currentOps;
  const currentPeriodRevenue=t==="mods"?currentModsRevenue:currentOpsRevenue;
  const previousPeriodRevenue=t==="mods"?previousModsRevenue:previousOpsRevenue;
  const previousPeriodTotal=t==="mods"?previousMods:previousOps;
  const hasPreviousPending=(t==="mods"?previousPendingMods:previousPendingOps)>0;
  const currentPeriodLabel=(t==="mods"?payrollMods:payrollOps).find(p=>p.period_label)?.period_label || "";
  const previousPeriodLabel=(t==="mods"?payrollMods:payrollOps).find(p=>p.previous_period_label)?.previous_period_label || "";
  const shortPayrollPeriodLabel = (label) => (String(label||"").match(/\b\d{1,2}-\d{1,2}\b/) || [""])[0];

  const outerTabs=`<div class="tabs salary-section-tabs">
      <button class="tab ${t!=="expenses"?"active":""}" onclick="S.salaryTab='ops';renderSalary();prefetchBulkPayrollData()">Зарплаты</button>
      <button class="tab ${t==="expenses"?"active":""}" onclick="S.salaryTab='expenses';renderSalary()">Расходы</button>
    </div>`;
  const salaryTabs=t!=="expenses"?`<div class="salary-tabs-row"><div class="tabs salary-tabs salary-tabs--with-sort">
      <button class="tab ${t==="ops"?"active":""}" onclick="S.salaryTab='ops';renderSalary();prefetchBulkPayrollData()">👤 Операторы</button>
      <button class="tab ${t==="mods"?"active":""}" onclick="S.salaryTab='mods';renderSalary();prefetchBulkPayrollData()">⭐ Модели</button>
      ${typeof rolesPayrollTabVisible === "function" && rolesPayrollTabVisible() ? `<button class="tab ${t==="roles"?"active":""}" onclick="S.salaryTab='roles';renderSalary()">🧩 Роли</button>` : ""}
    </div>${t==="roles" ? "" : amountSortToggleBtn(t==="mods" ? "salaryMods" : "salaryOps", "renderSalary")}</div>`:"";

  const financeSummary=vm.finance_summary||{};
  const monthlyPayroll=Number(financeSummary.payroll_total||0);
  const monthlyExpenses=Number(financeSummary.expense_total||0);
  const monthlyOutflow=monthlyPayroll+monthlyExpenses;
  const header=`<div class="salary-page-header salary-page-header--gear">
    ${t!=="expenses" ? `<button class="salary-settings-gear" onclick="showPayrollSettingsSheet()" title="Настройки выплат" aria-label="Настройки выплат">⚙️</button>` : ""}
    <div class="salary-page-title">${t==="expenses"?"📤 Расходы":"💵 Зарплаты"}</div>
    <div class="salary-header-metrics" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;align-items:stretch">
      <div class="salary-header-metric-pill finance-summary-expenses"><span>Расходы</span><b>${fmtA(monthlyExpenses)}</b></div>
      <div class="salary-header-metric-pill finance-summary-total"><span>Общая сумма расходов и выплат</span><b>${fmtA(monthlyOutflow)}</b></div>
      <div class="salary-header-metric-pill finance-summary-payroll"><span>Зарплаты</span><b>${fmtA(monthlyPayroll)}</b></div>
    </div>
    ${t!=="expenses" && Number(financeSummary.commission_total||0) > 0 ? `<div class="salary-header-extra">Комиссия с выплат за месяц: <b>${fmtPay(Number(financeSummary.commission_total||0))}</b></div>` : ""}
  </div>`;

  if(typeof ensureRolesPayrollLoaded === "function") ensureRolesPayrollLoaded();
  let salaryPeriodSummary=`<div class="salary-period-summary">
    <div class="salary-period-summary-card"><b>${escapeHtml(shortPayrollPeriodLabel(previousPeriodLabel)||"1–15")}</b><em>${fmtA(previousPeriodRevenue)}</em><strong>-${fmtA(previousPeriodTotal)}</strong></div>
    <div class="salary-period-summary-card"><b>${escapeHtml(shortPayrollPeriodLabel(currentPeriodLabel)||"16–31")}</b><em>${fmtA(currentPeriodRevenue)}</em><strong>-${fmtA(currentPeriodTotal)}</strong></div>
    <button class="salary-period-summary-payroll" onclick="showPayrollSummary()">ЗП${hasPreviousPending?`<i>!</i>`:""}</button>
  </div>`;

  if(t==="expenses"){
    const shell = el.querySelector(".salary-page[data-salary-shell]");
    if(!shell){
      el.innerHTML=`<div class="salary-page goal-cards-scope salary-page--expenses" data-salary-shell>${header}${outerTabs}<div id="salary-content-mount"></div></div>`;
    }else{
      const headerEl=el.querySelector(".salary-page-header");
      if(headerEl) headerEl.outerHTML=header;
      const tabsEl=el.querySelector(".salary-section-tabs");
      if(tabsEl) tabsEl.outerHTML=outerTabs;
    }
    renderExpensesPage();
    return;
  }

  let cards="";
  if(t==="ops"){
    const knownSalaryOps = [...(OPS || []), ...(typeof DELETED_OPS !== "undefined" ? DELETED_OPS : [])];
    const salaryOps = [...knownSalaryOps, ...payrollOps
      .filter(pay => !knownSalaryOps.some(op => String(op._uuid) === String(pay.operator_id)))
      .map(pay => ({
        _uuid: pay.operator_id,
        tg: Number(pay.telegram_id || 0),
        name: pay.operator_name || "Оператор",
        active: false,
        is_active: false,
      }))]
      .filter((op, index, rows) => rows.findIndex(x => String(x._uuid) === String(op._uuid)) === index)
      .filter(op => payrollOps.some(p => String(p.operator_id) === String(op._uuid)));
    const sortedOps = sortByAmountDir(salaryOps, (op) => {
      const pay = payrollOps.find(p => String(p.operator_id) === String(op._uuid)) || {};
      return Number(pay.revenue_amount ?? 0);
    }, "salaryOps");
    cards=sortedOps.map(op=>{
      const pay = findOperatorPayroll(op);
      const operatorDeleted = op.is_active === false || (typeof isDeletedOperatorUuid === "function" && isDeletedOperatorUuid(op._uuid));
      const currentRevenue=Number(pay.revenue_amount ?? 0);
      const currentBasePay=Number(pay.base_amount ?? pay.total_amount ?? 0);
      const baseTitle=currentRevenue>0 && currentBasePay<=0
        ? "Проверьте проценты по моделям: без % база не начисляется"
        : "Начислено по % моделей за текущий период";
      const rolePending=Number(pay.role_pending_total||0);
      const roleCurrent=Number(pay.role_current_amount||0);
      const pendingTotal=Number(pay.pending_payouts_total||0)+rolePending;
      const pendingCount=Number(pay.pending_payouts_count||0);
      const showPreviousPending = operatorDeleted && pendingCount > 0 && currentRevenue <= 0 && Number(pay.previous_period_revenue || 0) > 0;
      const revenue = showPreviousPending ? Number(pay.previous_period_revenue || 0) : currentRevenue;
      const basePay = (showPreviousPending ? Number(pay.previous_period_total || 0) : currentBasePay) + (showPreviousPending ? 0 : roleCurrent);
      const opPeriodShort=shortPayrollPeriodLabel(showPreviousPending ? (pay.previous_period_label || "") : (pay.period_label || ""));
      return `<div class="salary-row-card salary-row-card--operator" onclick="toggleSalaryCard(this)">
        <div class="salary-row-main">
          ${opAva(op,30)}
          <div class="salary-row-person"><b>${escapeHtml(operatorNameOnly(op))}</b><span>${escapeHtml(opPeriodShort || "Текущий период")}</span></div>
          <div class="salary-row-income"><small>${showPreviousPending ? "Внесено (пред.)" : "Внесено"}</small><strong>${fmtA(revenue)}</strong></div>
          <div class="salary-row-payout"><small>${showPreviousPending ? "К выплате (пред.)" : "К выплате"}</small><strong>${fmtA(basePay)}</strong></div>
          <span class="salary-row-chevron">⌄</span>
        </div>
        <div class="salary-row-drawer">
          <div class="salary-row-breakdown"><span><b>OnlyFans</b>${fmtA(pay.period_standard_earned??0)}</span><span><b>Crypto</b>${fmtA(pay.period_alt_earned??0)}</span><span><b>KPI</b>${pay.period_kpi_count??0}</span></div>
          ${pay.role_name ? `<div class="salary-row-role">ЗП чатера ${fmtA(currentBasePay)} + роль «${escapeHtml(pay.role_name)}» ${fmtA(roleCurrent)}</div>` : ""}
          <div class="salary-row-actions">
            ${operatorDeleted
              ? ""
              : `<button class="model-pct-square-btn" title="Проценты по моделям" onclick="event.stopPropagation();showOperatorModelPctSheet(${op.tg})">%</button>`}
            <button class="salary-action-btn model-payroll-payout-btn" onclick="event.stopPropagation();${operatorDeleted ? `showDeletedOperatorPayHistory('${String(op._uuid).replace(/'/g,"\\'")}')` : `openOperatorPayoutHistory(${op.tg})`}">К выплатам${pendingCount?` (${pendingCount})`:""}</button>
            <button class="salary-action-btn payroll-history-btn" style="flex:1;min-width:0;background:rgba(74,222,128,.10);border-color:rgba(74,222,128,.28);color:var(--green)" onclick="event.stopPropagation();showPayrollHistory('operator', '${String(op._uuid).replace(/'/g,"\\'")}')">История ЗП</button>
          </div>
          <span class="salary-status-badge ${pendingTotal>0?"pending":"paid"}">${pendingTotal>0?`Ожидает ${fmtA(pendingTotal)}`:"Нет ожидающих выплат"}</span>
        </div>
      </div>`;
    }).join("");
  } else {
    // Item 17: a model with several pages (group) is one card; pages are the detail inside it.
    const units = _payrollModelUnits(MODELS.filter(m => m.active));
    const sortedUnits = sortByAmountDir(units, (u) => u.revenue, "salaryMods");
    cards=sortedUnits.map(u=>u.type==="group" ? _payrollModelGroupCardHtml(u) : _payrollModelPageCardHtml(u.model)).join("");
    if(S.salaryOpenModelGroup && !S.__salaryScrolledGroup){
      const gid = String(S.salaryOpenModelGroup);
      S.__salaryScrolledGroup = true;
      setTimeout(()=>document.querySelector(`[data-model-group="${CSS.escape(gid)}"]`)?.scrollIntoView({ block: "center" }), 60);
    }
    if(typeof modelPagePercentsKnown === "function" && !modelPagePercentsKnown() && !S.__mgPctLoadingSalary && typeof loadModelGroupsFull === "function"){
      S.__mgPctLoadingSalary = true;
      loadModelGroupsFull().then(()=>{ S.__mgPctLoadingSalary = false; if(S.page === "salary" && S.salaryTab === "mods") renderSalary(); });
    }
  }

  if(t==="roles" && typeof rolesPayrollHtml === "function"){
    // Item 27: payroll of roles (only when switched on in «Список ролей»).
    salaryPeriodSummary = "";
    cards = rolesPayrollHtml();
  }
  const allHistoryBtn = `<button type="button" class="salary-all-history-btn" onclick="showAllPayrollHistory()">История ЗП: чатеры, модели, роли</button>`;
  const shell = el.querySelector(".salary-page[data-salary-shell]");
  if(!shell){
    el.innerHTML=`<div class="salary-page goal-cards-scope" data-salary-shell>${header}${outerTabs}<div id="salary-content-mount">${salaryPeriodSummary}${allHistoryBtn}${salaryTabs}<div class="salary-list">${cards}</div></div></div>`;
  }else{
    const headerEl=el.querySelector(".salary-page-header");
    if(headerEl) headerEl.outerHTML=header;
    const tabsEl=el.querySelector(".salary-section-tabs");
    if(tabsEl) tabsEl.outerHTML=outerTabs;
    const mount=el.querySelector("#salary-content-mount");
    if(mount) mount.innerHTML=`${salaryPeriodSummary}${allHistoryBtn}${salaryTabs}<div class="salary-list">${cards}</div>`;
  }
  schedulePersist();
  if(S.page==="salary" && typeof prefetchBulkPayrollData==="function") prefetchBulkPayrollData();
}

// ---- Item 17: payroll of a model (group) = its pages together. Pages stay the payroll units on the
// server (periods, payout rows, closed periods untouched); here they are summed and paid in one go. ----
function _shortPayrollPeriodLabel(label){
  return (String(label||"").match(/\b\d{1,2}-\d{1,2}\b/) || [""])[0];
}

function _payrollModelUnits(models){
  const groups = new Map((typeof modelGroupsList === "function" ? modelGroupsList() : []).map(g=>[String(g.id), g]));
  const byGroup = new Map();
  const units = [];
  (models || []).forEach(m=>{
    const pay = findModelPayroll(m._uuid);
    const gid = String(m.groupId || "");
    if(gid && groups.has(gid)){
      let u = byGroup.get(gid);
      if(!u){
        u = { type: "group", id: gid, name: groups.get(gid).name, pages: [], revenue: 0, owed: 0, pendingTotal: 0, pendingCount: 0,
              standard: 0, alt: 0, kpi: 0, periodLabel: "" };
        byGroup.set(gid, u);
        units.push(u);
      }
      u.pages.push({ model: m, pay });
      u.revenue += Number(pay.revenue_amount || 0);
      u.owed += Number(pay.total_amount || 0);
      u.pendingTotal += Number(pay.pending_payouts_total || 0);
      u.pendingCount += Number(pay.pending_payouts_count || 0);
      u.standard += Number(pay.period_standard_earned || 0);
      u.alt += Number(pay.period_alt_earned || 0);
      u.kpi += Number(pay.period_kpi_count || 0);
      if(!u.periodLabel) u.periodLabel = pay.period_label || "";
    } else {
      units.push({ type: "page", id: String(m._uuid), model: m, revenue: Number(pay.revenue_amount || 0) });
    }
  });
  return units;
}

function _payrollModelPageCardHtml(m){

  const pay = findModelPayroll(m._uuid);
  const revenue=Number(pay.revenue_amount||0);
  const pct=Number(pay.payout_percent||0);
  const owed=Number(pay.total_amount||0);
  const pendingTotal=Number(pay.pending_payouts_total||0);
  const pendingCount=Number(pay.pending_payouts_count||0);
  const modelColor=modelColorByName(m.name);
  const modelPeriodShort=_shortPayrollPeriodLabel(pay.period_label||"");
  const pctLabel=`${Math.round(pct*100)}%`;
  const safeModelId=String(m._uuid).replace(/'/g,"\\'");
  return `<div class="salary-row-card salary-row-card--model" style="--team-color:${modelColor}" onclick="toggleSalaryCard(this)">
    <div class="salary-row-main">
      <div class="avatar" style="width:30px;height:30px;font-size:13px;background:${modelColor}25;border:2px solid ${modelColor};box-shadow:none">⭐</div>
      <div class="salary-row-person"><b>${escapeHtml(m.name)}</b><span>${escapeHtml(modelPeriodShort || "Текущий период")}</span></div>
      <div class="salary-row-income"><small>Внесено</small><strong>${fmtA(revenue)}</strong></div>
      <div class="salary-row-payout"><small>К выплате</small><strong>${fmtA(owed)}</strong></div>
      <span class="salary-row-chevron">⌄</span>
    </div>
    <div class="salary-row-drawer">
      <div class="salary-row-breakdown"><span><b>OnlyFans</b>${fmtA(pay.period_standard_earned??0)}</span><span><b>Crypto</b>${fmtA(pay.period_alt_earned??0)}</span><span><b>KPI</b>${pay.period_kpi_count??0}</span></div>
      <div class="salary-row-actions">
        <button class="model-pct-square-btn" title="Заданный процент" onclick="event.stopPropagation();showModelPctSheet('${safeModelId}')">${escapeHtml(pctLabel)}</button>
        <button class="salary-action-btn model-payroll-payout-btn" onclick="event.stopPropagation();openModelPayoutHistory('${safeModelId}')">К выплатам${pendingCount?` (${pendingCount})`:""}</button>
        <button class="salary-action-btn payroll-history-btn" style="flex:1;min-width:0;background:rgba(74,222,128,.10);border-color:rgba(74,222,128,.28);color:var(--green)" onclick="event.stopPropagation();showPayrollHistory('model', '${safeModelId}')">История ЗП</button>
      </div>
      <span class="salary-status-badge ${pendingTotal>0?"pending":"paid"}">${pendingTotal>0?`Ожидает ${fmtA(pendingTotal)}`:"Нет ожидающих выплат"}</span>
    </div>
  </div>`;
}

function _payrollModelGroupCardHtml(u){
  const color = modelColorByName(u.name);
  const gid = escapeHtml(jsArg(u.id));
  const pct = typeof modelGroupPercent === "function" ? modelGroupPercent(u.id) : null;
  const pctLabel = pct == null ? "%" : `${Math.round(pct * 1000) / 10}%`;
  const open = String(S.salaryOpenModelGroup || "") === String(u.id);
  const periodShort = _shortPayrollPeriodLabel(u.periodLabel || "");
  const pagesHtml = u.pages
    .slice().sort((a,b)=>Number(b.pay.revenue_amount||0) - Number(a.pay.revenue_amount||0))
    .map(({model, pay})=>`<div class="salary-group-page"><span>${escapeHtml(model.name)}</span><small>внесено ${fmtA(pay.revenue_amount||0)}</small><b>${fmtA(pay.total_amount||0)}</b></div>`).join("");
  return `<div class="salary-row-card salary-row-card--model salary-row-card--group${open?" is-open":""}" data-model-group="${escapeHtml(u.id)}" style="--team-color:${color}" onclick="toggleSalaryCard(this)">
    <div class="salary-row-main">
      <div class="avatar" style="width:30px;height:30px;font-size:13px;background:${color}25;border:2px solid ${color};box-shadow:none">⭐</div>
      <div class="salary-row-person"><b>${escapeHtml(u.name)}</b><span>${u.pages.length} стр. · ${escapeHtml(periodShort || "Текущий период")}</span></div>
      <div class="salary-row-income"><small>Внесено</small><strong>${fmtA(u.revenue)}</strong></div>
      <div class="salary-row-payout"><small>К выплате</small><strong>${fmtA(u.owed)}</strong></div>
      <span class="salary-row-chevron">⌄</span>
    </div>
    <div class="salary-row-drawer">
      <div class="salary-row-breakdown"><span><b>OnlyFans</b>${fmtA(u.standard)}</span><span><b>Crypto</b>${fmtA(u.alt)}</span><span><b>KPI</b>${u.kpi}</span></div>
      <div class="salary-group-pages">${pagesHtml}</div>
      <div class="salary-row-actions">
        <button class="model-pct-square-btn" title="Процент модели (на все страницы)" onclick='event.stopPropagation();showPayrollModelGroupPct(${gid})'>${escapeHtml(pctLabel)}</button>
        <button class="salary-action-btn model-payroll-payout-btn" onclick='event.stopPropagation();showModelGroupPayHistory(${gid})'>К выплатам${u.pendingCount?` (${u.pendingCount})`:""}</button>
        <button class="salary-action-btn payroll-history-btn" style="flex:1;min-width:0;background:rgba(74,222,128,.10);border-color:rgba(74,222,128,.28);color:var(--green)" onclick='event.stopPropagation();showPayrollHistory("modelgroup", ${gid})'>История ЗП</button>
      </div>
      <span class="salary-status-badge ${u.pendingTotal>0?"pending":"paid"}">${u.pendingTotal>0?`Ожидает ${fmtA(u.pendingTotal)}`:"Нет ожидающих выплат"}</span>
    </div>
  </div>`;
}

async function showPayrollModelGroupPct(groupId){
  if(typeof loadModelGroupsFull === "function") await loadModelGroupsFull();
  if(typeof showModelGroupPctSheet === "function") showModelGroupPctSheet(groupId);
}

function _modelGroupName(groupId){
  const g = (typeof modelGroupsList === "function" ? modelGroupsList() : []).find(x=>String(x.id)===String(groupId));
  return g ? g.name : "Модель";
}

/** Payout rows of all pages of a model, merged per period. */
async function _loadModelGroupPayoutPeriods(groupId){
  const pages = typeof modelGroupPages === "function" ? modelGroupPages(groupId, true) : [];
  const lists = await Promise.all(pages.map(async (m)=>{
    try{
      const r = await PayrollApi.modelHistory(m._uuid);
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok) return { failed: true, rows: [] };
      return { rows: (d.payouts || []).map(p=>({ ...p, _page: m.name })) };
    }catch(_e){ return { failed: true, rows: [] }; }
  }));
  const failed = lists.some(x=>x.failed);
  const byKey = new Map();
  lists.forEach(x=>x.rows.forEach(p=>{
    const status = String(p.status || "pending");
    const key = `${String(p.period_from || "").slice(0,10)}|${String(p.period_to || "").slice(0,10)}|${status}`;
    let g = byKey.get(key);
    if(!g){
      g = { key, status, period_label: p.period_label || "", period_from: p.period_from, period_to: p.period_to, rows: [],
            total: 0, stored_total: 0, bonus: 0, commission: 0, deductions: 0, revenue: 0, paid_at: "", paid_by_name: "", ids: [] };
      byKey.set(key, g);
    }
    g.rows.push(p);
    g.total += Number(p.total_amount || 0);
    g.stored_total += Number(p.stored_total_amount ?? p.total_amount ?? p.display_amount ?? 0);
    g.bonus += Number(p.stored_bonus_amount ?? p.bonus_amount ?? 0);
    g.commission += Number(p.commission_amount || 0);
    g.deductions += Number(p.deductions_amount || 0);
    g.revenue += Number(p.revenue_amount || 0);
    if(p.id) g.ids.push(String(p.id));
    if(String(p.paid_at || "") > g.paid_at){ g.paid_at = String(p.paid_at || ""); g.paid_by_name = p.paid_by_name || g.paid_by_name; }
  }));
  const periods = [...byKey.values()].sort((a,b)=>String(b.period_to || "").localeCompare(String(a.period_to || "")));
  return { periods, failed };
}

async function showModelGroupPayHistory(groupId){
  const name = _modelGroupName(groupId);
  const key = `pay-history-modelgroup-${groupId}`;
  const filter = S.payoutFilter || "pending";
  const shell = (list, pendingTotal)=>`<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900;margin-bottom:8px">К выплатам: ${escapeHtml(name)}</div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        ${[["pending","Ожидает"],["paid","Выплачено"],["all","Все"]].map(([id,label])=>`<button onclick='S.payoutFilter="${id}";showModelGroupPayHistory(${escapeHtml(jsArg(groupId))})' style="flex:1;background:${filter===id?"rgba(37,99,235,.18)":"var(--wa-40)"};border:1px solid ${filter===id?"rgba(37,99,235,.38)":"var(--wa-100)"};color:${filter===id?"var(--blue)":"var(--hint)"};border-radius:9px;padding:7px 4px;font-size:11px;font-weight:800;cursor:pointer">${label}</button>`).join("")}
      </div>
      <div style="display:flex;justify-content:space-between"><span style="color:var(--hint);font-size:13px">Ожидает:</span><span style="font-weight:700;color:var(--red)">${pendingTotal == null ? "…" : fmtA(pendingTotal)}</span></div>
    </div>
    <div class="journal-list">${list}</div>
  </div>`;
  openJournalSubpage(key, ()=>shell(`<div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div>`, null));
  const { periods, failed } = await _loadModelGroupPayoutPeriods(groupId);
  S.__modelGroupPayPeriods = { groupId, periods };
  const pendingTotal = periods.filter(p=>p.status==="pending").reduce((s,p)=>s + p.total, 0);
  const visible = periods.filter(p=>filter==="all" || p.status===filter);
  const fmtDay = (v)=>{ const d = new Date(v || ""); return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("ru-RU"); };
  const list = failed && !periods.length
    ? `<div class="empty"><div class="empty-icon">⚠️</div><div>Не удалось загрузить выплаты</div></div>`
    : visible.length ? visible.map(p=>{
      const paid = p.status === "paid";
      const amount = paid ? p.stored_total : p.total;
      const period = p.period_label || `${fmtDay(p.period_from)} - ${fmtDay(p.period_to)}`;
      const pagesLine = p.rows.map(r=>`${escapeHtml(r._page)} ${fmtA(paid ? Number(r.stored_total_amount ?? r.total_amount ?? 0) : Number(r.total_amount || 0))}`).join(" · ");
      const pctSet = [...new Set(p.rows.map(r=>Math.round(Number(r.payout_percent||0)*1000)/10))];
      return `<div style="background:var(--wa-35);border:1px solid var(--wa-80);border-radius:12px;padding:10px 11px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div style="min-width:0">
            <div style="color:var(--text);font-size:13px;font-weight:900">${escapeHtml(period)}</div>
            <div style="color:var(--hint);font-size:10px;margin-top:3px">${pctSet.map(x=>x+"%").join(" / ")} от ${fmtA(p.revenue)}</div>
            <div style="color:var(--hint);font-size:10px;margin-top:2px">${pagesLine}</div>
          </div>
          <div style="font-weight:900;color:${paid?"var(--green)":"var(--red)"};white-space:nowrap">${fmtA(amount)}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
          <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"}">${paid ? `Выплачено${p.paid_at ? " " + fmtDay(p.paid_at) : ""}${p.paid_by_name ? " · " + escapeHtml(p.paid_by_name) : ""}` : "Ожидает"}</span>
          ${paid ? "" : `<button onclick='confirmModelGroupPay(${escapeHtml(jsArg(groupId))}, ${escapeHtml(jsArg(p.key))})' style="background:rgba(245,158,11,.18);border:1px solid rgba(245,158,11,.34);color:var(--orange);border-radius:9px;padding:6px 12px;font-size:11px;font-weight:900;cursor:pointer">Выплатить</button>`}
        </div>
      </div>`;
    }).join("") : `<div class="empty"><div class="empty-icon">📭</div><div>${periods.length ? "По фильтру записей нет" : "Выплат ещё не было"}</div></div>`;
  openJournalSubpage(key, ()=>shell(list, pendingTotal), { replace: true });
}

function confirmModelGroupPay(groupId, periodKey){
  const data = S.__modelGroupPayPeriods;
  const p = data && String(data.groupId) === String(groupId) ? data.periods.find(x=>x.key === periodKey) : null;
  if(!p || p.status !== "pending" || !p.ids.length){ toast("Нет ожидающих выплат"); return; }
  showSheet(`<h3>Выплата модели</h3>
    <div style="text-align:center;padding:16px 0">
      <div style="font-size:36px;margin-bottom:8px">💸</div>
      <div style="font-size:24px;font-weight:800;color:var(--green)">${fmtA(p.total)}</div>
      <div style="color:var(--hint);font-size:13px;margin-top:4px">${escapeHtml(_modelGroupName(groupId))} · ${escapeHtml(p.period_label || "")}</div>
      <div style="color:var(--hint);font-size:11px;margin-top:4px">${p.rows.map(r=>`${escapeHtml(r._page)} ${fmtA(r.total_amount||0)}`).join(" · ")}</div>
    </div>
    <button class="sheetbtn" onclick='executeModelGroupPay(${escapeHtml(jsArg(groupId))}, ${escapeHtml(jsArg(periodKey))})'>✓ Подтвердить выплату</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function executeModelGroupPay(groupId, periodKey){
  const data = S.__modelGroupPayPeriods;
  const p = data && String(data.groupId) === String(groupId) ? data.periods.find(x=>x.key === periodKey) : null;
  if(!p || !p.ids.length){ toast("Нет ожидающих выплат"); return; }
  try{
    const r = await PayrollApi.bulkPay("models", p.ids);
    const d = await r.json().catch(()=>({}));
    closeSheet();
    if(!r.ok || !d.ok){
      const err = (d.errors && d.errors[0]?.error) || d.error || "";
      toast(err === "already_paid" ? "Часть выплат уже оплачена" : `Выплата не выполнена${err ? `: ${err}` : ""}`);
    } else {
      pushNotif("Выплата модели подтверждена ✓", "success", "💸");
    }
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    if(S.bulkPayrollSheetOpen) await refreshBulkPayrollAfterChange();
    renderSalary();
    await showModelGroupPayHistory(groupId);
  }catch(_e){
    toast("Ошибка соединения при выплате");
  }
}
window.showModelGroupPayHistory = showModelGroupPayHistory;
window.confirmModelGroupPay = confirmModelGroupPay;
window.executeModelGroupPay = executeModelGroupPay;
window.showPayrollModelGroupPct = showPayrollModelGroupPct;

function toggleSalaryCard(card){
  if(!card) return;
  if(S.salaryOpenModelGroup){ S.salaryOpenModelGroup = ""; S.__salaryScrolledGroup = false; }
  const wasOpen=card.classList.contains("is-open");
  if(!wasOpen) card.classList.add("is-open");
  else card.classList.remove("is-open");
}

function openOperatorPayoutHistory(tg){
  S.__payoutHistoryEntity=`operator:${tg}`;
  S.payoutFilter="paid";
  showPayHistory(tg);
}

function openModelPayoutHistory(modelId){
  S.__payoutHistoryEntity=`model:${modelId}`;
  S.payoutFilter="paid";
  showModelPayHistory(modelId);
}

async function refreshSalaryExpensesTab(offset=null){
  if(document.getElementById("salary-content-mount") && S.salaryTab==="expenses" && typeof renderExpensesPage==="function"){
    await renderExpensesPage();
    return;
  }
  if(offset!==null && offset!==undefined) S.expensesMonthOffset = Math.min(0, offset);
  const mount = document.getElementById("salary-expenses-mount");
  if(!mount){
    if(S.page==="salary" && S.salaryTab==="expenses") renderSalary();
    return;
  }
  if(typeof buildExpensesPanelHtml !== "function"){
    mount.innerHTML = `<div class="small muted">Не удалось загрузить расходы</div>`;
    return;
  }
  mount.innerHTML = `<div class="small muted">Загрузка…</div>`;
  try{
    mount.innerHTML = await buildExpensesPanelHtml(S.expensesMonthOffset||0, "refreshSalaryExpensesTab", { salaryPage: true });
    schedulePersist();
  }catch(e){
    mount.innerHTML = `<div class="small muted">Не удалось загрузить расходы</div>`;
  }
}

function bulkPayrollKind(){
  return (S.salaryTab||"ops")==="mods"?"models":"operators";
}

function bulkPayrollTitle(){
  return bulkPayrollKind()==="operators"?"Операторы":"Модели";
}

function getBulkSelectedMap(){
  if(!S.bulkPayrollSelected || typeof S.bulkPayrollSelected!=="object") S.bulkPayrollSelected={};
  return S.bulkPayrollSelected;
}

function getBulkSelectedIds(){
  return Object.keys(getBulkSelectedMap());
}

function getBulkSelectedMeta(){
  const map=getBulkSelectedMap();
  let count=0, total=0;
  Object.values(map).forEach(x=>{
    if(!x||!x.payout_id) return;
    count+=1;
    total+=Number(x.total_amount||0);
  });
  return {count, total};
}

function getBulkEarlyPickMap(){
  if(!S.bulkEarlyPickSelected || typeof S.bulkEarlyPickSelected!=="object") S.bulkEarlyPickSelected={};
  return S.bulkEarlyPickSelected;
}

function getBulkEarlyPickMeta(){
  const d=S.bulkPayrollData||{};
  const early=d.early_candidates||[];
  const map=getBulkEarlyPickMap();
  let count=0, total=0;
  early.forEach(e=>{
    const id=String(e.entity_id||"");
    if(!id||!map[id]) return;
    count+=1;
    total+=Number(e.total_amount||0);
  });
  return {count, total, earlyTotal: early.reduce((s,e)=>s+Number(e.total_amount||0),0)};
}

function toggleBulkEarlyPick(entityId){
  const map=getBulkEarlyPickMap();
  const key=String(entityId||"");
  if(!key) return;
  if(map[key]) delete map[key];
  else map[key]=true;
  renderBulkPayrollSheet();
}

function toggleBulkEarlyPickMode(){
  S.bulkEarlyPickMode=!S.bulkEarlyPickMode;
  if(!S.bulkEarlyPickMode) S.bulkEarlyPickSelected={};
  renderBulkPayrollSheet();
}

function groupEarlyBatchMeta(group){
  const items=group?.items||[];
  if(!items.length) return null;
  if(group?.can_cancel_batch && group?.early_batch_id){
    return {batchId:String(group.early_batch_id)};
  }
  const batchIds=new Set(items.map(i=>String(i.early_batch_id||"")).filter(Boolean));
  if(batchIds.size!==1) return null;
  const batchId=[...batchIds][0];
  const batchItems=items.filter(i=>String(i.early_batch_id||"")===batchId);
  if(batchItems.length!==items.length) return null;
  if(!batchItems.every(i=>i.can_cancel_batch && i.is_early)) return null;
  return {batchId};
}

function bulkPeriodEarlyBatchMeta(group){
  return groupEarlyBatchMeta(group);
}

function renderBulkCancelBatchBtn(batchId, label="Расформировать"){
  if(!batchId) return "";
  return `<button type="button" class="payroll-bulk-cancel-batch-btn" title="Удалить досрочную группу и вернуть накопленные суммы" onclick="event.stopPropagation();cancelEarlyBatch('${String(batchId).replace(/'/g,"\\'")}')">${label}</button>`;
}

function findBulkPayoutItem(payoutId){
  const d=S.bulkPayrollData||{};
  for(const g of d.groups||[]){
    const it=(g.items||[]).find(i=>String(i.payout_id)===String(payoutId));
    if(it) return it;
  }
  return null;
}

function toggleBulkPayoutSelect(payoutId){
  const map=getBulkSelectedMap();
  if(map[payoutId]) delete map[payoutId];
  else{
    const item=findBulkPayoutItem(payoutId);
    if(item) map[payoutId]=item;
  }
  renderBulkPayrollSheet();
}

function selectAllBulkInPeriod(selectAll){
  const group=bulkPayrollActiveGroup();
  if(!group) return;
  const map=getBulkSelectedMap();
  (group.items||[]).forEach(item=>{
    const id=String(item.payout_id||"");
    if(!id) return;
    if(selectAll) map[id]=item;
    else delete map[id];
  });
  renderBulkPayrollSheet();
}

function bulkPayrollActiveGroup(){
  const d=S.bulkPayrollData||{};
  const key=S.bulkPayrollExpandedKey||"";
  return (d.groups||[]).find(g=>g.period_key===key)||null;
}

async function loadBulkPayrollData(lite=true, kindOverride=null){
  if(!window.PayrollApi?.bulkSummary){
    throw new Error("payroll_api_outdated");
  }
  const kind=kindOverride||bulkPayrollKind();
  const r=await PayrollApi.bulkSummary(kind,{lite: lite !== false});
  const d=await r.json().catch(()=>({}));
  if(r.status===404) throw new Error("bulk_endpoint_missing");
  if(r.status===403) throw new Error(d.error||"forbidden");
  if(!r.ok||!d.ok) throw new Error(d.error||"bulk_load_failed");
  if(!S.bulkPayrollByKind || typeof S.bulkPayrollByKind!=="object") S.bulkPayrollByKind={};
  S.bulkPayrollByKind[kind]=d;
  if(!kindOverride || kindOverride===bulkPayrollKind()) S.bulkPayrollData=d;
  return d;
}

function bulkPayrollErrorMessage(err){
  const code=String(err?.message||err||"");
  if(code==="payroll_api_outdated"||code==="bulk_endpoint_missing"){
    return "Обновите страницу (Ctrl+F5): нужна новая версия приложения";
  }
  if(code==="unauthorized") return "Сессия истекла: перезайдите в мини-приложение";
  if(code.includes("can_manage_payroll")||code==="forbidden"){
    return "Нет доступа к зарплатам";
  }
  if(code==="bulk_internal_error") return "Ошибка сервера при загрузке выплат";
  return "Не удалось загрузить выплаты";
}


function renderBulkIncomeMetricsLine(item){
  const deposited=Number(item?.revenue_amount||0);
  const onlyfans=Number(item?.period_standard_earned??0);
  const crypto=Number(item?.period_alt_earned??0);
  const bonus=Number(item?.bonus_amount||0);
  const bonusPart=bonus>0?` · бонус ${fmtA(bonus)}`:"";
  return `Внесено ${fmtA(deposited)} · OnlyFans ${fmtA(onlyfans)} · Crypto ${fmtA(crypto)}${bonusPart}`;
}

function renderBulkPayrollGroupsHtml(d){
  const groups=d.groups||[];
  const early=d.early_candidates||[];
  const total=Number(d.total_pending||0);
  const pickMode=!!S.bulkEarlyPickMode;
  const pickMap=getBulkEarlyPickMap();
  const expandedKey=String(S.bulkPayrollExpandedKey||"");
  const list=groups.length?groups.map(g=>{
    const periodKey=String(g.period_key||"");
    const isOpen=expandedKey===periodKey;
    const selCount=(g.items||[]).filter(i=>!!getBulkSelectedMap()[String(i.payout_id||"")]).length;
    const batchMeta=groupEarlyBatchMeta(g);
    const earlyTag=batchMeta?`<span class="payroll-bulk-period-tag">Досрочно</span>`:"";
    const chevron=isOpen?"▲":"▼";
    const expandHtml=isOpen?`<div class="payroll-bulk-period-expand">${renderBulkPayrollPeriodExpandHtml(g)}</div>`:"";
    const cancelInExpand=batchMeta&&isOpen?`<div class="payroll-bulk-period-expand-actions">${renderBulkCancelBatchBtn(batchMeta.batchId,"Расформировать группу")}</div>`:"";
    return `<div class="payroll-bulk-period-card ${isOpen?"open":""}">
      <button type="button" class="payroll-bulk-period" onclick="toggleBulkPayrollPeriod('${periodKey.replace(/'/g,"\\'")}')">
        <div class="payroll-bulk-period-label">${escapeHtml(g.period_label||"Период")}${earlyTag}</div>
        <div class="payroll-bulk-period-meta">${bulkPayrollKind()==="models" ? _bulkMergeModelItems(g.items, "payout_id").length : (g.pending_count||0)} получателей${selCount?` · выбрано ${selCount}`:""}</div>
        <div class="payroll-bulk-period-amt">${fmtA(g.pending_total||0)}</div>
        <div class="payroll-bulk-period-chevron" aria-hidden="true">${chevron}</div>
      </button>
      ${cancelInExpand}${expandHtml}
    </div>`;
  }).join(""):`<div class="payroll-bulk-empty">Нет ожидающих выплат по закрытым периодам</div>`;
  const earlyMeta=getBulkEarlyPickMeta();
  const earlyBlock=early.length?`<div class="payroll-bulk-early">
    <div class="payroll-bulk-early-header">
      <div>
        <div class="payroll-bulk-early-title">Текущий период</div>
        <div class="payroll-bulk-early-sub">накоплено ${fmtA(earlyMeta.earlyTotal||0)}</div>
      </div>
      <button type="button" class="payroll-bulk-early-mode-btn ${pickMode?"active":""}" onclick="toggleBulkEarlyPickMode()">Досрочно</button>
    </div>
    <div class="payroll-bulk-early-list">${(bulkPayrollKind()==="models" ? _bulkMergeModelItems(early, "entity_id") : early).map(e=>{
      const ids=(e._ids||[String(e.entity_id||"")]).filter(Boolean);
      const checked=ids.length && ids.every(id=>!!pickMap[id]);
      const checkCell=pickMode
        ? `<input type="checkbox" class="payroll-bulk-early-check" ${checked?"checked":""} onchange="toggleBulkEarlyPickMany('${ids.join(",").replace(/'/g,"\\'")}')">`
        : "";
      // Item 17 (Vlad's comment): a model row opens its pages with their own numbers.
      const open = !!(e._group && (S.bulkEarlyOpenGroups||{})[e._group]);
      const toggle = e._group ? ` onclick="toggleBulkEarlyGroup('${String(e._group).replace(/'/g,"\\'")}')" style="cursor:pointer"` : "";
      const pagesHtml = open ? `<div class="payroll-bulk-early-pages">${(e._items||[]).map(pg=>`<div class="payroll-bulk-early-page">
          <div style="min-width:0"><div class="payroll-bulk-early-page-name">${escapeHtml(pg.entity_name||"")}</div>
          <div class="payroll-bulk-early-metrics">${renderBulkIncomeMetricsLine(pg)}</div></div>
          <div class="payroll-bulk-early-page-amt">${fmtA(pg.total_amount||0)}</div>
        </div>`).join("")}</div>` : "";
      return `<div class="payroll-bulk-early-item"><div class="payroll-bulk-early-row ${pickMode?"with-check":""}">
        ${checkCell}
        <div class="payroll-bulk-early-main"${toggle}>
          <div class="payroll-bulk-early-name">${escapeHtml(bulkPayrollKind()==="operators"?operatorNameOnly(e.entity_name):(e.entity_name||""))}${e._group?` <span class="payroll-bulk-early-pages-count">${(e._items||[]).length} стр. ${open?"▴":"▾"}</span>`:""}</div>
          <div class="payroll-bulk-early-metrics">${renderBulkIncomeMetricsLine(e)}</div>
        </div>
        <div class="payroll-bulk-early-amt"${toggle}>${fmtA(e.total_amount||0)}</div>
      </div>${pagesHtml}</div>`;
    }).join("")}</div>
  </div>`:"";
  return `<div class="payroll-bulk-total">
    <span>Ожидает выплаты</span>
    <b>${fmtA(total)}</b>
  </div>${list}${earlyBlock}`;
}

// Item 17: in the models list of the bulk sheet, pages of one model (group) are one row; ticking it
// selects the payout rows of all its pages.
function _bulkModelGroupOf(entityId){
  const ref = typeof findModelRef === "function" ? findModelRef(entityId) : null;
  const gid = ref && ref.groupId ? String(ref.groupId) : "";
  if(!gid) return null;
  const g = (typeof modelGroupsList === "function" ? modelGroupsList() : []).find(x=>String(x.id)===gid);
  return g ? { id: gid, name: g.name } : null;
}
function _bulkMergeModelItems(items, idField){
  const out = [];
  const byGroup = new Map();
  (items || []).forEach(item=>{
    const grp = _bulkModelGroupOf(item.entity_id);
    if(!grp){ out.push({ ...item, _ids: [String(item[idField] || "")], _pages: [] }); return; }
    let m = byGroup.get(grp.id);
    if(!m){
      m = { ...item, entity_name: grp.name, total_amount: 0, revenue_amount: 0, period_standard_earned: 0, period_alt_earned: 0, bonus_amount: 0, _ids: [], _pages: [], _items: [], _group: grp.id };
      byGroup.set(grp.id, m);
      out.push(m);
    }
    m.total_amount += Number(item.total_amount || 0);
    m.revenue_amount += Number(item.revenue_amount || 0);
    m.period_standard_earned += Number(item.period_standard_earned || 0);
    m.period_alt_earned += Number(item.period_alt_earned || 0);
    m.bonus_amount += Number(item.bonus_amount || 0);
    m.is_early = m.is_early || item.is_early;
    m.is_adjustment = m.is_adjustment || item.is_adjustment;
    m._ids.push(String(item[idField] || ""));
    m._pages.push(`${escapeHtml(item.entity_name || "")} ${fmtA(item.total_amount || 0)}`);
    m._items.push(item);
  });
  return out;
}
function toggleBulkPayoutSelectMany(idsCsv){
  const ids = String(idsCsv || "").split(",").filter(Boolean);
  const map = getBulkSelectedMap();
  const allOn = ids.every(id=>!!map[id]);
  ids.forEach(id=>{
    if(allOn) delete map[id];
    else { const item = findBulkPayoutItem(id); if(item) map[id] = item; }
  });
  renderBulkPayrollSheet();
}
function toggleBulkEarlyPickMany(idsCsv){
  const ids = String(idsCsv || "").split(",").filter(Boolean);
  const map = getBulkEarlyPickMap();
  const allOn = ids.every(id=>!!map[id]);
  ids.forEach(id=>{ if(allOn) delete map[id]; else map[id] = true; });
  renderBulkPayrollSheet();
}
function toggleBulkEarlyGroup(groupId){
  S.bulkEarlyOpenGroups = S.bulkEarlyOpenGroups || {};
  S.bulkEarlyOpenGroups[groupId] = !S.bulkEarlyOpenGroups[groupId];
  renderBulkPayrollSheet();
}
window.toggleBulkEarlyGroup = toggleBulkEarlyGroup;
window.toggleBulkPayoutSelectMany = toggleBulkPayoutSelectMany;
window.toggleBulkEarlyPickMany = toggleBulkEarlyPickMany;

function renderBulkPayrollPeriodExpandHtml(group){
  const kind=bulkPayrollKind();
  if(kind==="models") return _renderBulkModelPeriodExpandHtml(group);
  const rows=(group.items||[]).map(item=>{
    const pid=String(item.payout_id||"");
    const checked=!!getBulkSelectedMap()[pid];
    const bonusBtn=kind==="operators"&&!item.is_adjustment
      ? `<button type="button" class="payroll-bulk-mini-btn blue" onclick="event.stopPropagation();showAssignBonusFromBulk('${String(item.entity_id||"").replace(/'/g,"\\'")}','${pid.replace(/'/g,"\\'")}',${Number(item.base_amount||0)},${Number(item.bonus_amount||0)},${Number(item.revenue_amount||0)})">Бонус</button>`
      : "";
    const tags=[];
    if(item.is_early) tags.push("Досрочно");
    if(item.is_adjustment) tags.push("Доначисление");
    return `<label class="payroll-bulk-row ${checked?"selected":""}">
      <input type="checkbox" ${checked?"checked":""} onchange="toggleBulkPayoutSelect('${pid.replace(/'/g,"\\'")}')">
      <div class="payroll-bulk-row-body">
        <div class="payroll-bulk-row-top">
          <div class="payroll-bulk-row-name">${escapeHtml(bulkPayrollKind()==="operators"?operatorNameOnly(item.entity_name):(item.entity_name||""))}</div>
          <div class="payroll-bulk-row-amt">${fmtA(item.total_amount||0)}</div>
        </div>
        <div class="payroll-bulk-row-sub">${renderBulkIncomeMetricsLine(item)}</div>
        ${tags.length?`<div class="payroll-bulk-row-tags">${tags.map(t=>`<span>${t}</span>`).join("")}</div>`:""}
      </div>
      ${bonusBtn}
    </label>`;
  }).join("");
  return `<div class="payroll-bulk-row-actions">
      <button type="button" class="payroll-bulk-link" onclick="selectAllBulkInPeriod(true)">Выбрать всех</button>
      <button type="button" class="payroll-bulk-link" onclick="selectAllBulkInPeriod(false)">Снять выбор</button>
    </div>
    <div class="payroll-bulk-rows">${rows||`<div class="payroll-bulk-empty">В этом периоде нет ожидающих выплат</div>`}</div>`;
}

function _renderBulkModelPeriodExpandHtml(group){
  const rows=_bulkMergeModelItems(group.items, "payout_id").map(item=>{
    const ids=item._ids.filter(Boolean);
    const checked=ids.length && ids.every(id=>!!getBulkSelectedMap()[id]);
    const tags=[];
    if(item.is_early) tags.push("Досрочно");
    if(item.is_adjustment) tags.push("Доначисление");
    return `<label class="payroll-bulk-row ${checked?"selected":""}">
      <input type="checkbox" ${checked?"checked":""} onchange="toggleBulkPayoutSelectMany('${ids.join(",").replace(/'/g,"\\'")}')">
      <div class="payroll-bulk-row-body">
        <div class="payroll-bulk-row-top">
          <div class="payroll-bulk-row-name">${escapeHtml(item.entity_name||"")}${item._group?` <span style="font-size:10px;color:var(--hint);font-weight:700">· ${ids.length} стр.</span>`:""}</div>
          <div class="payroll-bulk-row-amt">${fmtA(item.total_amount||0)}</div>
        </div>
        <div class="payroll-bulk-row-sub">${renderBulkIncomeMetricsLine(item)}</div>
        ${item._group?`<div class="payroll-bulk-row-sub">${item._pages.join(" · ")}</div>`:""}
        ${tags.length?`<div class="payroll-bulk-row-tags">${tags.map(t=>`<span>${t}</span>`).join("")}</div>`:""}
      </div>
    </label>`;
  }).join("");
  return `<div class="payroll-bulk-row-actions">
      <button type="button" class="payroll-bulk-link" onclick="selectAllBulkInPeriod(true)">Выбрать всех</button>
      <button type="button" class="payroll-bulk-link" onclick="selectAllBulkInPeriod(false)">Снять выбор</button>
    </div>
    <div class="payroll-bulk-rows">${rows||`<div class="payroll-bulk-empty">В этом периоде нет ожидающих выплат</div>`}</div>`;
}

function renderBulkPayrollSkeletonHtml(){
  return `<div class="payroll-bulk-skeleton">
    <div class="payroll-bulk-skeleton-line"></div>
    <div class="payroll-bulk-skeleton-line short"></div>
    <div class="payroll-bulk-skeleton-line"></div>
  </div>`;
}

function renderBulkPayrollFooter(){
  if(S.bulkEarlyPickMode){
    const meta=getBulkEarlyPickMeta();
    const disabled=meta.count<=0?"disabled":"";
    return `<div class="payroll-bulk-footer payroll-bulk-footer-sticky">
      <div class="payroll-bulk-footer-meta">
        <span>К фиксации: <b>${meta.count}</b></span>
        <span>Сумма: <b class="orange">${fmtA(meta.total)}</b></span>
      </div>
      <button type="button" class="sheetbtn" ${disabled} onclick="executeBulkMaterializeEarlyBatch()">Зафиксировать выбранных (${meta.count})</button>
    </div>`;
  }
  const meta=getBulkSelectedMeta();
  if(meta.count<=0) return "";
  const disabled=meta.count<=0?"disabled":"";
  return `<div class="payroll-bulk-footer payroll-bulk-footer-sticky">
    <div class="payroll-bulk-footer-meta">
      <span>Выбрано: <b>${meta.count}</b></span>
      <span>К выплате: <b class="orange">${fmtA(meta.total)}</b></span>
    </div>
    <button type="button" class="sheetbtn" ${disabled} onclick="confirmBulkPaySelected()">Выплатить выбранным</button>
  </div>`;
}

function bulkPayrollShellKey(){
  // One subpage for both kinds: the Operators | Models switch updates it in place.
  return "payroll-kassa";
}

// Spec item 13: switch Operators <-> Models inside the payroll sheet; keep the open period.
async function switchBulkPayrollKind(kind){
  const nextKind = kind === "models" ? "models" : "operators";
  if(bulkPayrollKind() === nextKind) return;
  const keepPeriod = String(S.bulkPayrollExpandedKey || "");
  const hasPeriod = (d) => !!keepPeriod && (d?.groups || []).some(g => String(g.period_key || "") === keepPeriod);
  S.salaryTab = nextKind === "models" ? "mods" : "ops";
  S.bulkPayrollSelected = {};
  S.bulkEarlyPickMode = false;
  S.bulkEarlyPickSelected = {};
  const cached = S.bulkPayrollByKind?.[nextKind];
  S.bulkPayrollData = cached?.ok ? cached : null;
  S.bulkPayrollExpandedKey = hasPeriod(S.bulkPayrollData) ? keepPeriod : "";
  S.bulkPayrollRefreshing = true;
  syncBulkPayrollView();
  try{
    await loadBulkPayrollData(true, nextKind);
  }catch(e){
    if(!S.bulkPayrollData?.ok) toast(bulkPayrollErrorMessage(e));
  }
  if(bulkPayrollKind() !== nextKind) return; // switched again while loading
  if(hasPeriod(S.bulkPayrollData)) S.bulkPayrollExpandedKey = keepPeriod;
  S.bulkPayrollRefreshing = false;
  syncBulkPayrollView();
  if(S.page === "salary" && typeof renderSalary === "function") renderSalary();
}

function bulkPayrollKindSwitchHtml(){
  const kind = bulkPayrollKind();
  return `<div class="tabs payroll-bulk-kind-tabs" style="margin-top:8px">
    <button type="button" class="tab ${kind==="operators"?"active":""}" onclick="switchBulkPayrollKind('operators')">Операторы</button>
    <button type="button" class="tab ${kind==="models"?"active":""}" onclick="switchBulkPayrollKind('models')">Модели</button>
  </div>`;
}

function buildBulkPayrollShellHtml(body, footer, refreshing){
  const loadingNote=refreshing?`<div style="font-size:10px;color:var(--hint);margin-top:4px">Обновление…</div>`:"";
  return `<div class="journal-shell payroll-bulk-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">ЗП</div>
      ${bulkPayrollKindSwitchHtml()}
      ${loadingNote}
    </div>
    <div class="journal-list payroll-bulk-body">${body}</div>
    ${footer||""}
  </div>`;
}

function resetBulkPayrollNavState(){
  S.bulkPayrollSheetOpen=false;
  S.bulkPayrollExpandedKey="";
  S.bulkPayrollRefreshing=false;
}

function syncBulkPayrollView(){
  if(!S.bulkPayrollSheetOpen) return;
  const d=S.bulkPayrollData;
  const body=(d&&d.ok)?renderBulkPayrollGroupsHtml(d):renderBulkPayrollSkeletonHtml();
  const html=buildBulkPayrollShellHtml(body, renderBulkPayrollFooter(), !!S.bulkPayrollRefreshing);
  const key=bulkPayrollShellKey();
  const renderFn=()=>html;
  if(typeof updateActiveSubpageRender==="function" && updateActiveSubpageRender(key, renderFn)) return;
  openJournalSubpage(key, renderFn, {replace:true, onClose:resetBulkPayrollNavState});
}

function renderBulkPayrollSheet(){
  syncBulkPayrollView();
}

function closeBulkPayrollSheet(){
  resetBulkPayrollNavState();
  if(typeof popSubpage==="function" && typeof isSubpageStackActive==="function" && isSubpageStackActive()){
    popSubpage();
  }
}

// renderSalary() runs on every re-render: the heavy bulk summary is only re-fetched when it is older than
// a minute (actions that change payouts reload it themselves).
const BULK_PREFETCH_TTL_MS = 60000;
async function prefetchBulkPayrollData(){
  if(!S.isAdmin) return;
  S.__bulkPrefetchAt = S.__bulkPrefetchAt || {};
  const fresh = (k)=>Date.now() - Number(S.__bulkPrefetchAt[k] || 0) < BULK_PREFETCH_TTL_MS;
  const kind=bulkPayrollKind();
  const other=kind==="operators"?"models":"operators";
  if(!fresh(kind)){
    S.__bulkPrefetchAt[kind] = Date.now();
    try{
      await loadBulkPayrollData(true, kind);
    }catch(_e){ S.__bulkPrefetchAt[kind] = 0; }
  }
  if(!fresh(other)){
    S.__bulkPrefetchAt[other] = Date.now();
    loadBulkPayrollData(true, other).catch(()=>{ S.__bulkPrefetchAt[other] = 0; });
  }
}

async function refreshBulkPayrollAfterChange(){
  if(!S.bulkPayrollSheetOpen) return;
  try{
    await loadBulkPayrollData(true);
    renderBulkPayrollSheet();
  }catch(_e){}
}

async function showPayrollSummary(){
  S.bulkPayrollExpandedKey="";
  S.bulkEarlyPickMode=false;
  S.bulkEarlyPickSelected={};
  if(!S.bulkPayrollSelected) S.bulkPayrollSelected={};
  S.bulkPayrollSheetOpen=true;
  const kind=bulkPayrollKind();
  const cached=S.bulkPayrollByKind?.[kind]||((S.bulkPayrollData?.kind===kind)?S.bulkPayrollData:null);
  if(cached?.ok){
    S.bulkPayrollData=cached;
    S.bulkPayrollRefreshing=false;
    syncBulkPayrollView();
    loadBulkPayrollData(true, kind).then((d)=>{
      S.bulkPayrollRefreshing=false;
      syncBulkPayrollView();
      return d;
    }).catch((e)=>{
      S.bulkPayrollRefreshing=false;
      syncBulkPayrollView();
    });
    return;
  }
  syncBulkPayrollView();
  try{
    S.bulkPayrollRefreshing=true;
    syncBulkPayrollView();
    await loadBulkPayrollData(true, kind);
    S.bulkPayrollRefreshing=false;
    syncBulkPayrollView();
  }catch(e){
    S.bulkPayrollRefreshing=false;
    if(!S.bulkPayrollData?.ok){
      toast(bulkPayrollErrorMessage(e));
      closeBulkPayrollSheet();
    }else{
      syncBulkPayrollView();
    }
  }
}

function toggleBulkPayrollPeriod(periodKey){
  const key=String(periodKey||"");
  if(S.bulkPayrollExpandedKey===key) S.bulkPayrollExpandedKey="";
  else S.bulkPayrollExpandedKey=key;
  renderBulkPayrollSheet();
}

async function executeBulkMaterializeEarlyBatch(){
  const meta=getBulkEarlyPickMeta();
  if(meta.count<=0){ toast("Выберите получателей"); return; }
  const entityIds=Object.keys(getBulkEarlyPickMap()).filter(id=>getBulkEarlyPickMap()[id]);
  const kind=bulkPayrollKind();
  try{
    const r=await PayrollApi.materializeEarlyBatch(kind, entityIds);
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.ok){
      const err=(d.errors&&d.errors[0]?.error)||d.error||"batch_failed";
      toast(err==="nothing_to_pay"?"Нечего фиксировать":err==="already_pending"?"Часть уже зафиксирована":"Не удалось зафиксировать");
      if(!(d.payouts||[]).length) return;
    }
    const map=getBulkSelectedMap();
    (d.payouts||[]).forEach(p=>{
      if(p.payout_id) map[String(p.payout_id)]=p;
    });
    S.bulkEarlyPickMode=false;
    S.bulkEarlyPickSelected={};
    toast(`Зафиксировано: ${(d.payouts||[]).length}`);
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    await loadBulkPayrollData();
    const periodKey=d.period_key||S.bulkPayrollData?.current_period?.period_key||"";
    if(periodKey){ S.bulkPayrollExpandedKey=periodKey; renderBulkPayrollSheet(); }
  }catch(_e){
    toast("Ошибка при фиксации выплат");
  }
}

async function cancelEarlyBatch(batchId){
  if(!batchId) return;
  const kind=bulkPayrollKind();
  try{
    const r=await PayrollApi.cancelEarlyBatch(kind, batchId);
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.ok){
      toast(d.error==="batch_has_paid_rows"?"Группа частично оплачена: отмена невозможна":"Не удалось отменить группу");
      return;
    }
    toast("Группа отменена");
    S.bulkPayrollSelected={};
    S.bulkPayrollExpandedKey="";
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    await loadBulkPayrollData();
    renderBulkPayrollSheet();
  }catch(_e){
    toast("Ошибка при отмене группы");
  }
}


function payoutSalaryBase(p){
  const base=Number(p?.base_amount||0);
  if(base>0) return base;
  const total=Number(p?.total_amount||0);
  const bonus=Number(p?.bonus_amount||0);
  if(total>0) return Math.max(0, total-bonus);
  return 0;
}

function showAssignBonusFromBulk(entityId, payoutId, salaryBaseAmount=0, currentBonus=0, revenueAmount=0){
  const op=OPS.find(o=>String(o._uuid)===String(entityId));
  if(!op?.tg){ toast("Оператор не найден"); return; }
  S.bulkPayrollBonusReturn=true;
  showAssignBonusSheet(op.tg, payoutId, salaryBaseAmount, currentBonus, revenueAmount);
}

function confirmBulkPaySelected(){
  const meta=getBulkSelectedMeta();
  if(meta.count<=0){ toast("Выберите выплаты"); return; }
  showSheet(`<h3>Подтвердить массовую выплату</h3>
    <div style="text-align:center;padding:14px 0">
      <div style="font-size:28px;font-weight:900;color:var(--green)">${fmtA(meta.total)}</div>
      <div style="color:var(--hint);font-size:12px;margin-top:6px">Получателей: ${meta.count}</div>
    </div>
    <button class="sheetbtn" onclick="executeBulkPaySelected()">✓ Подтвердить</button>
    <button class="sheetbtn cancel" onclick="renderBulkPayrollSheet()">Отмена</button>`);
}

async function executeBulkPaySelected(){
  const ids=getBulkSelectedIds().filter(id=>!!getBulkSelectedMap()[id]?.payout_id);
  if(!ids.length){ toast("Выберите выплаты"); return; }
  const kind=bulkPayrollKind();
  try{
    const r=await PayrollApi.bulkPay(kind, ids);
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.ok){
      const err=(d.errors&&d.errors[0]?.error)||d.error||"bulk_pay_failed";
      toast(err==="already_paid"?"Часть выплат уже оплачена":err==="payout_ids_required"?"Не выбраны выплаты":`Выплата не выполнена${err?`: ${err}`:""}`);
      if(d.paid_count>0){
        S.bulkPayrollSelected={};
        await refreshSalaryScreen({ force: true, serverRefresh: true });
        await refreshBulkPayrollAfterChange();
        renderSalary();
      }
      return;
    }
    S.bulkPayrollSelected={};
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    toast(`Выплачено: ${d.paid_count||0}`);
    await refreshBulkPayrollAfterChange();
    renderSalary();
    if(S.bulkPayrollSheetOpen) renderBulkPayrollSheet();
  }catch(_e){
    toast("Ошибка массовой выплаты");
  }
}

// Spec item 7: payroll history of one chatter or model, closed (paid) periods only. Read-only: numbers come
// from the stored payouts, nothing is recalculated. Commission column appears once item 4 stores it.
async function showPayrollHistory(kind, entityId){
  if(kind === "modelgroup") return showModelGroupPayrollHistory(entityId);
  const isModel = kind === "model";
  const ent = isModel
    ? (MODELS || []).find(m=>String(m._uuid || m.id) === String(entityId))
    : [...(OPS || []), ...(typeof getDeletedOperatorsList === "function" ? getDeletedOperatorsList() : (window.DELETED_OPS || []))]
        .find(o=>String(o._uuid) === String(entityId));
  const name = ent ? (isModel ? String(ent.name || "") : (typeof operatorNameOnly === "function" ? operatorNameOnly(ent) : String(ent.name || ""))) : "";
  const key = `payroll-history-${kind}-${entityId}`;
  const shell = (body) => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900;margin-bottom:8px">${escapeHtml(name || (isModel ? "Модель" : "Оператор"))} · История ЗП</div>
      ${body.head}
    </div>
    <div class="journal-list">${body.list}</div>
  </div>`;
  openJournalSubpage(key, () => shell({ head: "", list: `<div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div>` }));
  let payouts = [];
  let failed = false;
  try{
    const r = isModel ? await PayrollApi.modelHistory(entityId) : await PayrollApi.operatorHistory(entityId);
    const d = await r.json().catch(()=>({}));
    if(r.ok && d.ok) payouts = Array.isArray(d.payouts) ? d.payouts : [];
    else failed = true;
  }catch(_e){ failed = true; }
  const paid = payouts
    .filter(p=>String(p.status || "") === "paid")
    .sort((a,b)=>String(b.period_to || "").localeCompare(String(a.period_to || "")));
  // Saved amount of the payout (stored_*), not today's recalculation of an old period.
  const paidAmount = (p)=>Number(p.stored_total_amount ?? p.total_amount ?? p.display_amount ?? 0);
  const allTime = paid.reduce((s,p)=>s + paidAmount(p), 0);
  const fmtDay = (v)=>{
    const d = new Date(v || "");
    return isNaN(d.getTime()) ? "" : d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"});
  };
  const head = `<div style="background:var(--wa-40);border-radius:12px;padding:11px 12px">
      <div style="font-size:10px;font-weight:900;letter-spacing:.6px;text-transform:uppercase;color:var(--hint)">Выплачено за всё время</div>
      <div style="font-size:24px;font-weight:900;color:var(--green);margin-top:2px">${fmtPay(allTime)}</div>
      <div style="font-size:10px;color:var(--hint);margin-top:2px">${paid.length} ${paid.length===1?"период":(paid.length>=2&&paid.length<=4?"периода":"периодов")}</div>
    </div>`;
  const list = failed
    ? `<div class="empty"><div class="empty-icon">⚠️</div><div>Не удалось загрузить историю</div></div>`
    : paid.length
    ? paid.map(p=>{
      const period = p.period_label || `${fmtDay(p.period_from)} - ${fmtDay(p.period_to)}`;
      const bonus = Number(p.stored_bonus_amount ?? p.bonus_amount ?? 0);
      const accrued = paidAmount(p);
      const commission = Number(p.commission_amount || 0);
      const deductions = Number(p.deductions_amount || 0);
      const parts = [`начислено ${fmtPay(accrued + commission + deductions)}`];
      if(bonus > 0) parts.push(`бонус ${fmtPay(bonus)}`);
      if(Number(p.kpi_tiger_bonus || 0) > 0) parts.push(`Tiger Bonus ${fmtPay(Number(p.kpi_tiger_bonus))}`);
      if(Number(p.kpi_fix_bonus || 0) > 0) parts.push(`за закрепы ${fmtPay(Number(p.kpi_fix_bonus))}`);
      if(commission > 0) parts.push(`комиссия ${fmtPay(commission)}`);
      if(deductions > 0) parts.push(`вычеты ${fmtPay(deductions)}`);
      const paidLine = [fmtDay(p.paid_at), p.paid_by_name ? escapeHtml(p.paid_by_name) : ""].filter(Boolean).join(" · ");
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px solid var(--wa-50)">
        <div style="min-width:0">
          <div style="font-size:13px;font-weight:900">${escapeHtml(period)}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:2px">${parts.join(" · ")}</div>
          ${paidLine ? `<div style="font-size:10px;color:var(--hint);margin-top:1px">выплачено ${paidLine}</div>` : ""}
        </div>
        <div style="font-size:14px;font-weight:900;color:var(--green);white-space:nowrap">${fmtPay(accrued)}</div>
      </div>`;
    }).join("")
    : `<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  openJournalSubpage(key, () => shell({ head, list }), { replace: true });
}
window.showPayrollHistory = showPayrollHistory;

// Owner, 2026-12-16: one salary history of the agency. Filter Все / Чатеры / Модели / Роли; a period opens
// into its people. A teamlead who is also a chatter shows chatter pay + role pay.
let __allPayrollHistory = null;
async function showAllPayrollHistory(opts={}){
  const key = "payroll-history-all";
  if(!opts.keep || !__allPayrollHistory){
    openJournalSubpage(key, ()=>_allPayrollHistoryHtml(null), opts.keep ? { replace: true } : undefined);
    try{
      const r = await PayrollApi.allHistory();
      const d = await r.json().catch(()=>({}));
      __allPayrollHistory = r.ok && d.ok ? d : { failed: true };
    }catch(_e){ __allPayrollHistory = { failed: true }; }
  }
  openJournalSubpage(key, ()=>_allPayrollHistoryHtml(__allPayrollHistory), { replace: true });
}
window.showAllPayrollHistory = showAllPayrollHistory;
function setAllPayrollHistoryFilter(f){ S.allPayHistFilter = f; showAllPayrollHistory({ keep: true }); }
function toggleAllPayrollHistoryPeriod(k){
  if(!(S.allPayHistOpen instanceof Set)) S.allPayHistOpen = new Set();
  if(S.allPayHistOpen.has(k)) S.allPayHistOpen.delete(k); else S.allPayHistOpen.add(k);
  showAllPayrollHistory({ keep: true });
}
window.setAllPayrollHistoryFilter = setAllPayrollHistoryFilter;
window.toggleAllPayrollHistoryPeriod = toggleAllPayrollHistoryPeriod;
function _allPayrollHistoryHtml(d){
  const GROUPS = [["operators","Чатеры"],["models","Модели"],["roles","Роли"]];
  const f = S.allPayHistFilter || "all";
  if(!(S.allPayHistOpen instanceof Set)) S.allPayHistOpen = new Set();
  const fmtDay = (v)=>{ const x = new Date(v || ""); return isNaN(x.getTime()) ? "" : x.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}); };
  const tabs = [["all","Все"], ...GROUPS].map(([id,label])=>`<button type="button" class="tab ${f===id?"active":""}" onclick="setAllPayrollHistoryFilter('${id}')">${label}</button>`).join("");
  let head = "", list = "";
  if(!d){
    list = `<div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div>`;
  } else if(d.failed){
    list = `<div class="empty"><div class="empty-icon">⚠️</div><div>Не удалось загрузить историю</div></div>`;
  } else {
    const t = d.totals || {};
    const shown = f === "all" ? GROUPS : GROUPS.filter(g=>g[0] === f);
    const allTime = f === "all" ? Number(t.all || 0) : Number(t[f] || 0);
    head = `<div class="aph-total">
        <small>Выплачено за всё время</small><b>${fmtPay(allTime)}</b>
        ${f === "all" ? `<span>${GROUPS.map(([g,l])=>`${l.toLowerCase()} ${fmtPay(Number(t[g] || 0))}`).join(" · ")}</span>` : ""}
      </div>`;
    const periods = (d.periods || []).filter(p=>shown.some(([g])=>(p.groups[g]?.rows || []).length));
    list = periods.length ? periods.map(p=>{
      const open = S.allPayHistOpen.has(p.key);
      const total = shown.reduce((s,[g])=>s + Number(p.groups[g]?.total || 0), 0);
      const parts = shown.filter(([g])=>(p.groups[g]?.rows || []).length).map(([g,l])=>`${l.toLowerCase()} ${fmtPay(Number(p.groups[g].total || 0))}`);
      const body = open ? shown.map(([g,l])=>{
        const rows = p.groups[g]?.rows || [];
        if(!rows.length) return "";
        return `<div class="aph-group"><div class="aph-group-head"><span>${l}</span><b>${fmtPay(Number(p.groups[g].total || 0))}</b></div>
          ${rows.map(r=>{
            const extra = [];
            if(r.role_amount) extra.push(`+ роль ${fmtPay(r.role_amount)} = <b>${fmtPay(Number(r.amount) + Number(r.role_amount))}</b>`);
            if(r.with_chatter) extra.push("+ ЗП чатера");
            if(r.detail) extra.push(escapeHtml(r.detail));
            if(r.paid_at) extra.push(`выплачено ${fmtDay(r.paid_at)}`);
            return `<div class="aph-row"><div class="aph-row-main"><span>${escapeHtml(r.name)}</span>${extra.length ? `<small>${extra.join(" · ")}</small>` : ""}</div><b>${fmtPay(Number(r.amount || 0))}</b></div>`;
          }).join("")}</div>`;
      }).join("") : "";
      return `<div class="aph-period${open ? " open" : ""}">
          <div class="aph-period-head" onclick="toggleAllPayrollHistoryPeriod('${String(p.key).replace(/'/g,"&#39;")}')">
            <div class="aph-row-main"><span>${escapeHtml(p.label || `${fmtDay(p.from)} - ${fmtDay(p.to)}`)}</span><small>${parts.join(" · ")}</small></div>
            <b>${fmtPay(total)}</b><i>${open ? "▴" : "▾"}</i>
          </div>
          ${open ? `<div class="aph-period-body">${body}</div>` : ""}
        </div>`;
    }).join("") : `<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  }
  return `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900;margin-bottom:8px">История ЗП</div>
      <div class="tabs" style="margin-bottom:8px">${tabs}</div>
      ${head}
    </div>
    <div class="journal-list">${list}</div>
  </div>`;
}

// Item 17: history of a model with several pages: paid periods of all its pages, summed per period.
async function showModelGroupPayrollHistory(groupId){
  const name = _modelGroupName(groupId);
  const key = `payroll-history-modelgroup-${groupId}`;
  const shell = (head, list)=>`<div class="journal-shell">
    <div class="journal-header"><div style="font-size:14px;font-weight:900;margin-bottom:8px">${escapeHtml(name)} · История ЗП</div>${head}</div>
    <div class="journal-list">${list}</div>
  </div>`;
  openJournalSubpage(key, ()=>shell("", `<div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div>`));
  const { periods, failed } = await _loadModelGroupPayoutPeriods(groupId);
  const paid = periods.filter(p=>p.status === "paid");
  const allTime = paid.reduce((s,p)=>s + p.stored_total, 0);
  const fmtDay = (v)=>{ const d = new Date(v || ""); return isNaN(d.getTime()) ? "" : d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}); };
  const head = `<div style="background:var(--wa-40);border-radius:12px;padding:11px 12px">
      <div style="font-size:10px;font-weight:900;letter-spacing:.6px;text-transform:uppercase;color:var(--hint)">Выплачено за всё время</div>
      <div style="font-size:24px;font-weight:900;color:var(--green);margin-top:2px">${fmtPay(allTime)}</div>
      <div style="font-size:10px;color:var(--hint);margin-top:2px">${paid.length} ${paid.length===1?"период":(paid.length>=2&&paid.length<=4?"периода":"периодов")} · все страницы модели</div>
    </div>`;
  const list = failed && !periods.length
    ? `<div class="empty"><div class="empty-icon">⚠️</div><div>Не удалось загрузить историю</div></div>`
    : paid.length ? paid.map(p=>{
      const period = p.period_label || `${fmtDay(p.period_from)} - ${fmtDay(p.period_to)}`;
      const parts = [`начислено ${fmtPay(p.stored_total + p.commission + p.deductions)}`];
      if(p.bonus > 0) parts.push(`бонус ${fmtPay(p.bonus)}`);
      const pagesLine = p.rows.map(r=>`${escapeHtml(r._page)} ${fmtPay(Number(r.stored_total_amount ?? r.total_amount ?? 0))}`).join(" · ");
      const paidLine = [fmtDay(p.paid_at), p.paid_by_name ? escapeHtml(p.paid_by_name) : ""].filter(Boolean).join(" · ");
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px solid var(--wa-50)">
        <div style="min-width:0">
          <div style="font-size:13px;font-weight:900">${escapeHtml(period)}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:2px">${parts.join(" · ")}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:1px">${pagesLine}</div>
          ${paidLine ? `<div style="font-size:10px;color:var(--hint);margin-top:1px">выплачено ${paidLine}</div>` : ""}
        </div>
        <div style="font-size:14px;font-weight:900;color:var(--green);white-space:nowrap">${fmtPay(p.stored_total)}</div>
      </div>`;
    }).join("") : `<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  openJournalSubpage(key, ()=>shell(head, list), { replace: true });
}

async function showPayHistory(tg){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  let payouts=[];
  const [_hist, _flags, _settings] = await Promise.all([
    PayrollApi.operatorHistory(op._uuid).then(r=>r.json().then(d=>({ok:r.ok, d})).catch(()=>({ok:false,d:{}}))).catch(()=>({ok:false,d:{}})),
    PayrollApi.operatorFlags ? PayrollApi.operatorFlags(op._uuid).then(r=>r.json()).catch(()=>({})) : Promise.resolve({}),
    PayrollApi.settings ? PayrollApi.settings().then(r=>r.json()).catch(()=>({})) : Promise.resolve({}),
  ]);
  if(_hist.ok && _hist.d && _hist.d.ok) payouts=_hist.d.payouts||[];
  const rolePay = (_hist.ok && _hist.d && Array.isArray(_hist.d.role_pay)) ? _hist.d.role_pay : [];
  const roleUsed = new Set();
  // The role pay of a period goes with the first (main) payout row of that period.
  const roleFor = (p)=>{
    const t = new Date(p.period_from || "").getTime();
    const r = rolePay.find(x=>new Date(x.period_from).getTime() === t);
    if(!r || roleUsed.has(r.period_from) || Number(r.amount || 0) <= 0) return null;
    roleUsed.add(r.period_from);
    return r;
  };
  payouts.forEach(p=>{ p._role = roleFor(p); });
  S.payoutFlags = S.payoutFlags || {};
  S.payoutFlags[op._uuid] = { no_commission: !!_flags.no_commission, payout_requisites: _flags.payout_requisites || "" };
  if(_settings && _settings.ok) S.payrollSettings = _settings;
  const filter=S.payoutFilter||"pending";
  const visible=payouts.filter(p=>filter==="all" || (p.status||"pending")===filter);
  const rows = payouts.length
    ? visible.map(p=>{
      const paid=(p.status||"pending")==="paid";
      const period=p.period_label || `${p.period_from?new Date(p.period_from).toLocaleDateString("ru-RU"):"-"} - ${p.period_to?new Date(p.period_to).toLocaleDateString("ru-RU"):"-"}`;
      const baseAmt=payoutSalaryBase(p);
      const bonusAmt=Number(p.bonus_amount||0);
      const totalAmt=Number(p.total_amount||0);
      const role=p._role;
      const roleAmt=role && (paid ? role.status==="paid" : role.status!=="paid") ? Number(role.amount||0) : 0;
      const roleLine=role ? `<div class="payout-role-line">Роль «${escapeHtml(role.role_name||"")}»: +${fmtPay(Number(role.amount||0))}${role.status==="paid" ? " · выплачено" : ""}${roleAmt>0 ? ` · вместе ${fmtPay(totalAmt+roleAmt)}` : ""}</div>` : "";
      const bonusHint=bonusAmt>0?` · бонус ${fmtA(bonusAmt)}`:"";
      const br=payoutPeriodIncomeBreakdown(op._uuid, p.period_from, p.period_to);
      const typeLines=`<div style="font-size:10px;color:var(--hint);margin-top:4px;line-height:1.45">OnlyFans ${fmtA(br.standard)} · Crypto ${fmtA(br.alt)} · KPI ${br.kpi}</div>`;
      return `<div style="background:var(--wa-35);border:1px solid var(--wa-80);border-radius:12px;padding:10px 11px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div>
            <div style="color:var(--text);font-size:13px;font-weight:900">${period}</div>
            <div style="color:var(--hint);font-size:10px;margin-top:3px">Внесено ${fmtA(p.revenue_amount||0)} · база ${fmtA(baseAmt)}${bonusHint}</div>
            ${typeLines}
            ${roleLine}
          </div>
          <div style="font-weight:900;color:${paid?"var(--green)":"var(--red)"}">${fmtPay(totalAmt+roleAmt)}</div>
        </div>
        ${_payoutCalcBlockHtml(p, tg, paid)}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap">
          <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Ожидает"}${p.is_early?" · Досрочно":""}</span>
          <div style="display:flex;gap:6px;margin-left:auto">
            ${paid?"":`<button class="payout-mini-btn" onclick="showPayoutExtraSheet(${tg},'${String(p.id||"").replace(/'/g,"\\'")}','bonus')">+ Бонус</button><button class="payout-mini-btn" onclick="showPayoutExtraSheet(${tg},'${String(p.id||"").replace(/'/g,"\\'")}','deduction')">− Вычет</button>`}<button class="payout-mini-btn" onclick="sendPayoutMessage(${tg},'${String(p.id||"").replace(/'/g,"\\'")}')">✉️ Расчёт</button>
            <button onclick="markPaid(${tg},'${String(p.id||"").replace(/'/g,"\\'")}',${totalAmt+roleAmt})" ${paid?"disabled":""} style="background:${paid?"rgba(74,222,128,.14)":"rgba(245,158,11,.18)"};border:1px solid ${paid?"rgba(74,222,128,.26)":"rgba(245,158,11,.34)"};color:${paid?"var(--green)":"var(--orange)"};font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:${paid?"default":"pointer"}">${paid?"Выплачено":"Выплатить"}</button>
          </div>
        </div>
      </div>`;}).join("")
    : `<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  const pendingTotal=payouts.filter(p=>(p.status||"pending")==="pending").reduce((s,p)=>s+Number(p.total_amount||0)+(p._role && p._role.status!=="paid" ? Number(p._role.amount||0) : 0),0);
  openJournalSubpage(`pay-history-op-${tg}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">К выплатам: ${escapeHtml(operatorNameOnly(op))}</div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        ${[["pending","Ожидает"],["paid","Выплачено"],["all","Все"]].map(([id,label])=>`<button onclick="S.payoutFilter='${id}';showPayHistory(${tg})" style="flex:1;background:${filter===id?"rgba(245,158,11,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${filter===id?"rgba(245,158,11,.38)":(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};color:${filter===id?"var(--orange)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
      </div>
      <div style="padding-top:2px;display:flex;justify-content:space-between">
        <span style="color:var(--hint);font-size:13px">Ожидает:</span>
        <span style="font-weight:700;color:var(--red)">${fmtA(pendingTotal)}</span>
      </div>
      ${_payoutPersonSettingsHtml(op)}
    </div>
    <div class="journal-list">${visible.length?rows:`<div class="empty"><div class="empty-icon">📭</div><div>По фильтру записей нет</div></div>`}</div>
  </div>`);
}

function markPaid(tg, payoutId="", payAmount=0){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const pay = findOperatorPayroll(op);
  const owedAmount=Number(payAmount||pay.pending_payouts_total||0);
  if(owedAmount<=0){ toast("Уже выплачено"); return; }
  showSheet(`<h3>Подтвердить выплату</h3>
    <div style="text-align:center;padding:16px 0">
      <div style="font-size:36px;margin-bottom:8px">💸</div>
      <div style="font-size:24px;font-weight:800;color:var(--green)">${fmtA(owedAmount)}</div>
      <div style="color:var(--hint);font-size:13px;margin-top:4px">${escapeHtml(operatorNameOnly(op))}</div>
    </div>
    <button class="sheetbtn" onclick="confirmPay(${tg},'${String(payoutId).replace(/'/g,"\\'")}')">✓ Подтвердить выплату</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function showAssignBonusSheet(tg, payoutId, salaryBaseAmount=0, currentBonus=0, revenueAmount=0){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid || !payoutId) return;
  const salaryBase=Number(salaryBaseAmount||0);
  const revenue=Number(revenueAmount||0);
  const percentBase=revenue>0?revenue:salaryBase;
  S.bonusSalaryBase=salaryBase;
  S.bonusRevenueBase=percentBase;
  const mode=S.bonusAssignMode||"percent";
  const rawVal=Number(S.bonusAssignValue ?? (currentBonus>0 && percentBase>0 ? Math.round((currentBonus/percentBase)*100) : 5));
  const bonusPreview=mode==="percent" ? percentBase*(rawVal/100) : rawVal;
  const totalPreview=salaryBase+bonusPreview;
  showSheet(`<h3>Назначить бонус: ${escapeHtml(operatorNameOnly(op))}</h3>
    <div style="display:flex;gap:6px;margin-bottom:12px">
      <button onclick="S.bonusAssignMode='percent';showAssignBonusSheet(${tg},'${String(payoutId).replace(/'/g,"\\'")}',${salaryBase},${currentBonus},${revenue})" style="flex:1;background:${mode==="percent"?"rgba(37,99,235,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${mode==="percent"?"rgba(37,99,235,.34)":(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")};color:${mode==="percent"?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:9px;border-radius:10px;cursor:pointer">% от внесённого</button>
      <button onclick="S.bonusAssignMode='fixed';showAssignBonusSheet(${tg},'${String(payoutId).replace(/'/g,"\\'")}',${salaryBase},${currentBonus},${revenue})" style="flex:1;background:${mode==="fixed"?"rgba(37,99,235,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${mode==="fixed"?"rgba(37,99,235,.34)":(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")};color:${mode==="fixed"?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:9px;border-radius:10px;cursor:pointer">Сумма</button>
    </div>
    <div class="field">
      <label>${mode==="percent"?"Процент от внесённого (0–100)":"Сумма бонуса ($)"}</label>
      <input id="bonus-assign-input" type="text" inputmode="decimal" data-amount-expr autocomplete="off" value="${rawVal}" oninput="S.bonusAssignValue=(window.OfAmountExpr?OfAmountExpr.read(this):parseFloat(this.value))||0;updateBonusPreview()">
    </div>
    <div id="bonus-preview-box" style="background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.22);border-radius:12px;padding:12px;margin:12px 0;font-size:13px">
      <div>Внесено за период: <b>${fmtA(percentBase)}</b></div>
      ${salaryBase>0?`<div style="font-size:11px;color:var(--hint);margin-top:4px">ЗП (по % моделей): ${fmtA(salaryBase)}</div>`:""}
      <div style="margin-top:6px">Бонус: <b id="bonus-preview-bonus" style="color:var(--red)">${fmtA(bonusPreview)}</b></div>
      <div style="margin-top:6px;font-weight:900;color:var(--red)">Итого к выплате: <span id="bonus-preview-total">${fmtA(totalPreview)}</span></div>
    </div>
    <button class="sheetbtn" onclick="savePayoutBonus(${tg},'${String(payoutId).replace(/'/g,"\\'")}')">Сохранить бонус</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function updateBonusPreview(){
  const salaryBase=Number(S.bonusSalaryBase||0);
  const percentBase=Number(S.bonusRevenueBase||0);
  const mode=S.bonusAssignMode||"percent";
  const raw=(window.OfAmountExpr?OfAmountExpr.read(document.getElementById("bonus-assign-input")):parseFloat(document.getElementById("bonus-assign-input")?.value||"0"))||0;
  S.bonusAssignValue=raw;
  const bonus=mode==="percent"?percentBase*(raw/100):raw;
  const elB=document.getElementById("bonus-preview-bonus");
  const elT=document.getElementById("bonus-preview-total");
  if(elB) elB.textContent=fmtA(bonus);
  if(elT) elT.textContent=fmtA(salaryBase+bonus);
}

function updateBonusPreview(base){
  const mode=S.bonusAssignMode||"percent";
  const raw=(window.OfAmountExpr?OfAmountExpr.read(document.getElementById("bonus-assign-input")):parseFloat(document.getElementById("bonus-assign-input")?.value||"0"))||0;
  S.bonusAssignValue=raw;
  const bonus=mode==="percent"?base*(raw/100):raw;
  const elB=document.getElementById("bonus-preview-bonus");
  const elT=document.getElementById("bonus-preview-total");
  if(elB) elB.textContent=fmtA(bonus);
  if(elT) elT.textContent=fmtA(base+bonus);
}

async function savePayoutBonus(tg, payoutId, baseAmount=0){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const mode=S.bonusAssignMode||"percent";
  const raw=(window.OfAmountExpr?OfAmountExpr.read(document.getElementById("bonus-assign-input")):parseFloat(document.getElementById("bonus-assign-input")?.value||"0"));
  if(isNaN(raw) || raw<0){ toast("Некорректное значение бонуса"); return; }
  const bonusValue=mode==="percent"?raw/100:raw;
  try{
    const r=await PayrollApi.assignOperatorBonus(op._uuid, payoutId, {bonus_mode:mode, bonus_value:bonusValue});
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      const err=d.error||"bonus_not_saved";
      toast(err==="already_paid"?"Уже выплачено":err==="invalid_bonus_percent"?"Некорректный процент":"Бонус не сохранён");
      return;
    }
    closeSheet();
    toast("Бонус назначен ✓");
    if(S.bulkPayrollBonusReturn){
      S.bulkPayrollBonusReturn=false;
      await refreshSalaryScreen({ force: true, serverRefresh: true });
      await refreshBulkPayrollAfterChange();
      renderSalary();
      return;
    }
    await showPayHistory(tg);
  }catch(_e){
    toast("Ошибка соединения при сохранении бонуса");
  }
}
async function confirmPay(tg, payoutId=""){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  try{
    const r=await PayrollApi.operatorPay(op._uuid, payoutId);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      toast("Ошибка: "+(d.error==="nothing_to_pay"?"нечего выплачивать":(d.error||"выплата не сохранена")));
      return;
    }
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    closeSheet();
    pushNotif(`Выплата ${operatorNameOnly(op)} подтверждена ✓`, "success", "💸");
    if(S.bulkPayrollSheetOpen) await refreshBulkPayrollAfterChange();
    renderSalary();
  }catch(e){
    toast("Ошибка соединения при выплате");
  }
}
async function showModelPayHistory(modelId){
  const model=MODELS.find(m=>String(m._uuid)===String(modelId));
  if(!model) return;
  let payouts=[];
  try{
    const r=await PayrollApi.modelHistory(modelId);
    const d=await r.json().catch(()=>({}));
    if(r.ok && d.ok) payouts=d.payouts||[];
  }catch(e){}
  const filter=S.payoutFilter||"pending";
  const visible=payouts.filter(p=>filter==="all" || (p.status||"pending")===filter);
  const rows=payouts.length?visible.map(p=>{
    const paid=(p.status||"pending")==="paid";
    const period=p.period_label || `${p.period_from?new Date(p.period_from).toLocaleDateString("ru-RU"):"-"} - ${p.period_to?new Date(p.period_to).toLocaleDateString("ru-RU"):"-"}`;
    return `<div style="background:var(--wa-35);border:1px solid var(--wa-80);border-radius:12px;padding:10px 11px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
        <div>
          <div style="color:var(--text);font-size:13px;font-weight:900">${period}</div>
          <div style="color:var(--hint);font-size:10px;margin-top:3px">${Math.round(Number(p.payout_percent||0)*100)}% от ${fmtA(p.revenue_amount||0)}</div>
        </div>
        <div style="font-weight:900;color:${paid?"var(--green)":"var(--red)"}">${fmtA(p.total_amount||0)}</div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
        <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Ожидает"}${p.is_early?" · Досрочно":""}</span>
        <button onclick="markModelPaid('${String(modelId).replace(/'/g,"\\'")}','${String(p.id||"").replace(/'/g,"\\'")}')" ${paid?"disabled":""} style="background:${paid?"rgba(74,222,128,.14)":"rgba(245,158,11,.18)"};border:1px solid ${paid?"rgba(74,222,128,.26)":"rgba(245,158,11,.34)"};color:${paid?"var(--green)":"var(--orange)"};font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:${paid?"default":"pointer"}">${paid?"Выплачено":"Выплатить"}</button>
      </div>
    </div>`;
  }).join(""):`<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  const pendingTotal=payouts.filter(p=>(p.status||"pending")==="pending").reduce((s,p)=>s+Number(p.total_amount||0),0);
  openJournalSubpage(`pay-history-model-${modelId}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">К выплатам: ${model.name}</div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        ${[["pending","Ожидает"],["paid","Выплачено"],["all","Все"]].map(([id,label])=>`<button onclick="S.payoutFilter='${id}';showModelPayHistory('${String(modelId).replace(/'/g,"\\'")}')" style="flex:1;background:${filter===id?"rgba(245,158,11,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${filter===id?"rgba(245,158,11,.38)":(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};color:${filter===id?"var(--orange)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
      </div>
      <div style="padding-top:2px;display:flex;justify-content:space-between">
        <span style="color:var(--hint);font-size:13px">Ожидает:</span>
        <span style="font-weight:700;color:var(--red)">${fmtA(pendingTotal)}</span>
      </div>
    </div>
    <div class="journal-list">${visible.length?rows:`<div class="empty"><div class="empty-icon">📭</div><div>По фильтру записей нет</div></div>`}</div>
  </div>`);
}

function markModelPaid(modelId, payoutId=""){
  const model=MODELS.find(m=>String(m._uuid)===String(modelId));
  const pay = findModelPayroll(modelId);
  if(!model) return;
  if(Number(pay.pending_payouts_total||0)<=0){ toast("Нет ожидающих выплат"); return; }
  showSheet(`<h3>Подтвердить выплату модели</h3>
    <div style="text-align:center;padding:16px 0">
      <div style="font-size:36px;margin-bottom:8px">💸</div>
      <div style="font-size:24px;font-weight:800;color:var(--green)">${fmtA(pay.total_amount||0)}</div>
      <div style="color:var(--hint);font-size:13px;margin-top:4px">${model.name}</div>
    </div>
    <button class="sheetbtn" onclick="confirmModelPay('${String(modelId).replace(/'/g,"\\'")}','${String(payoutId).replace(/'/g,"\\'")}')">✓ Подтвердить выплату</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmModelPay(modelId, payoutId=""){
  try{
    const r=await PayrollApi.modelPay(modelId, payoutId);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      toast("Ошибка: "+(d.error==="nothing_to_pay"?"нечего выплачивать":(d.error||"выплата не сохранена")));
      return;
    }
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    closeSheet();
    pushNotif("Выплата модели подтверждена ✓", "success", "💸");
    if(S.bulkPayrollSheetOpen) await refreshBulkPayrollAfterChange();
    renderSalary();
  }catch(e){
    toast("Ошибка соединения при выплате");
  }
}

function showModelPctSheet(modelId){
  const model=MODELS.find(m=>String(m._uuid)===String(modelId));
  const pay = findModelPayroll(modelId);
  if(!model) return;
  const cur=Math.round(Number(pay.payout_percent||0)*100);
  showSheet(`<h3>Процент модели: ${model.name}</h3>
    <div style="color:var(--hint);font-size:13px;margin-bottom:14px">Процент от всех денежных доходов модели после последней выплаты</div>
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:14px">
      ${[10,15,20,25,30].map(p=>`<button class="sbtn ${cur===p?'active':''}" onclick="saveModelPct('${String(modelId).replace(/'/g,"\\'")}',${p})">${p}%</button>`).join("")}
    </div>
    <div class="field">
      <label>Свой процент (0–100%)</label>
      <input id="model-pct-input" type="number" min="0" max="100" step="1" value="${cur}">
    </div>
    <button class="sheetbtn" onclick="saveModelPct('${String(modelId).replace(/'/g,"\\'")}', parseFloat(document.getElementById('model-pct-input').value))">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function showOperatorModelPctSheet(tg){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  let settings=[];
  try{
    const r=await PayrollApi.listOperatorModelSettings(op._uuid);
    const d=await r.json().catch(()=>({}));
    if(r.ok && d.ok) settings=d.settings||[];
  }catch(_e){}
  // Spec item 9 (Vlad): per chatter, what the bonus counts. Default = the scheme of his team.
  let bs=null;
  try{
    const r=await MiniAppApi.request(`/api/miniapp/bonus/operators/${encodeURIComponent(op._uuid)}/scheme`, { cache: "no-store" });
    const d=await r.json().catch(()=>({}));
    if(r.ok && d.ok) bs={tigers:!!d.tigers, fixes:!!d.fixes};
  }catch(_e){}
  S.__opBonusScheme={ opId: op._uuid, orig: bs, cur: bs ? {...bs} : null };
  const rows=MODELS.filter(m=>m.active).map(m=>{
    const s=settings.find(x=>String(x.model_id)===String(m._uuid))||{};
    const cur=Math.round(Number(s.payout_percent ?? 0)*100);
    return `<div style="display:grid;grid-template-columns:minmax(0,1fr) 96px;gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid var(--wa-60)">
      <div style="font-weight:900;min-width:0;overflow:hidden;text-overflow:ellipsis">${escapeHtml(m.name||"Модель")}</div>
      <input id="op-model-pct-${m._uuid}" type="number" min="0" max="100" step="1" value="${cur}" style="width:100%;background:var(--wa-60);border:1px solid var(--wa-120);border-radius:9px;color:var(--text);padding:8px">
    </div>`;
  }).join("");
  openJournalSubpage(`op-model-pcts-${op._uuid}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">Проценты по моделям: ${escapeHtml(operatorNameOnly(op))}</div>
      <div style="font-size:11px;color:var(--hint);margin-top:6px">Зарплата оператора считается только по этим процентам. 0%: доход по модели не попадает в выплату.</div>
    </div>
    ${bs ? `<div class="op-bonus-flags" id="op-bonus-flags">${_opBonusFlagsHtml()}</div>` : ""}
    <div class="journal-list">${rows || `<div class="empty">Активных моделей нет</div>`}</div>
    <div class="journal-footer">
      <button class="sheetbtn" onclick="saveOperatorModelPcts('${String(op._uuid).replace(/'/g,"\\'")}')">Сохранить</button>
    </div>
  </div>`);
}

function _opBonusFlagsHtml(){
  const c=(S.__opBonusScheme||{}).cur||{};
  const row=(k,label)=>`<button type="button" class="op-bonus-flag ${c[k]?"on":""}" onclick="toggleOpBonusFlag('${k}')"><i>${c[k]?"✓":""}</i><span>${label}</span></button>`;
  return `<div class="op-bonus-flags-cap">Бонусы</div>${row("tigers","Считать тигриков")}${row("fixes","Считать закрепы")}`;
}

function toggleOpBonusFlag(k){
  const st=S.__opBonusScheme;
  if(!st || !st.cur) return;
  st.cur[k]=!st.cur[k];
  const el=document.getElementById("op-bonus-flags");
  if(el) el.innerHTML=_opBonusFlagsHtml();
}

async function _saveOpBonusScheme(operatorId){
  const st=S.__opBonusScheme;
  if(!st || st.opId!==operatorId || !st.cur || !st.orig) return true;
  if(st.cur.tigers===st.orig.tigers && st.cur.fixes===st.orig.fixes) return true;
  const r=await MiniAppApi.request(`/api/miniapp/bonus/operators/${encodeURIComponent(operatorId)}/scheme`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(st.cur) });
  const d=await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){ toast("Бонусы не сохранены"); return false; }
  st.orig={tigers:!!d.tigers, fixes:!!d.fixes};
  if(S.bonusByOp) delete S.bonusByOp[operatorId];
  return true;
}

async function saveOperatorModelPct(operatorId, modelId){
  const input=document.getElementById(`op-model-pct-${modelId}`);
  const pct=parseFloat(input?.value||"");
  if(isNaN(pct) || pct<0 || pct>100){ toast("Некорректный процент"); return; }
  try{
    const r=await PayrollApi.updateOperatorModel(operatorId, modelId, {payout_percent:pct/100});
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Процент не сохранён"); return; }
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    toast(`Процент сохранён: ${pct}%`);
    renderSalary();
  }catch(_e){
    toast("Ошибка соединения при сохранении процента");
  }
}

async function saveOperatorModelPcts(operatorId){
  const activeModels=MODELS.filter(m=>m.active);
  const updates=[];
  for(const model of activeModels){
    const input=document.getElementById(`op-model-pct-${model._uuid}`);
    const pct=parseFloat(input?.value||"");
    if(isNaN(pct) || pct<0 || pct>100){
      toast(`Некорректный процент: ${model.name}`);
      return;
    }
    updates.push([model._uuid, pct]);
  }
  try{
    if(!(await _saveOpBonusScheme(operatorId))) return;
    for(const [modelId, pct] of updates){
      const r=await PayrollApi.updateOperatorModel(operatorId, modelId, {payout_percent:pct/100});
      const d=await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){
        toast("Проценты не сохранены");
        return;
      }
    }
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    closeSheet();
    toast("Проценты по моделям сохранены");
    renderSalary();
  }catch(_e){
    toast("Ошибка соединения при сохранении процентов");
  }
}

async function saveModelPct(modelId, pct){
  if(isNaN(pct) || pct<0 || pct>100){ toast("Некорректный процент"); return; }
  try{
    const r=await PayrollApi.updateModel(modelId, { payout_percent:pct/100 });
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: процент не сохранён"); return; }
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    closeSheet();
    toast(`Процент модели: ${pct}% ✓`);
    renderSalary();
  }catch(e){
    toast("Ошибка соединения при сохранении процента");
  }
}

// ═══════════════════════════════════════════════════════════════


// ---------------------------------------------------------------------------------------------
// Spec items 4 + 24: commission, manual bonuses/deductions and "Отправить расчёт" on the operator
// payouts page. Order: salary + bonuses = accrued; − commission %; − deductions = to pay.
function _payoutCalcBlockHtml(p, tg, paid){
  const extras = Array.isArray(p.extras) ? p.extras : [];
  const commission = Number(p.commission_amount || 0);
  const bonusOld = Number(p.bonus_amount || 0);
  const tigerBonus = Number(p.kpi_tiger_bonus || 0);
  const fixBonus = Number(p.kpi_fix_bonus || 0);
  if(!extras.length && commission <= 0 && bonusOld <= 0 && tigerBonus <= 0 && fixBonus <= 0) return "";
  const pid = String(p.id || "").replace(/'/g, "\\'");
  const row = (label, value, cls="", del="")=>`<div class="payout-calc-row ${cls}"><span>${label}${del}</span><b>${value}</b></div>`;
  const delBtn = (e)=>paid ? "" : ` <button class="payout-calc-del" onclick="removePayoutExtra(${tg},'${pid}','${String(e.id).replace(/'/g,"\\'")}')" title="Убрать">✕</button>`;
  const lines = [row("ЗП", fmtPay(Number(p.base_amount || 0)))];
  if(bonusOld > 0) lines.push(row("Бонус", "+" + fmtPay(bonusOld)));
  if(tigerBonus > 0) lines.push(row("Tiger Bonus", "+" + fmtPay(tigerBonus)));
  if(fixBonus > 0) lines.push(row("Бонус за закрепы", "+" + fmtPay(fixBonus)));
  extras.filter(e=>e.kind === "bonus").forEach(e=>lines.push(row(`Бонус (${escapeHtml(e.note)})`, "+" + fmtPay(e.amount), "", delBtn(e))));
  lines.push(row("Итого начислено", fmtPay(Number(p.accrued_amount || 0)), "is-sum"));
  if(commission > 0) lines.push(row(`Комиссия ${String(p.commission_pct).replace(".", ",")}%`, "−" + fmtPay(commission), "is-minus"));
  extras.filter(e=>e.kind === "deduction").forEach(e=>lines.push(row(`Вычет (${escapeHtml(e.note)})`, "−" + fmtPay(e.amount), "is-minus", delBtn(e))));
  lines.push(row("К выплате", fmtPay(Number(p.payable_amount ?? p.total_amount ?? 0)), "is-total"));
  return `<div class="payout-calc">${lines.join("")}</div>`;
}

function _payoutPersonSettingsHtml(op){
  const f = (S.payoutFlags || {})[op._uuid] || {};
  const pct = Number((S.payrollSettings || {}).commission_pct || 0);
  const req = String(f.payout_requisites || "").trim();
  const pctTxt = pct > 0 ? `${String(pct).replace(".", ",")}%` : "0%";
  return `<div class="payout-person-settings">
    <label class="payout-person-toggle">
      <input type="checkbox" ${f.no_commission ? "checked" : ""} onchange="savePayoutPersonFlag(${op.tg}, {no_commission: this.checked})">
      <span>Без комиссии <em>(комиссия агентства ${pctTxt})</em></span>
    </label>
    <button class="payout-person-req" onclick="showPayoutRequisitesSheet(${op.tg})">💳 ${req ? escapeHtml(req.split("\n")[0].slice(0, 40)) : "Реквизиты для выплаты"}</button>
  </div>`;
}

async function savePayoutPersonFlag(tg, data){
  const op = OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  try{
    const r = await PayrollApi.saveOperatorFlags(op._uuid, data);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Не удалось сохранить"); }
  }catch(_e){ toast("Не удалось сохранить"); }
  await showPayHistory(tg);
}

function showPayoutRequisitesSheet(tg){
  const op = OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const f = (S.payoutFlags || {})[op._uuid] || {};
  showSheet(`<h3>Реквизиты для выплаты: ${escapeHtml(operatorNameOnly(op))}</h3>
    <div style="font-size:12px;color:var(--hint);margin-bottom:8px">Попадут в конец сообщения «Отправить расчёт». Например: USDT TRC20: TAcd…</div>
    <textarea id="payout-req-input" rows="3" style="width:100%;box-sizing:border-box;border-radius:10px;padding:10px;background:var(--wa-40);color:var(--text);border:1px solid var(--wa-80);font-size:13px">${escapeHtml(f.payout_requisites || "")}</textarea>
    <button class="okbtn" style="margin-top:10px" onclick="savePayoutRequisites(${tg})">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function savePayoutRequisites(tg){
  const val = document.getElementById("payout-req-input")?.value || "";
  closeSheet();
  await savePayoutPersonFlag(tg, { payout_requisites: val });
}

function showPayoutExtraSheet(tg, payoutId, kind){
  const op = OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const isBonus = kind === "bonus";
  showSheet(`<h3>${isBonus ? "Добавить бонус" : "Добавить вычет"}: ${escapeHtml(operatorNameOnly(op))}</h3>
    <div style="font-size:12px;color:var(--hint);margin-bottom:8px">${isBonus ? "Бонус входит в сумму, с которой считается комиссия." : "Вычет списывается после комиссии и на неё не влияет."}</div>
    <div class="field"><label>Сумма, $</label><input id="payout-extra-amount" data-amount-expr inputmode="decimal" placeholder="50" style="width:100%"></div>
    <div class="field"><label>За что</label><input id="payout-extra-note" maxlength="120" placeholder="${isBonus ? "например, лучший день" : "например, долг Артуру"}" style="width:100%"></div>
    <button class="okbtn" onclick="savePayoutExtra(${tg},'${String(payoutId).replace(/'/g,"\\'")}','${kind}')">${isBonus ? "Добавить бонус" : "Добавить вычет"}</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
  setTimeout(()=>document.getElementById("payout-extra-amount")?.focus(), 50);
}

async function savePayoutExtra(tg, payoutId, kind){
  const op = OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const el = document.getElementById("payout-extra-amount");
  const amount = window.OfAmountExpr ? OfAmountExpr.read(el) : parseFloat(String(el?.value || "").replace(",", "."));
  const note = String(document.getElementById("payout-extra-note")?.value || "").trim();
  if(!(Number(amount) > 0)){ toast("Введите сумму"); return; }
  if(!note){ toast("Напишите, за что"); return; }
  try{
    const r = await PayrollApi.addPayoutExtra(op._uuid, payoutId, { kind, amount: Number(amount), note });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(d.error === "already_paid" ? "Уже выплачено" : "Не удалось сохранить"); return; }
  }catch(_e){ toast("Не удалось сохранить"); return; }
  closeSheet();
  toast(kind === "bonus" ? "Бонус добавлен" : "Вычет добавлен");
  if(typeof loadScreenData === "function") loadScreenData("salary", { force: true, keepStale: true }).catch(()=>{});
  await showPayHistory(tg);
}

async function removePayoutExtra(tg, payoutId, extraId){
  const op = OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  try{
    const r = await PayrollApi.removePayoutExtra(op._uuid, payoutId, extraId);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Не удалось убрать"); return; }
  }catch(_e){ toast("Не удалось убрать"); return; }
  if(typeof loadScreenData === "function") loadScreenData("salary", { force: true, keepStale: true }).catch(()=>{});
  await showPayHistory(tg);
}

// "Отправить расчёт": opens the private chat with the text already in the input field (t.me/<username>?text=),
// the text is also copied to the clipboard (for people without a username).
async function sendPayoutMessage(tg, payoutId){
  const op = OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  let d = {};
  try{
    const r = await PayrollApi.payoutMessage(op._uuid, payoutId);
    d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Не удалось собрать расчёт"); return; }
  }catch(_e){ toast("Не удалось собрать расчёт"); return; }
  S.payoutMessage = d;
  const user = String(d.username || "").replace(/^@/, "");
  showSheet(`<h3>Расчёт: ${escapeHtml(operatorNameOnly(op))}</h3>
    <pre class="payout-msg-preview">${escapeHtml(d.text || "")}</pre>
    ${user ? `<button class="okbtn" onclick="openPayoutMessageChat()">Открыть чат @${escapeHtml(user)}</button>` : `<div style="font-size:12px;color:var(--hint);margin:6px 0">У сотрудника нет username в Telegram: скопируйте и отправьте вручную.</div>`}
    <button class="sheetbtn" onclick="copyPayoutMessage()">Скопировать</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

function _copyText(text){
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(text); return true; }
  }catch(_e){}
  try{
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    return true;
  }catch(_e){ return false; }
}

function copyPayoutMessage(){
  const text = (S.payoutMessage || {}).text || "";
  toast(_copyText(text) ? "Скопировано" : "Не удалось скопировать");
}

function openPayoutMessageChat(){
  const d = S.payoutMessage || {};
  const user = String(d.username || "").replace(/^@/, "");
  if(!user) return copyPayoutMessage();
  _copyText(d.text || "");
  const url = `https://t.me/${encodeURIComponent(user)}?text=${encodeURIComponent(d.text || "")}`;
  const tgApp = window.Telegram && window.Telegram.WebApp;
  if(tgApp && typeof tgApp.openTelegramLink === "function" && tgApp.initData) tgApp.openTelegramLink(url);
  else window.open(url, "_blank");
}

// Owner: agency payroll settings (commission %, split a payment with other teams).
async function showPayrollSettingsSheet(){
  let s = S.payrollSettings || {};
  try{
    const r = await PayrollApi.settings();
    const d = await r.json().catch(()=>({}));
    if(r.ok && d.ok){ s = d; S.payrollSettings = d; }
  }catch(_e){}
  const can = !!s.can_edit;
  const bonusRules = can && typeof bonusRulesHtml === "function" ? await bonusRulesHtml() : "";
  showSheet(`<h3>Настройки выплат</h3>
    <div class="field"><label>Комиссия с выплаты, %</label>
      <input id="payroll-commission-pct" inputmode="decimal" value="${String(s.commission_pct ?? 0).replace(".", ",")}" ${can ? "" : "disabled"} style="width:100%"></div>
    ${bonusRules}
    ${can ? `<button class="okbtn" onclick="savePayrollSettings()">Сохранить</button>` : ""}
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

async function savePayrollSettings(){
  const pct = parseFloat(String(document.getElementById("payroll-commission-pct")?.value || "0").replace(",", "."));
  if(!(pct >= 0 && pct <= 50)){ toast("Комиссия от 0 до 50%"); return; }
  if(typeof saveBonusRules === "function" && !(await saveBonusRules())) return;
  try{
    const r = await PayrollApi.saveSettings({ commission_pct: pct });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Не удалось сохранить"); return; }
    S.payrollSettings = Object.assign({}, S.payrollSettings || {}, d);
  }catch(_e){ toast("Не удалось сохранить"); return; }
  closeSheet();
  toast("Сохранено");
  if(typeof loadScreenData === "function") loadScreenData("salary", { force: true, keepStale: true }).then(()=>renderSalary()).catch(()=>{});
}
window.toggleOpBonusFlag = toggleOpBonusFlag;
