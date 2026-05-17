// ═══════════════════════════════════════════════════════════════
// INCOME PAGE (operator view)
// ═══════════════════════════════════════════════════════════════
function renderIncome(){
  const el=document.getElementById("page-income");
  renderIncomeForm(el);
  schedulePersist();
}

const SUBTYPES = {
  standard: [],
  kpi: [
    {id:"custom100",  label:"Кастом $100+",        icon:"🎨"},
    {id:"story150",   label:"История $150+",       icon:"📚"},
    {id:"rn",         label:"RN",                  icon:"💬"},
    {id:"ppv40",      label:"PPV $40+",            icon:"🔒"},
    {id:"ladder",     label:"Лестница",            icon:"📈"},
    {id:"game",       label:"Игра/Лотерея",        icon:"🎲"},
  ],
  alt: [
    {id:"crypto", label:"Крипта",       icon:"🪙"},
    {id:"paypal", label:"PayPal",       icon:"P"},
    {id:"card",   label:"Карта",        icon:"💳"},
  ],
  crypto: [
    {id:"usdt_trc20", label:"USDT TRC 20", icon:"₮"},
    {id:"usdc_erc20", label:"USDC Ethereum erc 20", icon:"◉"},
    {id:"bitcoin",    label:"Bitcoin", icon:"₿"},
    {id:"ethereum",   label:"Ethereum", icon:"Ξ"},
    {id:"solana",     label:"Solana", icon:"◎"},
  ],
};

function renderShiftBanner(){
  if(S.shiftClosePending){
    return `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.24)">
      <span style="font-size:22px">⏳</span>
      <div style="flex:1"><div style="font-size:13px;font-weight:700;color:#fbbf24">Закрытие смены на проверке</div>
      <div style="font-size:11px;color:var(--hint);margin-top:2px">Новую смену можно открыть после подтверждения админа</div></div>
      <button onclick="toast('Ожидается подтверждение админа')" style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.28);color:#fbbf24;font-size:12px;font-weight:700;padding:8px 14px;border-radius:10px;cursor:pointer">Ожидание</button>
    </div>`;
  }
  if(!S.shiftStart){
    return `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;padding:12px 14px">
      <span style="font-size:22px">🕒</span>
      <div style="flex:1"><div style="font-size:13px;font-weight:600">Смена не начата</div>
      <div style="font-size:11px;color:var(--hint);margin-top:2px">Отметьте старт, чтобы считалось время онлайн</div></div>
      <button onclick="toggleShift()" style="background:rgba(74,222,128,.15);border:1px solid rgba(74,222,128,.35);color:var(--green);font-size:12px;font-weight:700;padding:8px 14px;border-radius:10px;cursor:pointer">Начать смену</button>
    </div>`;
  }
  const ms=Date.now()-S.shiftStart;
  const h=Math.floor(ms/3600000), m=Math.floor((ms%3600000)/60000);
  return `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(74,222,128,.07);border:1px solid rgba(74,222,128,.2)">
    <span class="online-dot"></span>
    <div style="flex:1"><div style="font-size:13px;font-weight:600;color:var(--green)">Смена идёт</div>
    <div style="font-size:11px;color:var(--hint);margin-top:2px">${h}ч ${m<10?"0"+m:m}м · старт в ${new Date(S.shiftStart).toTimeString().slice(0,5)}</div></div>
    <button onclick="toggleShift()" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.3);color:var(--red);font-size:12px;font-weight:700;padding:8px 14px;border-radius:10px;cursor:pointer">Закончить</button>
  </div>`;
}

function toggleShift(){
  if(!S.shiftStart){
    showSheet(`<h3>Подтвердить открытие смены</h3>
      <div style="text-align:center;padding:10px 0 18px">
        <div style="font-size:34px;margin-bottom:8px">🟢</div>
        <div style="font-size:15px;font-weight:700">Открыть смену сейчас?</div>
        <div style="font-size:12px;color:var(--hint);margin-top:6px">После подтверждения начнётся учёт времени онлайн</div>
      </div>
      <button class="sheetbtn" onclick="confirmShiftOpen()">Подтвердить</button>
      <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
  } else {
    S.shiftCloseNotice=null;
    S.shiftCloseDone=false;
    renderShiftCloseSheet();
  }
}

function renderShiftCloseSheet(review=null){
  const closingNow = !!S.shiftCloseLoading;
  const done = !!S.shiftCloseDone;
  const busyHtml = closingNow
    ? `<div style="background:rgba(59,130,246,.1);border:1px solid rgba(59,130,246,.24);color:var(--blue);border-radius:12px;padding:9px 10px;margin-bottom:10px;font-size:12px;font-weight:800;text-align:center">Закрываю смену...</div>`
    : "";
  const notice = S.shiftCloseNotice || null;
  const noticeHtml = notice
    ? `<div style="background:${notice.type==="error"?"rgba(248,113,113,.1)":notice.type==="success"?"rgba(74,222,128,.1)":"rgba(59,130,246,.1)"};border:1px solid ${notice.type==="error"?"rgba(248,113,113,.28)":notice.type==="success"?"rgba(74,222,128,.28)":"rgba(59,130,246,.24)"};color:${notice.type==="error"?"var(--red)":notice.type==="success"?"var(--green)":"var(--blue)"};border-radius:12px;padding:9px 10px;margin-bottom:10px;font-size:12px;font-weight:800;text-align:center">${notice.text}</div>`
    : "";
  const btn = "padding:9px 12px;font-size:13px;border-radius:10px;margin-top:6px;box-shadow:none";
  const disabledAttr = closingNow ? "disabled" : "";
  const disabledStyle = closingNow ? "opacity:.55;pointer-events:none;cursor:default;" : "";
  const footerBtns = done
    ? `<button class="sheetbtn" onclick="closeSheet();renderIncome()" style="${btn}">Закрыть</button>`
    : `<button class="sheetbtn" onclick="confirmShiftClose()" ${disabledAttr} style="${btn};${disabledStyle}">${closingNow?"Закрываю...":"Закрыть смену"}</button>
       <button class="sheetbtn cancel" onclick="closeSheet()" ${closingNow?"disabled":""} style="${btn};${disabledStyle}">Отмена</button>`;
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="font-size:15px;font-weight:800">Закрытие смены</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:none;color:var(--text);font-size:18px;width:28px;height:28px;border-radius:8px;cursor:pointer;line-height:1;padding:0">Ч</button>
      </div>
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Стандартные оплаты сверяются по скринам при внесении дохода. Закрытие смены только фиксирует время.</div>
    </div>
    <div class="journal-list">
      ${busyHtml}
      ${noticeHtml}
      <div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px 12px;text-align:center">
        <div style="font-size:32px;margin-bottom:8px">🔴</div>
        <div style="font-size:14px;font-weight:800">Завершить текущую смену?</div>
        <div style="font-size:12px;color:var(--hint);margin-top:5px">После подтверждения можно будет открыть новую смену.</div>
      </div>
    </div>
    <div style="flex-shrink:0;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.06)">
      ${footerBtns}
    </div>
  </div>`, {fullscreen:true});
}

async function confirmShiftOpen(){
  try{
    const r = await ShiftApi.openSession();
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      if(d.error==="shift_close_pending_admin"){
        S.shiftClosePending = d.pending_close || true;
        toast("Нельзя открыть смену: предыдущее закрытие ждёт админа");
        closeSheet();
        renderIncome();
        return;
      }
      toast("Ошибка: "+(d.error||"не удалось начать смену")); return;
    }
    S.shiftStart = d.session?.started_at ? new Date(d.session.started_at).getTime() : Date.now();
    await loadShifts();
    closeSheet();
    toast(d.already_open ? "Смена уже идёт" : "Смена начата ✓");
    pushNotif("Смена начата — удачного дня!","success","🟢");
    renderIncome();
  }catch(e){
    toast("Ошибка соединения");
  }
}

async function confirmShiftClose(){
  if(S.shiftCloseLoading) return;
  S.shiftCloseLoading = true;
  S.shiftCloseNotice = null;
  S.shiftCloseDone = false;
  renderShiftCloseSheet();
  try{
    const r = await ShiftApi.closeSession({});
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      S.shiftCloseNotice = {type:"error", text:"Ошибка: "+(d.error||`не удалось закрыть смену (${r.status})`)};
      toast(S.shiftCloseNotice.text);
      renderShiftCloseSheet();
      return;
    }
    const mins = parseInt(d.session?.duration_minutes || 0, 10) || 0;
    const h=Math.floor(mins/60), m=mins%60;
    S.shiftStart=null;
    S.shiftCloseLoading=false;
    S.shiftCloseDone=true;
    S.shiftCloseNotice={type:"success", text:`Смена закрыта (${h}ч ${String(m).padStart(2,"0")}м)`};
    await loadShifts();
    toast(`Смена закрыта (${h}ч ${String(m).padStart(2,"0")}м) ✓`);
    pushNotif(`Смена закрыта: ${h}ч ${String(m).padStart(2,"0")}м`,"success","🔴");
    renderIncome();
    renderShiftCloseSheet(null);
  }catch(e){
    S.shiftCloseNotice = {type:"error", text:"Ошибка соединения при закрытии смены"};
    toast("Ошибка соединения");
  }finally{
    if(S.shiftCloseLoading){
      S.shiftCloseLoading = false;
      renderShiftCloseSheet();
    }
  }
}

function renderIncomeForm(el){
  // Баннер смены
  const shiftHtml=renderShiftBanner();

  // Без открытой смены оператор может внести только долет.
  if(!S.isAdmin && !S.shiftStart && !S.lateIncomeMode){
    el.innerHTML = shiftHtml + `<div class="card" style="padding:14px;text-align:center">
      <div style="font-size:30px;margin-bottom:6px">🕒</div>
      <div style="font-size:14px;font-weight:800;margin-bottom:4px">Смена не открыта</div>
      <div style="font-size:12px;color:var(--hint)">Чтобы вносить доходы, сначала откройте смену кнопкой выше.</div>
      <button onclick="startLateIncome()" style="margin-top:12px;width:100%;background:rgba(74,222,128,.14);border:1px solid rgba(74,222,128,.32);color:var(--green);border-radius:12px;padding:11px 14px;font-size:13px;font-weight:900;cursor:pointer">Внести долет</button>
    </div>`;
    return;
  }

  // История последних записей
  const latest=INCOME_HISTORY.slice(0,10);
  const lateIncomeNote=(!S.isAdmin && !S.shiftStart && S.lateIncomeMode)
    ? `<div style="background:rgba(74,222,128,.08);border:1px solid rgba(74,222,128,.24);color:var(--green);border-radius:12px;padding:10px 12px;margin-bottom:10px;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span>Долет вне смены</span>
        <button onclick="resetIncomeFlow()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:var(--hint);border-radius:8px;padding:5px 8px;font-size:11px;font-weight:800;cursor:pointer">Отмена</button>
      </div>`
    : "";
  const lateIncomeDatetimeHtml=(!S.isAdmin && S.lateIncomeMode)
    ? `<div class="card" style="padding:12px;margin-bottom:10px;border-color:rgba(245,158,11,.24);background:rgba(245,158,11,.06)">
        <div style="font-size:11px;font-weight:900;color:#fbbf24;text-transform:uppercase;margin-bottom:8px">Когда деньги реально поступили</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <input id="late-income-date" type="date" value="${S.lateIncomeDate||""}" oninput="S.lateIncomeDate=this.value" style="width:100%;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);color:var(--text);border-radius:10px;padding:10px;font-size:13px;font-weight:800;outline:none">
          <input id="late-income-time" type="time" value="${S.lateIncomeTime||""}" oninput="S.lateIncomeTime=this.value" style="width:100%;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);color:var(--text);border-radius:10px;padding:10px;font-size:13px;font-weight:800;outline:none">
        </div>
      </div>`
    : "";
  const histHtml=`<div class="card" style="margin-bottom:10px;padding:10px 12px">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <div class="ct" style="margin-bottom:0">Последние записи сегодня</div>
      <button onclick="toggleIncomeHistory()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);color:var(--text);font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">${S.incomeHistoryOpen?"Скрыть":"Открыть"}</button>
    </div>
    ${S.incomeHistoryOpen?latest.map((h,i)=>{
      const typeId = (h.typeId||"").trim();
      const isCompact = (typeId==="kpi" || typeId==="alt");
      const st = String(h.status || "").toLowerCase();
      const canCancelIncome = !["rejected","cancelled","canceled","cancel_requested"].includes(st);
      if(!isCompact){
        const note = _parseIncomeNote(h.note || h.meta?.note || "");
        return `<div class="hist-row">
          <div style="flex:1">
            <div style="font-size:13px;font-weight:600">${h.model} · ${h.subtype?h.subtype+" · ":""}${h.type}</div>
            <div class="hist-sub">${h.time} · ${toIncomeStatusLabel(h.status)}${h.metaLabel?` · ${h.metaLabel}`:""}</div>
            ${renderIncomeNoteDetails(note, {margin:"6px 0 0", size:"10px", requisite:h.meta?.requisite})}
          </div>
          <div class="hist-amt">${h.amt>0?fmtPay(h.amt):"—"}</div>
          ${h.screenToken?`<button onclick="openIncomeScreen('${h.screenToken}')" style="background:rgba(37,99,235,.15);border:1px solid rgba(37,99,235,.3);color:var(--blue);font-size:11px;font-weight:600;padding:5px 9px;border-radius:8px;cursor:pointer;margin-left:6px">Скрин</button>`:""}
          ${["standard","kpi"].includes(typeId)?`<button onclick="quickRepeat(${i})" style="background:rgba(37,99,235,.15);border:1px solid rgba(37,99,235,.3);color:var(--blue);font-size:11px;font-weight:600;padding:5px 9px;border-radius:8px;cursor:pointer;margin-left:8px">Повтор</button>`:""}
          ${canCancelIncome?`<button onclick="showCancelIncomeSheet(${i})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:11px;font-weight:600;padding:5px 9px;border-radius:8px;cursor:pointer;margin-left:6px">Отменить</button>`:""}
        </div>`;
      }
      const note = _parseIncomeNote(h.note || h.meta?.note || "");
      const amountText = typeId==="kpi" ? "KPI" : (h.amt>0 ? fmtPay(h.amt) : "—");
      const amountColor = typeId==="kpi" ? "#c4b5fd" : "var(--green)";
      return `<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:9px 10px;margin-top:8px">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h.model || "—"} · ${h.subtype || h.type || "—"}</div>
            <div style="font-size:11px;color:var(--hint);margin-top:2px">${h.time} · ${toIncomeStatusLabel(h.status)}</div>
          </div>
          <div style="font-size:16px;font-weight:900;color:${amountColor};line-height:1;white-space:nowrap">${amountText}</div>
        </div>
        ${renderIncomeNoteDetails(note, {margin:"6px 0 0", size:"10px", requisite:h.meta?.requisite})}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
          ${h.screenToken?`<button onclick="openIncomeScreen('${h.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
          ${["standard","kpi"].includes(typeId)?`<button onclick="quickRepeat(${i})" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Повтор</button>`:""}
          ${canCancelIncome?`<button onclick="showCancelIncomeSheet(${i})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Отменить</button>`:""}
        </div>
      </div>`;
    }).join(""):""}
    <div style="font-size:11px;color:var(--hint);text-align:center;padding:6px 0 0">Подтверждено сегодня: <b style="color:var(--green)">${fmtA(INCOME_HISTORY.filter(h=>h.status==='approved').reduce((s,h)=>s+(h.amt||0),0))}</b></div>
  </div>`;

  let steps="";
  // Шаг 1 — Модель
  const incomeModels = getIncomeModelsForSelect();
  steps+=!S.incMod
    ?`<div class="scard"><div class="shead">Модель</div>
      ${
        incomeModels.length
          ? `<div class="mgrid">${incomeModels.map(m=>{
              const selectable = !!m.active || !!S.isAdmin;
              return `<button class="sbtn${S.incMod?.id===m.id?" active":""}${!selectable?" disabled":""}" ${selectable?`onclick="iSetMod(${m.id},'${m.name.replace(/'/g,"\\'")}','${String(m._uuid).replace(/'/g,"\\'")}')"`:"disabled"}>${m.name}${!m.active?" · off":""}</button>`;
            }).join("")}</div>`
          : `<div style="padding:0 14px 14px;font-size:12px;color:var(--hint)">Нет активных моделей для внесения дохода</div>`
      }
    </div>`
    :`<div style="margin-bottom:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:8px 10px;font-size:12px;font-weight:700;color:var(--text)">✓ Модель: ${S.incMod.name}</div>`;

  // Шаг 2 — Тип
  if(S.incMod)
    steps+=!S.incType
      ?`<div class="scard"><div class="shead">Тип дохода</div><div class="tgrid">
        <button class="sbtn" onclick="iSetType('standard','Стандарт')">💵<br>Стандарт</button>
        <button class="sbtn" onclick="iSetType('kpi','KPI')">🎯<br>KPI</button>
        <button class="sbtn" onclick="iSetType('alt','На реквизиты')">💵<br>На реквизиты</button>
      </div></div>`
      :`<div style="margin-bottom:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:8px 10px;font-size:12px;font-weight:700;color:var(--text)">✓ Тип: ${S.incType.label}</div>`;

  // Шаг 3 — Подтип
  if(S.incMod && S.incType){
    const subs=SUBTYPES[S.incType.id]||[];
    if(S.incType.id==="standard"){
      steps+=`<div class="scard"><div class="shead">Сумма</div>
        <input class="ainput" id="amt-input" type="number" placeholder="0.00" step="0.01" value="${S.incMeta.stdAmt||""}" oninput="S.incMeta.stdAmt=this.value;checkAmtWarn(this)">
        <div id="amt-warn" class="warn-hint" style="display:none">⚠️ Необычно большая сумма — перепроверьте</div>
        <div style="padding:0 14px 10px;font-size:11px;color:var(--hint)">Введите общую NET-сумму по выбранной модели и прикрепите скрин OF. OCR сложит все суммы со скрина и сравнит с введённым итогом.</div>
        <div style="padding:0 14px 10px">
          <button class="sbtn" style="width:100%" onclick="attachIncomeScreen(true)">${S.incScreenAttached?"Скрин прикреплён":"Прикрепить скрин OF"}</button>
          ${S.incScreenAttached&&S.incScreenToken?`<button class="sbtn" style="width:100%;margin-top:8px" onclick="openIncomeScreen('${S.incScreenToken}')">Предпросмотр скрина</button>`:""}
        </div>
        <button class="okbtn" onclick="iSave()" ${S.incSaving?"disabled":""}>${S.incSaving?"Сверяю OCR...":"Сверить и сохранить"}</button></div>`;
    } else {
      steps+=!S.incSub
        ?`<div class="scard"><div class="shead">Подтип</div>
        <div class="tgrid">${subs.map(s=>`<button class="sbtn" onclick="iSetSub('${s.id}','${s.label}','${s.icon}')">${s.icon}<br>${s.label}</button>`).join("")}</div></div>`
        :`<div style="margin-bottom:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:8px 10px;font-size:12px;font-weight:700;color:var(--text)">✓ Подтип: ${S.incSub.icon} ${S.incSub.label}</div>`;
    }
  }

  // KPI flow
  if(S.incMod && S.incType?.id==="kpi" && S.incSub){
    steps+=`<div class="scard"><div class="shead">Данные KPI</div>
      <div class="field" style="padding:0 14px 10px"><label>Ссылка OnlyFans</label><input id="link-input" placeholder="https://onlyfans.com/..." value="${S.incMeta.link||""}" oninput="S.incMeta.link=this.value"></div>
      <div class="field" style="padding:0 14px 4px"><label>Telegram ник</label><input id="tg-input" placeholder="@username" value="${S.incMeta.tg||""}" oninput="S.incMeta.tg=this.value"></div>
      <div style="padding:0 14px 10px;font-size:11px;color:var(--hint)">Поля необязательные, KPI сохраняется сразу</div>
      <div style="padding:0 14px 10px">
        <button class="sbtn" style="width:100%" onclick="attachIncomeScreen(false)">${S.incScreenAttached?"Скрин прикреплён":"Прикрепить скрин"}</button>
        ${S.incScreenAttached&&S.incScreenToken?`<button class="sbtn" style="width:100%;margin-top:8px" onclick="openIncomeScreen('${S.incScreenToken}')">Предпросмотр скрина</button>`:""}
      </div>
      <button class="okbtn" onclick="iSave()">Сохранить</button></div>`;
  }

  // На реквизиты flow
  if(S.incMod && S.incType?.id==="alt" && S.incSub){
    if(S.incSub.id==="crypto" && !S.incMeta.cryptoSub){
      const cryptoSubs=SUBTYPES.crypto||[];
      steps+=`<div class="scard"><div class="shead">Сеть / валюта</div>
        <div class="tgrid">${cryptoSubs.map(s=>`<button class="sbtn" onclick="setIncomeMeta('cryptoSub','${s.label}')">${s.icon}<br>${s.label}</button>`).join("")}</div></div>`;
    } else {
      const fields = S.incSub.id==="paypal"
        ?`<div class="field" style="padding:0 14px 10px"><label>Имя отправителя</label><input id="paypal-sender" placeholder="Имя отправителя" value="${S.incMeta.paypalSender||""}" oninput="S.incMeta.paypalSender=this.value"></div>
          <div class="field" style="padding:0 14px 4px"><label>Сумма</label><input id="paypal-amt" type="number" placeholder="0.00" step="0.01" value="${S.incMeta.paypalAmt||""}" oninput="S.incMeta.paypalAmt=this.value"></div>`
        :S.incSub.id==="card"
        ?`<div class="field" style="padding:0 14px 10px"><label>Сумма</label><input id="card-amt" type="number" placeholder="0.00" step="0.01" value="${S.incMeta.cardAmt||""}" oninput="S.incMeta.cardAmt=this.value"></div>
          <div class="field" style="padding:0 14px 4px"><label>Комментарий</label><input id="card-comment" placeholder="Комментарий" value="${S.incMeta.cardComment||""}" oninput="S.incMeta.cardComment=this.value"></div>`
        :`<div class="field" style="padding:0 14px 10px"><label>Сумма</label><input id="crypto-amt" type="number" placeholder="0.00" step="0.01" value="${S.incMeta.cryptoAmt||""}" oninput="S.incMeta.cryptoAmt=this.value"></div>
          <div style="padding:0 14px 4px;font-size:12px;color:var(--hint)">Выбрано: <b style="color:var(--text)">${S.incMeta.cryptoSub}</b></div>`;
      steps+=`<div class="scard"><div class="shead">Данные перевода</div>
        ${fields}
        ${renderIncomeRequisitePicker()}
        <div style="padding:8px 14px 0;font-size:11px;color:var(--hint)">Скрин можно прикрепить по желанию</div>
        <div style="padding:10px 14px 0">
          <button class="sbtn" style="width:100%" onclick="attachIncomeScreen(false)">${S.incScreenAttached?"Скрин прикреплён":"Прикрепить скрин"}</button>
          ${S.incScreenAttached&&S.incScreenToken?`<button class="sbtn" style="width:100%;margin-top:8px" onclick="openIncomeScreen('${S.incScreenToken}')">Предпросмотр скрина</button>`:""}
        </div>
        <button class="okbtn" onclick="iSave()">Отправить админу на подтверждение</button>
      </div>`;
    }
  }

  if(S.incMod)
    steps+=`<button onclick="resetIncomeFlow()" style="background:none;border:none;color:var(--hint);font-size:13px;padding:8px;width:100%;cursor:pointer">Начать заново</button>`;

  el.innerHTML=shiftHtml+lateIncomeNote+lateIncomeDatetimeHtml+histHtml+steps;
}

function checkAmtWarn(inp){
  const v=parseFloat(inp.value)||0;
  const warn=document.getElementById("amt-warn");
  if(v>5000){ inp.classList.add("warn"); warn.style.display="flex"; }
  else { inp.classList.remove("warn"); warn.style.display="none"; }
}

function startLateIncome(){
  S.lateIncomeMode=true;
  resetIncomeFlow(false);
}

function quickRepeat(i){
  const h=INCOME_HISTORY.slice(0,10)[i];
  toast(`Повтор: ${h.model} · ${h.type} → введите сумму`);
  const pickList = getIncomeModelsForSelect();
  const m=pickList.find(x=>x.name===h.model)||pickList[0];
  if(!m){ toast("Нет доступных моделей"); return; }
  S.incMod={id:m.id,name:m.name,_uuid:m._uuid};
  S.incType={id:h.typeId||"standard",label:h.type||"Стандарт"};
  S.incSub=h.subtypeId?{id:h.subtypeId,label:h.subtype||"",icon:h.subtypeIcon||"•"}:null;
  S.incMeta={};
  S.incScreenAttached=false;
  renderIncome();
  setTimeout(()=>{
    const a=document.getElementById("amt-input");
    if(a && h.amt){ a.value=h.amt; a.focus(); }
  },100);
}

function showCancelIncomeSheet(i){
  const h=INCOME_HISTORY.slice(0,10)[i];
  if(!h) return;
  showSheet(`<h3>Отменить запись?</h3>
    <div style="background:rgba(255,255,255,.04);border-radius:12px;padding:12px;margin-bottom:12px">
      <div style="font-size:13px;font-weight:700">${h.model} · ${h.subtype?h.subtype+" · ":""}${h.type}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${h.time} · ${h.amt>0?fmtPay(h.amt):"—"}</div>
    </div>
    <div class="field">
      <label>Комментарий / причина удаления</label>
      <input type="text" id="cancel-income-comment" placeholder="Опишите причину">
    </div>
    <button class="sheetbtn" style="background:rgba(248,113,113,.18);border:1px solid rgba(248,113,113,.35);color:var(--red)" onclick="confirmCancelIncome(${i})">Подтвердить отмену</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

async function confirmCancelIncome(i){
  const comment=document.getElementById("cancel-income-comment")?.value?.trim()||"";
  if(!comment){ toast("Нужно указать комментарий"); return; }
  const h=INCOME_HISTORY.slice(0,10)[i];
  if(!h) return;
  if(!h._uuid){ toast("Нельзя отменить локальную запись"); return; }
  try{
    const r = await IncomeApi.cancel(h._uuid, { comment });
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось отменить")); return; }
    await loadIncomeHistory();
    if(S.isAdmin) await loadAdminNotifications();
    closeSheet();
    pushNotif(`Отмена отправлена админу: ${h.model} · ${h.subtype?h.subtype+" · ":""}${h.type}`, "success", "🗑");
    toast("Запрос на отмену отправлен ✓");
    renderIncome();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function showStandardOcrReview(review){
  const amounts = Array.isArray(review?.detected_amounts) ? review.detected_amounts : [];
  const amountChips = amounts.length
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${amounts.map(x=>`<span style="background:rgba(74,222,128,.1);border:1px solid rgba(74,222,128,.24);color:var(--green);font-size:11px;font-weight:800;padding:5px 8px;border-radius:8px">${x}</span>`).join("")}</div>`
    : `<div style="font-size:12px;color:var(--hint);margin-top:8px">OCR не нашёл суммы на скрине.</div>`;
  showSheet(`<h3>Сверка стандартной оплаты</h3>
    <div style="background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.25);border-radius:12px;padding:12px;margin-bottom:10px">
      <div style="font-size:13px;font-weight:900;color:var(--red);margin-bottom:8px">Суммы не совпали</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:10px">
          <div style="font-size:10px;color:var(--hint);text-transform:uppercase;font-weight:800;margin-bottom:4px">Введено</div>
          <div style="font-size:20px;font-weight:900;color:var(--orange)">${fmtPay(parseFloat(review?.entered_total||0))}</div>
        </div>
        <div style="background:rgba(255,255,255,.04);border-radius:10px;padding:10px">
          <div style="font-size:10px;color:var(--hint);text-transform:uppercase;font-weight:800;margin-bottom:4px">OCR найдено</div>
          <div style="font-size:20px;font-weight:900;color:var(--green)">${fmtPay(parseFloat(review?.detected_total||0))}</div>
        </div>
      </div>
      ${review?.ocr_error?`<div style="font-size:11px;color:var(--red);margin-top:8px">OCR: ${review.ocr_error}</div>`:""}
      ${amountChips}
    </div>
    <button class="sheetbtn" onclick="closeSheet()">Исправить сумму или скрин</button>
    <button class="sheetbtn cancel" style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.28);color:#fbbf24" onclick="closeSheet();iSave(true)">Отправить админу на ручное подтверждение</button>`);
}

function resetIncomeFlow(clearLateMode=true){
  S.incMod=null; S.incType=null; S.incSub=null; S.incMeta={}; S.incScreenAttached=false; S.incScreenToken=""; S.incScreenViewUrl=""; S.incSaving=false;
  if(clearLateMode){
    S.lateIncomeMode=false;
    S.lateIncomeDate="";
    S.lateIncomeTime="";
  }
  renderIncome();
}
function toggleIncomeHistory(){ S.incomeHistoryOpen=!S.incomeHistoryOpen; renderIncome(); }
function iSetMod(id,name,uuid){
  const model = MODELS.find(m=>m.id===id || String(m._uuid)===String(uuid) || m.name===name);
  if(!model){ toast("Модель не найдена"); return; }
  if(!S.isAdmin && !model.active){ toast("Модель отключена администратором"); return; }
  S.incMod={id:model.id,name:model.name,_uuid:model._uuid};
  S.incType=null; S.incSub=null; S.incMeta={}; S.incScreenAttached=false; S.incScreenToken=""; S.incScreenViewUrl="";
  renderIncome();
}
function iSetType(id,label){ S.incType={id,label}; S.incSub=null; S.incMeta={}; S.incScreenAttached=false; S.incScreenToken=""; S.incScreenViewUrl=""; renderIncome(); }
function iSetSub(id,label,icon){ S.incSub={id,label,icon}; S.incMeta={}; S.incScreenAttached=false; S.incScreenToken=""; S.incScreenViewUrl=""; renderIncome(); }
function setIncomeMeta(key,val){
  S.incMeta[key]=val;
  if(key==="cryptoSub") S.incMeta.requisiteId="";
  renderIncome();
}
function syncIncomeDraftMeta(){
  const map = [
    ["amt-input","stdAmt"],
    ["link-input","link"],
    ["tg-input","tg"],
    ["paypal-sender","paypalSender"],
    ["paypal-amt","paypalAmt"],
    ["card-amt","cardAmt"],
    ["card-comment","cardComment"],
    ["crypto-amt","cryptoAmt"],
  ];
  map.forEach(([id,key])=>{
    const el = document.getElementById(id);
    if(el) S.incMeta[key] = (el.value||"").trim();
  });
  const lateDate=document.getElementById("late-income-date");
  const lateTime=document.getElementById("late-income-time");
  if(lateDate) S.lateIncomeDate=(lateDate.value||"").trim();
  if(lateTime) S.lateIncomeTime=(lateTime.value||"").trim();
}
function attachIncomeScreen(required){
  if(!S.incType || (S.incType.id!=="standard" && !S.incSub)){
    toast(S.incType?.id==="standard" ? "Сначала выберите тип" : "Сначала выберите тип и подтип");
    return;
  }
  const picker=document.createElement("input");
  picker.type="file";
  picker.accept="image/*,.heic,.heif,.jpg,.jpeg,.png,.webp,.jfif";
  picker.onchange=async ()=>{
    const file=picker.files && picker.files[0];
    if(!file){ toast("Скрин не выбран"); return; }
    await uploadIncomeScreenFile(file, required);
  };
  picker.click();
}

async function uploadIncomeScreenFile(file, required=false){
  if(!file) return;
  syncIncomeDraftMeta();
  try{
    const fd=new FormData();
    fd.append("screen", file, file.name || "clipboard-screen.png");
    fd.append("entry_type", S.incType?.id || "");
    fd.append("entry_subtype", S.incSub?.id || "");
    if(S.operatorId) fd.append("operator_id", S.operatorId);
    const r = await IncomeApi.uploadScreen(fd);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      toast("Ошибка скрина: "+(d.error||"не загружен"));
      return;
    }
    S.incScreenAttached=true;
    S.incScreenToken=d.screen_token || "";
    S.incScreenViewUrl=d.view_url || (S.incScreenToken?IncomeApi.screenUrl(S.incScreenToken):"");
    toast(required?"Скрин прикреплён (обязательно)":"Скрин прикреплён");
    renderIncome();
  }catch(e){
    toast("Ошибка загрузки скрина");
  }
}

function installIncomePasteHandler(){
  if(window.__incomePasteHandlerInstalled) return;
  window.__incomePasteHandlerInstalled = true;
  document.addEventListener("paste", async (event)=>{
    if(S.page!=="income") return;
    if(!S.incType || (S.incType.id!=="standard" && !S.incSub)) return;
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find(item=>String(item.type||"").startsWith("image/"));
    if(!imageItem) return;
    const file = imageItem.getAsFile();
    if(!file) return;
    event.preventDefault();
    await uploadIncomeScreenFile(file, false);
  });
}
installIncomePasteHandler();
async function iSave(submitForReview=false){
  if(S.incSaving) return;
  syncIncomeDraftMeta();
  const amt=parseFloat(S.incMeta.stdAmt||document.getElementById("amt-input")?.value||"0")||0;
  let historyAmt=amt;
  let subtypeLabel=S.incSub?.label||"";
  const meta={};

  if(!S.incMod){ toast("Выберите модель"); return; }
  if(!S.incType){ toast("Выберите тип"); return; }
  let lateIncomeOccurredAt="";
  if(S.lateIncomeMode){
    if(!S.lateIncomeDate || !S.lateIncomeTime){ toast("Укажите дату и время поступления долета"); return; }
    lateIncomeOccurredAt=`${S.lateIncomeDate}T${S.lateIncomeTime}`;
  }
  if(S.incType.id==="standard" && amt<=0){ toast("Введите сумму"); return; }
  if(S.incType.id==="standard" && (!S.incScreenAttached || !S.incScreenToken)){ toast("Для стандартной оплаты нужно прикрепить скрин OF"); return; }
  if(S.incType.id==="kpi"){
    if(!S.incSub){ toast("Выберите подтип KPI"); return; }
    const link=document.getElementById("link-input")?.value?.trim()||"";
    const tg=document.getElementById("tg-input")?.value?.trim()||"";
    const noteParts=[];
    if(link) noteParts.push(`OF:${link}`);
    if(tg) noteParts.push(`TG:${tg}`);
    if(noteParts.length) meta.note=noteParts.join(" | ");
    historyAmt=0;
  }
  if(S.incType.id==="alt"){
    if(!S.incSub){ toast("Выберите подтип"); return; }
    const req = ensureSelectedRequisite();
    if(!req){ toast("Нет активных реквизитов для выбранного типа"); return; }
    if(S.incSub.id==="paypal"){
      const sender=document.getElementById("paypal-sender")?.value?.trim()||"";
      historyAmt=parseFloat(document.getElementById("paypal-amt")?.value||"0")||0;
      if(!sender || historyAmt<=0){ toast("Введите имя отправителя и сумму"); return; }
      meta.note=`paypal_sender:${sender}`;
    } else if(S.incSub.id==="card"){
      historyAmt=parseFloat(document.getElementById("card-amt")?.value||"0")||0;
      const comment=document.getElementById("card-comment")?.value?.trim()||"";
      if(historyAmt<=0){ toast("Введите сумму"); return; }
      if(comment) meta.note=`card_comment:${comment}`;
    } else {
      historyAmt=parseFloat(document.getElementById("crypto-amt")?.value||"0")||0;
      if(!S.incMeta.cryptoSub || historyAmt<=0){ toast("Выберите крипту и введите сумму"); return; }
      subtypeLabel=S.incMeta.cryptoSub||subtypeLabel;
    }
    meta.requisite_id = req.id;
  }
  try{
    S.incSaving=true;
    renderIncome();
    const payload = {
      model_name: S.incMod.name,
      entry_type: S.incType.id,
      entry_subtype: subtypeLabel || "",
      amount: historyAmt,
      screen_token: S.incScreenToken || "",
      note: meta.note || "",
      requisite_id: meta.requisite_id || "",
      submit_for_review: !!submitForReview,
      late_income: !!S.lateIncomeMode,
      late_income_occurred_at: lateIncomeOccurredAt,
    };
    const r = await IncomeApi.create(payload);
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось сохранить")); return; }
    if(d.status==="review_required"){
      S.incSaving=false;
      renderIncome();
      showStandardOcrReview(d.review || {});
      return;
    }
    await loadIncomeHistory();
    if(S.isAdmin) await loadAdminNotifications();
    if(d.deduplicated){
      resetIncomeFlow();
      toast("Запись уже отправлена, дубликат не создан");
      return;
    }
    if(S.incType.id==="alt") pushNotif(`${S.incMod.name} · На реквизиты отправлено админу`, "success", "💸");
    else if(S.incType.id==="kpi") pushNotif(`${S.incMod.name} · ${subtypeLabel} сохранено`, "success", "🏆");
    else if(d.entry?.status==="pending_admin") pushNotif(`${S.incMod.name} · стандарт отправлен админу`, "success", "📨");
    else pushNotif(`${S.incMod.name} · ${S.incType.label} · ${fmtPay(historyAmt)} сохранено`, "success", "✅");
    resetIncomeFlow();
    toast(d.entry?.status==="pending_admin" ? "Отправлено админу" : "Сохранено ✓");
  }catch(e){
    toast("Ошибка соединения");
  }finally{
    if(S.incSaving){
      S.incSaving=false;
      renderIncome();
    }
  }
}


