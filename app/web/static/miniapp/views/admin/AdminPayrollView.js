// ═══════════════════════════════════════════════════════════════
// SALARY PAGE
// ═══════════════════════════════════════════════════════════════
function renderSalary(){
  const el=document.getElementById("page-salary");
  const t=S.salaryTab||"ops";
  const currentOps=OPERATOR_PAYROLL.reduce((s,p)=>s+Number(p.accrued_base_amount ?? p.base_amount ?? p.total_amount ?? 0),0);
  const currentMods=MODEL_PAYROLL.reduce((s,m)=>s+Number(m.total_amount||0),0);
  const currentOpsRevenue=OPERATOR_PAYROLL.reduce((s,p)=>s+Number(p.revenue_amount||0),0);
  const currentModsRevenue=MODEL_PAYROLL.reduce((s,m)=>s+Number(m.revenue_amount||0),0);
  const previousOpsRevenue=OPERATOR_PAYROLL.reduce((s,p)=>s+Number(p.previous_period_revenue||0),0);
  const previousModsRevenue=MODEL_PAYROLL.reduce((s,m)=>s+Number(m.previous_period_revenue||0),0);
  const previousOps=OPERATOR_PAYROLL.reduce((s,p)=>s+Number(p.previous_period_total||0),0);
  const previousMods=MODEL_PAYROLL.reduce((s,m)=>s+Number(m.previous_period_total||0),0);
  const previousPendingOps=OPERATOR_PAYROLL.reduce((s,p)=>s+Number(p.previous_period_pending_count||0),0);
  const previousPendingMods=MODEL_PAYROLL.reduce((s,m)=>s+Number(m.previous_period_pending_count||0),0);
  const currentPeriodTotal=t==="mods"?currentMods:currentOps;
  const currentPeriodRevenue=t==="mods"?currentModsRevenue:currentOpsRevenue;
  const previousPeriodRevenue=t==="mods"?previousModsRevenue:previousOpsRevenue;
  const previousPeriodTotal=t==="mods"?previousMods:previousOps;
  const hasPreviousPending=(t==="mods"?previousPendingMods:previousPendingOps)>0;
  const currentPeriodLabel=(t==="mods"?MODEL_PAYROLL:OPERATOR_PAYROLL).find(p=>p.period_label)?.period_label || "";
  const previousPeriodLabel=(t==="mods"?MODEL_PAYROLL:OPERATOR_PAYROLL).find(p=>p.previous_period_label)?.previous_period_label || "";
  const shortPayrollPeriodLabel = (label) => (String(label||"").match(/\b\d{1,2}-\d{1,2}\b/) || [""])[0];

  const tabs=`<div class="tabs salary-tabs">
    <button class="tab ${t==="ops"?"active":""}" onclick="S.salaryTab='ops';renderSalary()">👤 Операторы</button>
    <button class="tab ${t==="mods"?"active":""}" onclick="S.salaryTab='mods';renderSalary()">⭐ Модели</button>
    <button class="tab ${t==="expenses"?"active":""}" onclick="S.salaryTab='expenses';renderSalary()">📤 Расходы</button>
  </div>`;

  const header=`<div class="salary-page-header">
    <div class="salary-page-title">💵 Зарплаты</div>
    <div class="salary-header-metrics" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px;align-items:stretch">
      <div class="salary-header-metric-pill" style="min-width:0">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <span class="salary-header-metric-label" style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.15">Прошлый период</span>
          ${previousPeriodLabel?`<span style="font-size:10px;font-weight:900;color:rgba(255,255,255,.62);line-height:1;white-space:nowrap">${escapeHtml(shortPayrollPeriodLabel(previousPeriodLabel))}</span>`:""}
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;line-height:1.15;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
          <span style="font-size:13px;font-weight:900;color:#39e991">+${fmtA(previousPeriodRevenue)}</span>
          <b class="salary-header-metric-value" style="font-size:13px;font-weight:900">ЗП -${fmtA(previousPeriodTotal)}</b>
        </div>
      </div>
      <div class="salary-header-metric-pill" style="min-width:0">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <span class="salary-header-metric-label" style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.15">За текущий период</span>
          ${currentPeriodLabel?`<span style="font-size:10px;font-weight:900;color:rgba(255,255,255,.62);line-height:1;white-space:nowrap">${escapeHtml(shortPayrollPeriodLabel(currentPeriodLabel))}</span>`:""}
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;line-height:1.15;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
          <span style="font-size:13px;font-weight:900;color:#39e991">+${fmtA(currentPeriodRevenue)}</span>
          <b class="salary-header-metric-value" style="font-size:13px;font-weight:900">ЗП -${fmtA(currentPeriodTotal)}</b>
        </div>
      </div>
      <button class="salary-summary-pill" onclick="showPayrollSummary()" style="min-width:74px;padding-left:10px;padding-right:10px">Касса${hasPreviousPending?`<span style="margin-left:6px;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(248,113,113,.22);border:1px solid rgba(248,113,113,.45);color:#ff8080;font-size:12px;line-height:1;font-weight:900">!</span>`:""}</button>
    </div>
  </div>`;

  if(t==="expenses"){

    el.innerHTML=`<div class="salary-page goal-cards-scope salary-page--expenses">${header}${tabs}<div class="salary-expenses-mount" id="salary-expenses-mount"><div class="small muted">Загрузка…</div></div></div>`;
    refreshSalaryExpensesTab();
    schedulePersist();
    return;
  }

  let cards="";
  if(t==="ops"){
    cards=OPS.map(op=>{
      const pay = OPERATOR_PAYROLL.find(p=>String(p.operator_id)===String(op._uuid)) || {};
      const revenue=Number(pay.revenue_amount ?? 0);
      const basePay=Number(
        pay.accrued_base_amount ?? pay.base_amount ?? pay.total_amount ?? 0
      );
      const baseTitle=revenue>0 && basePay<=0
        ? "Проверьте проценты по моделям — без % база не начисляется"
        : "Накоплено по % моделей за текущий период (0 после переноса в выплаты)";
      const pendingTotal=Number(pay.pending_payouts_total||0);
      const pendingCount=Number(pay.pending_payouts_count||0);
      return `<div class="goal-card-v3 salary-widget">
        <div class="salary-widget-head">
          <div class="goal-v3-head-main">
            ${opAva(op,28)}
            <div class="goal-v3-head-text">
              <div class="goal-v3-title team-name">${escapeHtml(op.name)}</div>
              <div class="small muted">${escapeHtml(pay.period_label||"Текущий период")} · внесено ${fmtA(revenue)}</div>
            </div>
          </div>
        </div>
        <div class="salary-metrics">
          <div class="salary-metric">
            <span class="salary-metric-label">За период</span>
            <b class="salary-metric-val blue" title="${baseTitle}">${fmtA(basePay)}</b>
          </div>
          <div class="salary-metric salary-metric--breakdown">
            ${payrollPeriodBreakdownMetricHtml(pay, op)}
          </div>
        </div>
        <div class="salary-footer">
          <div class="salary-actions">
            <button class="salary-action-btn" onclick="showPayHistory(${op.tg})">К выплатам${pendingCount?` (${pendingCount})`:""}</button>
            <button class="salary-action-btn" onclick="showOperatorModelPctSheet(${op.tg})">Проценты по моделям</button>
          </div>
          <span class="salary-status-badge ${pendingTotal>0?"pending":"paid"}">${pendingTotal>0?`Ожидает ${fmtA(pendingTotal)}`:"Нет ожидающих выплат"}</span>
        </div>
      </div>`;
    }).join("");
  } else {
    cards=MODELS.filter(m=>m.active).map(m=>{
      const pay=MODEL_PAYROLL.find(p=>String(p.model_id)===String(m._uuid)) || {};
      const revenue=Number(pay.revenue_amount||0);
      const pct=Number(pay.payout_percent||0);
      const owed=Number(pay.total_amount||0);
      const pendingTotal=Number(pay.pending_payouts_total||0);
      const pendingCount=Number(pay.pending_payouts_count||0);
      const modelColor=modelColorByName(m.name);
      return `<div class="goal-card-v3 salary-widget" style="--team-color:${modelColor}">
        <div class="salary-widget-head">
          <div class="goal-v3-head-main">
            <div class="avatar" style="width:28px;height:28px;font-size:13px;background:${modelColor}25;border:2px solid ${modelColor};box-shadow:none">⭐</div>
            <div class="goal-v3-head-text">
              <div class="goal-v3-title team-name">${escapeHtml(m.name)}</div>
              <div class="small muted">${escapeHtml(pay.period_label||"Текущий период")} · внесено ${fmtA(revenue)}</div>
              <div class="small muted" style="margin-top:2px">станд. ${fmtA(pay.period_standard_earned??0)} · рекв. ${fmtA(pay.period_alt_earned??0)} · KPI ${pay.period_kpi_count??0}</div>
            </div>
          </div>
        </div>
        <div class="salary-metrics">
          <div class="salary-metric salary-metric--with-btn">
            <div class="salary-metric-main">
              <span class="salary-metric-label">Процент</span>
              <b class="salary-metric-val orange">${Math.round(pct*100)}%</b>
            </div>
            <button class="salary-pct-btn" onclick="showModelPctSheet('${String(m._uuid).replace(/'/g,"\\'")}')">Изм.</button>
          </div>
          <div class="salary-metric">
            <span class="salary-metric-label">К выплате</span>
            <b class="salary-metric-val ${owed>0?"orange":"green"}">${fmtA(owed)}</b>
          </div>
        </div>
        <div class="salary-footer">
          <div class="salary-actions">
            <button class="salary-action-btn" onclick="showModelPayHistory('${String(m._uuid).replace(/'/g,"\\'")}')">К выплатам${pendingCount?` (${pendingCount})`:""}</button>
          </div>
          <span class="salary-status-badge ${pendingTotal>0?"pending":"paid"}">${pendingTotal>0?`Ожидает ${fmtA(pendingTotal)}`:"Нет ожидающих выплат"}</span>
        </div>
      </div>`;
    }).join("");
  }

  el.innerHTML=`<div class="salary-page goal-cards-scope">${header}${tabs}<div class="salary-list">${cards}</div></div>`;
  schedulePersist();
}

async function refreshSalaryExpensesTab(offset=null){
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
  const key=S.bulkPayrollPeriodKey||"";
  return (d.groups||[]).find(g=>g.period_key===key)||null;
}

async function loadBulkPayrollData(){
  if(!window.PayrollApi?.bulkSummary){
    throw new Error("payroll_api_outdated");
  }
  const kind=bulkPayrollKind();
  const r=await PayrollApi.bulkSummary(kind);
  const d=await r.json().catch(()=>({}));
  if(r.status===404) throw new Error("bulk_endpoint_missing");
  if(r.status===403) throw new Error(d.error||"forbidden");
  if(!r.ok||!d.ok) throw new Error(d.error||"bulk_load_failed");
  S.bulkPayrollData=d;
  return d;
}

function bulkPayrollErrorMessage(err){
  const code=String(err?.message||err||"");
  if(code==="payroll_api_outdated"||code==="bulk_endpoint_missing"){
    return "Обновите страницу (Ctrl+F5) — нужна новая версия приложения";
  }
  if(code==="unauthorized") return "Сессия истекла — перезайдите в мини-приложение";
  if(code.includes("can_manage_payroll")||code==="forbidden"){
    return "Нет доступа к зарплатам";
  }
  if(code==="bulk_internal_error") return "Ошибка сервера при загрузке выплат";
  return "Не удалось загрузить выплаты";
}

function renderBulkPayrollGroupsHtml(d){
  const groups=d.groups||[];
  const early=d.early_candidates||[];
  const total=Number(d.total_pending||0);
  const pickMode=!!S.bulkEarlyPickMode;
  const pickMap=getBulkEarlyPickMap();
  const list=groups.length?groups.map(g=>{
    const selCount=(g.items||[]).filter(i=>!!getBulkSelectedMap()[String(i.payout_id||"")]).length;
    const batchMeta=groupEarlyBatchMeta(g);
    const earlyTag=batchMeta?`<span class="payroll-bulk-period-tag">Досрочно</span>`:"";
    return `<div class="payroll-bulk-period-row">
      <button type="button" class="payroll-bulk-period" onclick="openBulkPayrollPeriod('${String(g.period_key||"").replace(/'/g,"\\'")}')">
        <div class="payroll-bulk-period-main">
          <div class="payroll-bulk-period-label">${escapeHtml(g.period_label||"Период")}${earlyTag}</div>
          <div class="payroll-bulk-period-meta">${g.pending_count||0} получателей${selCount?` · выбрано ${selCount}`:""}</div>
        </div>
        <div class="payroll-bulk-period-amt">${fmtA(g.pending_total||0)}</div>
      </button>
      ${batchMeta?renderBulkCancelBatchBtn(batchMeta.batchId):""}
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
    ${early.map(e=>{
      const eid=String(e.entity_id||"");
      const checked=!!pickMap[eid];
      const checkCell=pickMode
        ? `<input type="checkbox" class="payroll-bulk-early-check" ${checked?"checked":""} onchange="toggleBulkEarlyPick('${eid.replace(/'/g,"\\'")}')">`
        : `<span class="payroll-bulk-early-check-spacer" aria-hidden="true"></span>`;
      return `<div class="payroll-bulk-early-row ${pickMode?"with-check":""}">
        ${checkCell}
        <div class="payroll-bulk-early-name">${escapeHtml(e.entity_name||"")}</div>
        <div class="payroll-bulk-early-amt">${fmtA(e.total_amount||0)}</div>
      </div>`;
    }).join("")}
  </div>`:"";
  return `<div class="payroll-bulk-total">
    <span>Ожидает выплаты</span>
    <b>${fmtA(total)}</b>
  </div>${list}${earlyBlock}`;
}

function renderBulkPayrollPeriodHtml(d, group){
  const kind=bulkPayrollKind();
  const rows=(group.items||[]).map(item=>{
    const pid=String(item.payout_id||"");
    const checked=!!getBulkSelectedMap()[pid];
    const bonusBtn=kind==="operators"&&!item.is_adjustment
      ? `<button type="button" class="payroll-bulk-mini-btn blue" onclick="event.stopPropagation();showAssignBonusFromBulk('${String(item.entity_id||"").replace(/'/g,"\\'")}','${pid.replace(/'/g,"\\'")}',${Number(item.base_amount||0)},${Number(item.bonus_amount||0)})">Бонус</button>`
      : "";
    const tags=[];
    if(item.is_early) tags.push("Досрочно");
    if(item.is_adjustment) tags.push("Доначисление");
    return `<label class="payroll-bulk-row ${checked?"selected":""}">
      <input type="checkbox" ${checked?"checked":""} onchange="toggleBulkPayoutSelect('${pid.replace(/'/g,"\\'")}')">
      <div class="payroll-bulk-row-body">
        <div class="payroll-bulk-row-top">
          <div class="payroll-bulk-row-name">${escapeHtml(item.entity_name||"")}</div>
          <div class="payroll-bulk-row-amt">${fmtA(item.total_amount||0)}</div>
        </div>
        <div class="payroll-bulk-row-sub">Доход ${fmtA(item.revenue_amount||0)} · база ${fmtA(item.base_amount||0)}${Number(item.bonus_amount||0)>0?` · бонус ${fmtA(item.bonus_amount)}`:""}</div>
        ${tags.length?`<div class="payroll-bulk-row-tags">${tags.map(t=>`<span>${t}</span>`).join("")}</div>`:""}
      </div>
      ${bonusBtn}
    </label>`;
  }).join("");
  const batchMeta=bulkPeriodEarlyBatchMeta(group);
  const cancelBtn=batchMeta?renderBulkCancelBatchBtn(batchMeta.batchId,"Расформировать группу"):"";
  return `<button type="button" class="payroll-bulk-back" onclick="S.bulkPayrollView='groups';renderBulkPayrollSheet()">← Все периоды</button>
    <div class="payroll-bulk-period-head payroll-bulk-period-head--with-action">
      <div>
        <div class="payroll-bulk-period-label">${escapeHtml(group.period_label||"")}</div>
        <div class="payroll-bulk-period-meta">${group.pending_count||0} · ${fmtA(group.pending_total||0)}</div>
      </div>
      ${cancelBtn}
    </div>
    <div class="payroll-bulk-row-actions">
      <button type="button" class="payroll-bulk-link" onclick="selectAllBulkInPeriod(true)">Выбрать всех</button>
      <button type="button" class="payroll-bulk-link" onclick="selectAllBulkInPeriod(false)">Снять выбор</button>
    </div>
    <div class="payroll-bulk-rows">${rows||`<div class="payroll-bulk-empty">В этом периоде нет ожидающих выплат</div>`}</div>`;
}

function renderBulkPayrollFooter(){
  const view=S.bulkPayrollView||"groups";
  if(view==="groups" && S.bulkEarlyPickMode){
    const meta=getBulkEarlyPickMeta();
    const disabled=meta.count<=0?"disabled":"";
    return `<div class="payroll-bulk-footer">
      <div class="payroll-bulk-footer-meta">
        <span>К фиксации: <b>${meta.count}</b></span>
        <span>Сумма: <b class="orange">${fmtA(meta.total)}</b></span>
      </div>
      <button type="button" class="sheetbtn" ${disabled} onclick="executeBulkMaterializeEarlyBatch()">Зафиксировать выбранных (${meta.count})</button>
    </div>`;
  }
  if(view!=="period") return "";
  const meta=getBulkSelectedMeta();
  const disabled=meta.count<=0?"disabled":"";
  return `<div class="payroll-bulk-footer">
    <div class="payroll-bulk-footer-meta">
      <span>Выбрано: <b>${meta.count}</b></span>
      <span>К выплате: <b class="orange">${fmtA(meta.total)}</b></span>
    </div>
    <button type="button" class="sheetbtn" ${disabled} onclick="confirmBulkPaySelected()">Выплатить выбранным</button>
  </div>`;
}

function renderBulkPayrollSheet(){
  const d=S.bulkPayrollData;
  if(!d||!d.ok) return;
  S.bulkPayrollSheetOpen=true;
  const view=S.bulkPayrollView||"groups";
  const body=view==="period"&&S.bulkPayrollPeriodKey
    ? renderBulkPayrollPeriodHtml(d, bulkPayrollActiveGroup()||{items:[]})
    : renderBulkPayrollGroupsHtml(d);
  showSheet(`<div class="payroll-bulk-sheet">
    <h3>Касса — ${bulkPayrollTitle()}</h3>
    <div class="payroll-bulk-body">${body}</div>
    ${renderBulkPayrollFooter()}
    <button class="sheetbtn cancel" onclick="closeBulkPayrollSheet()" style="margin-top:8px">Закрыть</button>
  </div>`);
}

function closeBulkPayrollSheet(){
  S.bulkPayrollSheetOpen=false;
  closeSheet();
}

async function refreshBulkPayrollAfterChange(){
  if(!S.bulkPayrollSheetOpen) return;
  try{
    await loadBulkPayrollData();
    renderBulkPayrollSheet();
  }catch(_e){}
}

async function showPayrollSummary(){
  S.bulkPayrollView="groups";
  S.bulkPayrollPeriodKey="";
  S.bulkEarlyPickMode=false;
  S.bulkEarlyPickSelected={};
  if(!S.bulkPayrollSelected) S.bulkPayrollSelected={};
  try{
    await loadBulkPayrollData();
    renderBulkPayrollSheet();
  }catch(e){
    toast(bulkPayrollErrorMessage(e));
  }
}

function openBulkPayrollPeriod(periodKey){
  S.bulkPayrollView="period";
  S.bulkPayrollPeriodKey=periodKey||"";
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
    await loadPayroll();
    await loadBulkPayrollData();
    const periodKey=d.period_key||S.bulkPayrollData?.current_period?.period_key||"";
    if(periodKey) openBulkPayrollPeriod(periodKey);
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
      toast(d.error==="batch_has_paid_rows"?"Группа частично оплачена — отмена невозможна":"Не удалось отменить группу");
      return;
    }
    toast("Группа отменена");
    S.bulkPayrollSelected={};
    S.bulkPayrollView="groups";
    S.bulkPayrollPeriodKey="";
    await loadPayroll();
    await loadBulkPayrollData();
    renderBulkPayrollSheet();
  }catch(_e){
    toast("Ошибка при отмене группы");
  }
}

function showAssignBonusFromBulk(entityId, payoutId, baseAmount=0, currentBonus=0){
  const op=OPS.find(o=>String(o._uuid)===String(entityId));
  if(!op?.tg){ toast("Оператор не найден"); return; }
  S.bulkPayrollBonusReturn=true;
  showAssignBonusSheet(op.tg, payoutId, baseAmount, currentBonus);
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
        await loadPayroll();
        await refreshBulkPayrollAfterChange();
        renderSalary();
      }
      return;
    }
    S.bulkPayrollSelected={};
    await loadPayroll();
    toast(`Выплачено: ${d.paid_count||0}`);
    await refreshBulkPayrollAfterChange();
    renderSalary();
    if(S.bulkPayrollSheetOpen) renderBulkPayrollSheet();
  }catch(_e){
    toast("Ошибка массовой выплаты");
  }
}

async function showPayHistory(tg){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  let payouts=[];
  try{
    const r=await PayrollApi.operatorHistory(op._uuid);
    const d=await r.json().catch(()=>({}));
    if(r.ok && d.ok) payouts=d.payouts||[];
  }catch(e){}
  const filter=S.payoutFilter||"pending";
  const visible=payouts.filter(p=>filter==="all" || (p.status||"pending")===filter);
  const rows = payouts.length
    ? visible.map(p=>{
      const paid=(p.status||"pending")==="paid";
      const period=p.period_label || `${p.period_from?new Date(p.period_from).toLocaleDateString("ru-RU"):"—"} — ${p.period_to?new Date(p.period_to).toLocaleDateString("ru-RU"):"—"}`;
      const baseAmt=Number(p.base_amount ?? p.total_amount ?? 0);
      const bonusAmt=Number(p.bonus_amount||0);
      const totalAmt=Number(p.total_amount||0);
      const bonusHint=bonusAmt>0?` · бонус ${fmtA(bonusAmt)}`:"";
      const br=payoutPeriodIncomeBreakdown(op._uuid, p.period_from, p.period_to);
      const typeLines=`<div style="font-size:10px;color:var(--hint);margin-top:4px;line-height:1.45">OnlyFans ${fmtA(br.standard)} · Crypto ${fmtA(br.alt)} · KPI ${br.kpi}</div>`;
      return `<div style="background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px 11px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div>
            <div style="color:var(--text);font-size:13px;font-weight:900">${period}</div>
            <div style="color:var(--hint);font-size:10px;margin-top:3px">Внесено ${fmtA(p.revenue_amount||0)} · база ${fmtA(baseAmt)}${bonusHint}</div>
            ${typeLines}
          </div>
          <div style="font-weight:900;color:${paid?"var(--green)":"var(--orange)"}">${fmtA(totalAmt)}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap">
          <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Ожидает"}${p.is_early?" · Досрочно":""}</span>
          <div style="display:flex;gap:6px;margin-left:auto">
            ${paid?"":`<button onclick="showAssignBonusSheet(${tg},'${String(p.id||"").replace(/'/g,"\\'")}',${baseAmt},${bonusAmt})" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.3);color:var(--blue);font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:pointer">Назначить бонус</button>`}
            <button onclick="markPaid(${tg},'${String(p.id||"").replace(/'/g,"\\'")}',${totalAmt})" ${paid?"disabled":""} style="background:${paid?"rgba(74,222,128,.14)":"rgba(245,158,11,.18)"};border:1px solid ${paid?"rgba(74,222,128,.26)":"rgba(245,158,11,.34)"};color:${paid?"var(--green)":"var(--orange)"};font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:${paid?"default":"pointer"}">${paid?"Выплачено":"Выплатить"}</button>
          </div>
        </div>
      </div>`;}).join("")
    : `<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  const pendingTotal=payouts.filter(p=>(p.status||"pending")==="pending").reduce((s,p)=>s+Number(p.total_amount||0),0);
  openJournalSubpage(`pay-history-op-${tg}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">К выплатам — ${op.name}</div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        ${[["pending","Ожидает"],["paid","Выплачено"],["all","Все"]].map(([id,label])=>`<button onclick="S.payoutFilter='${id}';showPayHistory(${tg})" style="flex:1;background:${filter===id?"rgba(245,158,11,.18)":"rgba(255,255,255,.05)"};border:1px solid ${filter===id?"rgba(245,158,11,.38)":"rgba(255,255,255,.09)"};color:${filter===id?"var(--orange)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
      </div>
      <div style="padding-top:2px;display:flex;justify-content:space-between">
        <span style="color:var(--hint);font-size:13px">Ожидает:</span>
        <span style="font-weight:700;color:var(--orange)">${fmtA(pendingTotal)}</span>
      </div>
    </div>
    <div class="journal-list">${visible.length?rows:`<div class="empty"><div class="empty-icon">📭</div><div>По фильтру записей нет</div></div>`}</div>
  </div>`);
}

function markPaid(tg, payoutId="", payAmount=0){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const pay=OPERATOR_PAYROLL.find(p=>String(p.operator_id)===String(op?._uuid))||{};
  const owedAmount=Number(payAmount||pay.pending_payouts_total||0);
  if(owedAmount<=0){ toast("Уже выплачено"); return; }
  showSheet(`<h3>Подтвердить выплату</h3>
    <div style="text-align:center;padding:16px 0">
      <div style="font-size:36px;margin-bottom:8px">💸</div>
      <div style="font-size:24px;font-weight:800;color:var(--green)">${fmtA(owedAmount)}</div>
      <div style="color:var(--hint);font-size:13px;margin-top:4px">${op.name}</div>
    </div>
    <button class="sheetbtn" onclick="confirmPay(${tg},'${String(payoutId).replace(/'/g,"\\'")}')">✓ Подтвердить выплату</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function showAssignBonusSheet(tg, payoutId, baseAmount=0, currentBonus=0){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid || !payoutId) return;
  const base=Number(baseAmount||0);
  const mode=S.bonusAssignMode||"percent";
  const rawVal=Number(S.bonusAssignValue ?? (currentBonus>0 && base>0 ? Math.round((currentBonus/base)*100) : 5));
  const bonusPreview=mode==="percent" ? base*(rawVal/100) : rawVal;
  const totalPreview=base+bonusPreview;
  showSheet(`<h3>Назначить бонус — ${escapeHtml(op.name||"Оператор")}</h3>
    <div style="display:flex;gap:6px;margin-bottom:12px">
      <button onclick="S.bonusAssignMode='percent';showAssignBonusSheet(${tg},'${String(payoutId).replace(/'/g,"\\'")}',${base},${currentBonus})" style="flex:1;background:${mode==="percent"?"rgba(37,99,235,.18)":"rgba(255,255,255,.05)"};border:1px solid ${mode==="percent"?"rgba(37,99,235,.34)":"rgba(255,255,255,.1)"};color:${mode==="percent"?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:9px;border-radius:10px;cursor:pointer">% от базы</button>
      <button onclick="S.bonusAssignMode='fixed';showAssignBonusSheet(${tg},'${String(payoutId).replace(/'/g,"\\'")}',${base},${currentBonus})" style="flex:1;background:${mode==="fixed"?"rgba(37,99,235,.18)":"rgba(255,255,255,.05)"};border:1px solid ${mode==="fixed"?"rgba(37,99,235,.34)":"rgba(255,255,255,.1)"};color:${mode==="fixed"?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:9px;border-radius:10px;cursor:pointer">Сумма</button>
    </div>
    <div class="field">
      <label>${mode==="percent"?"Процент (0–100)":"Сумма бонуса ($)"}</label>
      <input id="bonus-assign-input" type="number" min="0" ${mode==="percent"?"max=\"100\" step=\"1\"":"step=\"0.01\""} value="${rawVal}" oninput="S.bonusAssignValue=parseFloat(this.value)||0;updateBonusPreview(${base})">
    </div>
    <div id="bonus-preview-box" style="background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.22);border-radius:12px;padding:12px;margin:12px 0;font-size:13px">
      <div>База: <b>${fmtA(base)}</b></div>
      <div>Бонус: <b id="bonus-preview-bonus">${fmtA(bonusPreview)}</b></div>
      <div style="margin-top:6px;font-weight:900;color:var(--orange)">Итого к выплате: <span id="bonus-preview-total">${fmtA(totalPreview)}</span></div>
    </div>
    <button class="sheetbtn" onclick="savePayoutBonus(${tg},'${String(payoutId).replace(/'/g,"\\'")}',${base})">Сохранить бонус</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function updateBonusPreview(base){
  const mode=S.bonusAssignMode||"percent";
  const raw=parseFloat(document.getElementById("bonus-assign-input")?.value||"0")||0;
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
  const raw=parseFloat(document.getElementById("bonus-assign-input")?.value||"0");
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
      await loadPayroll();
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
    await loadOperatorPayroll();
    closeSheet();
    pushNotif(`Выплата ${op.name} подтверждена ✓`, "success", "💸");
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
    const period=p.period_label || `${p.period_from?new Date(p.period_from).toLocaleDateString("ru-RU"):"—"} — ${p.period_to?new Date(p.period_to).toLocaleDateString("ru-RU"):"—"}`;
    return `<div style="background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px 11px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
        <div>
          <div style="color:var(--text);font-size:13px;font-weight:900">${period}</div>
          <div style="color:var(--hint);font-size:10px;margin-top:3px">${Math.round(Number(p.payout_percent||0)*100)}% от ${fmtA(p.revenue_amount||0)}</div>
        </div>
        <div style="font-weight:900;color:${paid?"var(--green)":"var(--orange)"}">${fmtA(p.total_amount||0)}</div>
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
        <div style="font-size:14px;font-weight:900">К выплатам — ${model.name}</div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        ${[["pending","Ожидает"],["paid","Выплачено"],["all","Все"]].map(([id,label])=>`<button onclick="S.payoutFilter='${id}';showModelPayHistory('${String(modelId).replace(/'/g,"\\'")}')" style="flex:1;background:${filter===id?"rgba(245,158,11,.18)":"rgba(255,255,255,.05)"};border:1px solid ${filter===id?"rgba(245,158,11,.38)":"rgba(255,255,255,.09)"};color:${filter===id?"var(--orange)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
      </div>
      <div style="padding-top:2px;display:flex;justify-content:space-between">
        <span style="color:var(--hint);font-size:13px">Ожидает:</span>
        <span style="font-weight:700;color:var(--orange)">${fmtA(pendingTotal)}</span>
      </div>
    </div>
    <div class="journal-list">${visible.length?rows:`<div class="empty"><div class="empty-icon">📭</div><div>По фильтру записей нет</div></div>`}</div>
  </div>`);
}

function markModelPaid(modelId, payoutId=""){
  const model=MODELS.find(m=>String(m._uuid)===String(modelId));
  const pay=MODEL_PAYROLL.find(p=>String(p.model_id)===String(modelId))||{};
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
    await loadModelPayroll();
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
  const pay=MODEL_PAYROLL.find(p=>String(p.model_id)===String(modelId))||{};
  if(!model) return;
  const cur=Math.round(Number(pay.payout_percent||0)*100);
  showSheet(`<h3>Процент модели — ${model.name}</h3>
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
  const rows=MODELS.filter(m=>m.active).map(m=>{
    const s=settings.find(x=>String(x.model_id)===String(m._uuid))||{};
    const cur=Math.round(Number(s.payout_percent ?? 0)*100);
    return `<div style="display:grid;grid-template-columns:minmax(0,1fr) 96px;gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)">
      <div style="font-weight:900;min-width:0;overflow:hidden;text-overflow:ellipsis">${escapeHtml(m.name||"Модель")}</div>
      <input id="op-model-pct-${m._uuid}" type="number" min="0" max="100" step="1" value="${cur}" style="width:100%;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:9px;color:var(--text);padding:8px">
    </div>`;
  }).join("");
  openJournalSubpage(`op-model-pcts-${op._uuid}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">Проценты по моделям — ${escapeHtml(op.name||"Оператор")}</div>
      <div style="font-size:11px;color:var(--hint);margin-top:6px">Зарплата оператора считается только по этим процентам. 0% — доход по модели не попадает в выплату.</div>
    </div>
    <div class="journal-list">${rows || `<div class="empty">Активных моделей нет</div>`}</div>
    <div class="journal-footer">
      <button class="sheetbtn" onclick="saveOperatorModelPcts('${String(op._uuid).replace(/'/g,"\\'")}')">Сохранить</button>
    </div>
  </div>`);
}

async function saveOperatorModelPct(operatorId, modelId){
  const input=document.getElementById(`op-model-pct-${modelId}`);
  const pct=parseFloat(input?.value||"");
  if(isNaN(pct) || pct<0 || pct>100){ toast("Некорректный процент"); return; }
  try{
    const r=await PayrollApi.updateOperatorModel(operatorId, modelId, {payout_percent:pct/100});
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Процент не сохранён"); return; }
    await loadOperatorPayroll();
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
    for(const [modelId, pct] of updates){
      const r=await PayrollApi.updateOperatorModel(operatorId, modelId, {payout_percent:pct/100});
      const d=await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){
        toast("Проценты не сохранены");
        return;
      }
    }
    await loadOperatorPayroll();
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
    await loadModelPayroll();
    closeSheet();
    toast(`Процент модели: ${pct}% ✓`);
    renderSalary();
  }catch(e){
    toast("Ошибка соединения при сохранении процента");
  }
}

// ═══════════════════════════════════════════════════════════════
