// ═══════════════════════════════════════════════════════════════
// SALARY PAGE
// ═══════════════════════════════════════════════════════════════
function renderSalary(){
  const el=document.getElementById("page-salary");
  const t=S.salaryTab||"ops";
  const totalOwedOps=OPERATOR_PAYROLL.reduce((s,p)=>s+Number(p.total_amount||0),0);
  const totalOwedMods=MODEL_PAYROLL.reduce((s,m)=>s+Number(m.total_amount||0),0);
  const totalOwed=t==="ops"?totalOwedOps:totalOwedMods;

  const tabs=`<div class="tabs" style="margin-bottom:12px">
    <button class="tab ${t==="ops"?"active":""}" onclick="S.salaryTab='ops';renderSalary()">👤 Операторы</button>
    <button class="tab ${t==="mods"?"active":""}" onclick="S.salaryTab='mods';renderSalary()">⭐ Модели</button>
  </div>`;

  const header=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
    <div style="font-weight:700;font-size:17px">💵 Зарплаты</div>
    <button onclick="showPayrollSummary()" style="background:${totalOwed>0?"rgba(245,158,11,.14)":"rgba(255,255,255,.05)"};border:1px solid ${totalOwed>0?"rgba(245,158,11,.34)":"rgba(255,255,255,.08)"};color:${totalOwed>0?"var(--orange)":"var(--hint)"};border-radius:999px;padding:7px 10px;font-size:12px;font-weight:900;cursor:pointer;white-space:nowrap">К выплатам: ${fmtA(totalOwed)}</button>
  </div>`;

  let cards="";
  if(t==="ops"){
    cards=OPS.map(op=>{
      const pay = OPERATOR_PAYROLL.find(p=>String(p.operator_id)===String(op._uuid)) || {};
      const owedAmount=Number(pay.total_amount||0);
      const revenue=Number(pay.revenue_amount ?? 0);
      const pendingTotal=Number(pay.pending_payouts_total||0);
      const pendingCount=Number(pay.pending_payouts_count||0);
      return `<div class="salrow">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <div style="display:flex;align-items:center;gap:10px">
            ${opAva(op,32)}
            <div>
              <div style="font-weight:600;font-size:15px">${op.name}</div>
              <div style="font-size:11px;color:var(--hint);margin-top:2px">${pay.period_label||"Текущий период"} · внесено ${fmtA(revenue)}</div>
            </div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-bottom:10px">
          <div class="salcell" style="min-height:86px">
            <div class="v" style="color:var(--blue)">${fmtA(revenue)}</div>
            <div class="l">Доход за период</div>
          </div>
          <div class="salcell" style="min-height:86px">
            <div class="v" style="color:${owedAmount>0?"var(--orange)":"var(--green)"}">${fmtA(owedAmount)}</div>
            <div class="l">К выплате</div>
          </div>
        </div>
        <div class="salbtn-row">
          <button class="salbtn hist" onclick="showPayHistory(${op.tg})">К выплатам${pendingCount?` (${pendingCount})`:""}</button>
          <button class="salbtn hist" onclick="showOperatorModelPctSheet(${op.tg})">Проценты по моделям</button>
        </div>
        <div class="pay-status ${pendingTotal>0?"":"paid"}">${pendingTotal>0?`Ожидает выплаты: ${fmtA(pendingTotal)}`:"Нет ожидающих выплат"}</div>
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
      return `<div class="salrow">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <div style="display:flex;align-items:center;gap:10px">
            <div style="width:32px;height:32px;border-radius:50%;background:${modelColorByName(m.name)}25;border:2px solid ${modelColorByName(m.name)};display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0">⭐</div>
            <div>
              <div style="font-weight:600;font-size:15px">${m.name}</div>
              <div style="font-size:11px;color:var(--hint);margin-top:2px">${pay.period_label||"Текущий период"} · внесено ${fmtA(revenue)}</div>
            </div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px">
          <div class="salcell"><div class="v" style="color:var(--orange)">${Math.round(pct*100)}%</div><div class="l">Процент</div><button class="pct-edit-btn" onclick="showModelPctSheet('${String(m._uuid).replace(/'/g,"\\'")}')">Изменить</button></div>
          <div class="salcell"><div class="v" style="color:${owed>0?"var(--orange)":"var(--green)"}">${fmtA(owed)}</div><div class="l">Оплатить</div></div>
        </div>
        <div class="salbtn-row">
          <button class="salbtn hist" onclick="showModelPayHistory('${String(m._uuid).replace(/'/g,"\\'")}')">К выплатам${pendingCount?` (${pendingCount})`:""}</button>
        </div>
        <div class="pay-status ${pendingTotal>0?"":"paid"}">${pendingTotal>0?`Ожидает выплаты: ${fmtA(pendingTotal)}`:"Нет ожидающих выплат"}</div>
      </div>`;
    }).join("");
  }

  el.innerHTML=header+tabs+cards;
  schedulePersist();
}

function showPayrollSummary(){
  const t=S.salaryTab||"ops";
  const rows = t==="ops"
    ? OPERATOR_PAYROLL
        .map(p=>({
          name:p.operator_name||"Оператор",
          amount:Number(p.total_amount||0),
          revenue:Number(p.revenue_amount||0),
          periodLabel:p.period_label||"Текущий период",
        }))
        .filter(x=>x.amount>0)
        .sort((a,b)=>b.amount-a.amount)
    : MODEL_PAYROLL
        .map(p=>({
          name:p.model_name||"Модель",
          amount:Number(p.total_amount||0),
          percent:Number(p.payout_percent||0),
          revenue:Number(p.revenue_amount||0),
          periodLabel:p.period_label||"Текущий период",
        }))
        .filter(x=>x.amount>0)
        .sort((a,b)=>b.amount-a.amount);
  const total=rows.reduce((s,x)=>s+x.amount,0);
  const title=t==="ops"?"Операторы":"Модели";
  const list=rows.length
    ? rows.map(x=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 0;border-bottom:1px solid rgba(255,255,255,.06)">
        <div style="min-width:0">
          <div style="font-size:14px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(x.name)}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:2px">${escapeHtml(x.periodLabel||"Текущий период")}</div>
          ${t==="ops"
            ? `<div style="font-size:10px;color:var(--hint);margin-top:3px">Доход ${fmtA(x.revenue||0)} · расчет по процентам моделей</div>`
            : `<div style="font-size:10px;color:var(--hint);margin-top:3px">${Math.round(Number(x.percent||0)*100)}% от ${fmtA(x.revenue||0)}</div>`
          }
        </div>
        <div style="font-size:15px;font-weight:900;color:var(--orange);white-space:nowrap">${fmtA(x.amount)}</div>
      </div>`).join("")
    : `<div style="padding:18px 0;text-align:center;color:var(--hint);font-size:13px">Начислений за текущий период нет</div>`;
  showSheet(`
    <h3>К выплатам — ${title}</h3>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.22);border-radius:12px;padding:12px">
      <span style="font-size:12px;color:var(--hint);font-weight:800;text-transform:uppercase;letter-spacing:.4px">Текущий период</span>
      <span style="font-size:20px;font-weight:900;color:var(--orange)">${fmtA(total)}</span>
    </div>
    <div>${list}</div>
    <button class="sheetbtn" onclick="closeSheet()" style="margin-top:14px;background:rgba(255,255,255,.07)">Закрыть</button>
  `);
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
      return `<div style="background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px 11px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div>
            <div style="color:var(--text);font-size:13px;font-weight:900">${period}</div>
            <div style="color:var(--hint);font-size:10px;margin-top:3px">Внесено ${fmtA(p.revenue_amount||0)} · расчет по процентам моделей</div>
          </div>
          <div style="font-weight:900;color:${paid?"var(--green)":"var(--orange)"}">${fmtA(p.total_amount||0)}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
          <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Ожидает"}</span>
          <button onclick="markPaid(${tg},'${String(p.id||"").replace(/'/g,"\\'")}')" ${paid?"disabled":""} style="background:${paid?"rgba(74,222,128,.14)":"rgba(245,158,11,.18)"};border:1px solid ${paid?"rgba(74,222,128,.26)":"rgba(245,158,11,.34)"};color:${paid?"var(--green)":"var(--orange)"};font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:${paid?"default":"pointer"}">${paid?"Выплачено":"Выплатить"}</button>
        </div>
      </div>`;}).join("")
    : `<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  const pendingTotal=payouts.filter(p=>(p.status||"pending")==="pending").reduce((s,p)=>s+Number(p.total_amount||0),0);
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">К выплатам — ${op.name}</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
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
  </div>`, { fullscreen:true });
}

function markPaid(tg, payoutId=""){
  const op=OPS.find(o=>o.tg===tg);
  if(!op?._uuid) return;
  const pay=OPERATOR_PAYROLL.find(p=>String(p.operator_id)===String(op?._uuid))||{};
  const owedAmount=Number(pay.pending_payouts_total||0);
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
        <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Ожидает"}</span>
        <button onclick="markModelPaid('${String(modelId).replace(/'/g,"\\'")}','${String(p.id||"").replace(/'/g,"\\'")}')" ${paid?"disabled":""} style="background:${paid?"rgba(74,222,128,.14)":"rgba(245,158,11,.18)"};border:1px solid ${paid?"rgba(74,222,128,.26)":"rgba(245,158,11,.34)"};color:${paid?"var(--green)":"var(--orange)"};font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:${paid?"default":"pointer"}">${paid?"Выплачено":"Выплатить"}</button>
      </div>
    </div>`;
  }).join(""):`<div class="empty"><div class="empty-icon">📭</div><div>Выплат ещё не было</div></div>`;
  const pendingTotal=payouts.filter(p=>(p.status||"pending")==="pending").reduce((s,p)=>s+Number(p.total_amount||0),0);
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">К выплатам — ${model.name}</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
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
  </div>`, {fullscreen:true});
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
  showSheet(`<h3>Проценты по моделям — ${escapeHtml(op.name||"Оператор")}</h3>
    <div style="color:var(--hint);font-size:12px;margin-bottom:10px">Зарплата оператора считается только по этим процентам. Если у модели стоит 0%, доход по ней не попадает в выплату оператору.</div>
    <div>${rows || `<div class="empty">Активных моделей нет</div>`}</div>
    <button class="sheetbtn" onclick="saveOperatorModelPcts('${String(op._uuid).replace(/'/g,"\\'")}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`, {fullscreen:true});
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
