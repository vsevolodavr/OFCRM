// ═══════════════════════════════════════════════════════════════
// INCOME PAGE (operator view)
// ═══════════════════════════════════════════════════════════════
function renderIncome(force){
  const el=document.getElementById("page-income");
  if(!el) return;
  if(!force && typeof _isIncomeWizardFieldFocused === "function" && _isIncomeWizardFieldFocused()){
    S.__incomeRenderDeferred = true;
    return;
  }
  S.__incomeRenderDeferred = false;
  try{
    renderIncomeForm(el);
    schedulePersist();
  }catch(err){
    console.error("renderIncome failed", err);
    el.innerHTML = `<div class="card" style="margin:12px;padding:14px">
      <div style="font-weight:800;color:var(--red)">Не удалось открыть доходы</div>
      <div style="font-size:12px;color:var(--hint);margin-top:6px">${typeof escapeHtml==="function"?escapeHtml(err?.message||String(err)):(err?.message||"ошибка")}</div>
      <button class="btn" style="margin-top:10px" onclick="renderIncome()">Повторить</button>
    </div>`;
  }
  const incomeVm = typeof getIncomeRenderContext === "function" ? getIncomeRenderContext() : null;
  const hasKpi = !!((incomeVm?.kpi_subtypes || []).length || (KPI_SUBTYPES || []).length);
  if(!hasKpi && typeof loadKpiSubtypes === "function"){
    loadKpiSubtypes().finally(()=>{
      if(S.page === "income" && !(typeof _isIncomeWizardFieldFocused === "function" && _isIncomeWizardFieldFocused())) renderIncome();
    });
  }
  if(typeof _ensureIncomeScreenHydration === "function") _ensureIncomeScreenHydration();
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

function _incomeVmEntries(key){
  if(typeof readOperatorIncomeVm === "function") return readOperatorIncomeVm(key);
  const incomeVm = typeof getIncomeScreenVmFull === "function" ? getIncomeScreenVmFull() : null;
  const rows = Array.isArray(incomeVm?.[key]) ? incomeVm[key] : [];
  return rows.map(e=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e);
}

function _incomeRecentRows(){
  return _incomeVmEntries("entries_recent");
}

function _incomeTodayRows(){
  return _incomeVmEntries("entries_today");
}

function _cryptoPickIcon(kind){
  if(kind==="paypal") return "P";
  if(kind==="card") return "💳";
  return "🪙";
}
function _legacySubtypeIdFromGroup(kind){
  if(kind==="paypal") return "paypal";
  if(kind==="card") return "card";
  return "crypto";
}
function incomeWizardSegments(){
  const segs = [];
  // Owner, 2026-12-11: the source (platform / KPI / Crypto) is chosen first, then the page.
  if(S.incType) segs.push({ level: "type", label: S.incType.label });
  if(S.incMod) segs.push({ level: "mod", label: S.incMod.name });
  if(S.incSub && S.incType?.id !== "standard"){
    const subLabel = `${S.incSub.icon ? S.incSub.icon + " " : ""}${S.incSub.label || ""}`.trim();
    segs.push({ level: "sub", label: subLabel });
  }
  if(S.incType?.id === "alt"){
    const req = typeof selectedIncomeRequisite === "function" ? selectedIncomeRequisite() : null;
    if(req){
      const idx = activeRequisitesForCurrentIncome().findIndex(r=>String(r.id)===String(req.id));
      segs.push({ level: "req", label: reqWalletTitle(req, idx < 0 ? 0 : idx) });
    }
  }
  return segs;
}
function incomeBreadcrumbHtml(){
  const segs = incomeWizardSegments();
  if(!segs.length) return `<div class="income-crumbs" style="color:var(--hint);font-weight:600">Новый доход</div>`;
  return `<div class="income-crumbs">${segs.map((s, i)=>`${i ? '<span class="income-crumbs-sep"> · </span>' : ""}<button type="button" class="income-crumbs-seg" onclick="incomeCrumbNav('${s.level}')">${escapeHtml(s.label)}</button>`).join("")}</div>`;
}
function incomeCrumbNav(level){
  if(level === "type"){
    S.incMod = null;
    S.incSub = null;
    S.incMeta = {};
    _resetIncomeScreenDraft();
  } else if(level === "mod"){
    S.incSub = null;
    S.incMeta = {};
    _resetIncomeScreenDraft();
  } else if(level === "sub"){
    S.incMeta = {};
    _resetIncomeScreenDraft();
  } else if(level === "req"){
    S.incMeta.requisiteId = "";
  }
  renderIncome();
}
function renderIncomeWizardShell(bodyHtml, footHtml=""){
  return `<div class="income-wizard-shell card">
    ${incomeBreadcrumbHtml()}
    <div class="income-wizard-body">${bodyHtml}</div>
    ${footHtml ? `<div class="income-wizard-foot">${footHtml}</div>` : ""}
  </div>`;
}
function iSetCryptoGroup(groupId, label, matchKind, matchValue, icon){
  const kind = String(matchKind || "").trim();
  const legacyId = _legacySubtypeIdFromGroup(kind);
  S.incSub = {
    id: legacyId,
    groupId: String(groupId || ""),
    label: label || "",
    icon: icon || _cryptoPickIcon(kind),
    match_kind: kind,
    match_value: String(matchValue || ""),
  };
  const prevMeta = S.incMeta || {};
  S.incMeta = {
    ...prevMeta,
    requisiteId: "",
    cryptoSub: kind === "crypto_network" ? String(matchValue || "") : "",
  };
  _resetIncomeScreenDraft();
  renderIncome();
}
function _resetIncomeScreenDraft(){
  S.incScreenAttached = false;
  S.incScreenToken = "";
  S.incScreenViewUrl = "";
  S.incScreenUploading = false;
}

function renderIncomeScreenAttachButton(opts={}){
  const pickLabel = opts.pickLabel || "Прикрепить скрин";
  const wrapStyle = opts.wrapStyle || "padding:0 14px 10px";
  if(S.incScreenAttached && S.incScreenToken){
    const token = String(S.incScreenToken).replace(/'/g, "\\'");
    const requiredFlag = opts.required ? "true" : "false";
    return `<div style="${wrapStyle}" id="income-screen-btn-wrap">
      <button type="button" class="sbtn inc-screen-btn inc-screen-btn--view" style="width:100%" onclick="openIncomeScreenWithOpts('${token}', true, ${requiredFlag})">Посмотреть скрин</button>
    </div>`;
  }
  if(S.incScreenUploading){
    return `<div style="${wrapStyle}" id="income-screen-btn-wrap">
      <button type="button" class="sbtn inc-screen-btn inc-screen-btn--loading" disabled aria-busy="true" style="width:100%;display:flex;align-items:center;justify-content:center;min-height:44px;opacity:.45;cursor:not-allowed;pointer-events:none">
        <span class="spin" style="width:20px;height:20px;border-width:2.5px;margin:0"></span>
      </button>
    </div>`;
  }
  const required = !!opts.required;
  return `<div style="${wrapStyle}" id="income-screen-btn-wrap">
    <button type="button" class="sbtn inc-screen-btn" style="width:100%" onclick="attachIncomeScreen(${required})">${pickLabel}</button>
  </div>`;
}

function _syncIncomeWizardActionButtons(){
  const blocked = !!(S.incSaving || S.incScreenUploading);
  document.querySelectorAll("#page-income .income-entry-panel .okbtn").forEach((btn)=>{
    btn.disabled = blocked;
  });
}

function _repaintIncomeScreenAttachButton(){
  const host = document.getElementById("income-screen-btn-wrap");
  if(!host) return false;
  let opts = { pickLabel: "Прикрепить скрин" };
  if(S.incType?.id === "standard") opts = { required: true, pickLabel: `Прикрепить скрин ${_incomePlatformLabel() === "OnlyFans" ? "OF" : _incomePlatformLabel()}` };
  else if(S.incType?.id === "alt") opts = { wrapStyle: "padding:10px 14px 0" };
  const next = document.createElement("div");
  next.innerHTML = renderIncomeScreenAttachButton(opts).trim();
  const fresh = next.firstElementChild;
  if(!fresh || !host.parentElement) return false;
  host.replaceWith(fresh);
  _syncIncomeWizardActionButtons();
  return true;
}


function renderIncomeStepBody(){
  if(!S.incType){
    // Owner, 2026-12-11: first where the money came in (platforms from Реквизиты → Площадки, KPI, Crypto).
    const platformButtons = platformsList().map(p=>`<button class="sbtn src-btn" onclick="iSetType('standard',${escapeHtml(JSON.stringify(p.name))})">${incomeSourceIconHtml(p.name)}<span>${escapeHtml(p.name)}</span></button>`).join("");
    const typeCount = platformsList().length + 2;
    return `<div class="scard"><div class="shead">Куда зашёл доход</div><div class="tgrid" style="grid-template-columns:repeat(${typeCount === 4 ? 2 : 3},1fr)">
      ${platformButtons}
      <button class="sbtn src-btn" onclick="iSetType('kpi','KPI')">${incomeSourceIconHtml("kpi")}<span>KPI</span></button>
      <button class="sbtn src-btn" onclick="iSetType('alt','Crypto')">${incomeSourceIconHtml("crypto")}<span>Crypto</span></button>
    </div></div>`;
  }
  if(!S.incMod){
    const incomeModels = incomeModelsForSource();
    return `<div class="scard"><div class="shead">Страница</div>${
      incomeModels.length
        ? `<div class="mgrid">${incomeModels.map(m=>{
            const selectable = !!m.active || !!S.isAdmin;
            return `<button class="sbtn${!selectable?" disabled":""}" ${selectable?`onclick="iSetMod(${m.id},'${m.name.replace(/'/g,"\\'")}','${String(m._uuid).replace(/'/g,"\\'")}')"`:"disabled"}>${escapeHtml(m.name)}${!m.active?" · off":""}</button>`;
          }).join("")}</div>`
        : `<div style="padding:0 14px 14px;font-size:12px;color:var(--hint)">${S.incType.id === "standard" ? `На площадке ${escapeHtml(S.incType.label)} нет страниц. Их добавляют в Управление → Реквизиты → Площадки.` : "Нет активных моделей для внесения дохода"}</div>`
    }</div>`;
  }
  if(S.incType.id === "standard"){
    return `<div class="scard"><div class="shead">Сумма</div>
      <input class="ainput" id="amt-input" type="text" inputmode="decimal" data-amount-input="true" data-amount-expr autocomplete="off" placeholder="0.00" value="${S.incMeta.stdAmt||""}" oninput="setIncomeAmountField('stdAmt', this, true)">
      <div id="amt-warn" class="warn-hint" style="display:none">⚠️ Необычно большая сумма: перепроверьте</div>
      ${renderIncomeSplitToggle()}
      ${renderIncomeScreenAttachButton({ required: true, pickLabel: `Прикрепить скрин ${_incomePlatformLabel() === "OnlyFans" ? "OF" : _incomePlatformLabel()}` })}
      <button class="okbtn" onclick="iSave()" ${S.incSaving || S.incScreenUploading?"disabled":""}>${S.incSaving?"Сверяю OCR...":(S.incSplit?"Отправить разделённый чек":"Сверить и сохранить")}</button></div>`;
  }
  if(!S.incSub){
    if(S.incType.id === "kpi"){
      let subs = (typeof getKpiSubtypesForIncome === "function" ? getKpiSubtypesForIncome() : SUBTYPES.kpi) || [];
      // Spec item 9: shifts 100+/250+ are not entered by hand, the app fixes them from the shift payments.
      if(typeof kpiSubtypesFilter === "function") subs = kpiSubtypesFilter(subs);
      return `<div class="scard"><div class="shead">Подтип KPI</div>
        <div class="tgrid">${subs.map(s=>`<button class="sbtn" onclick="iSetSub('${String(s.id).replace(/'/g,"\\'")}','${String(s.label).replace(/'/g,"\\'")}','${String(s.icon||"🎯").replace(/'/g,"\\'")}')">${s.icon}<br>${s.label}</button>`).join("")}</div></div>`;
    }
    if(S.incType.id === "alt"){
      const groups = (typeof getCryptoIncomePickGroups === "function" ? getCryptoIncomePickGroups() : []);
      if(!groups.length){
        return `<div class="scard"><div style="padding:14px;font-size:12px;color:var(--red);font-weight:800">Нет настроенных типов Crypto. Сообщите админу.</div></div>`;
      }
      return `<div class="scard"><div class="shead">Способ оплаты</div>
        <div class="tgrid">${groups.map(g=>{
          const kind = String(g.match_kind||"").trim();
          const icon = _cryptoPickIcon(kind);
          const gid = String(g.id||"").replace(/'/g,"\\'");
          const lbl = String(g.name||"").replace(/'/g,"\\'");
          const val = String(g.match_value||"").replace(/'/g,"\\'");
          return `<button class="sbtn" onclick="iSetCryptoGroup('${gid}','${lbl}','${kind}','${val}','${icon}')">${icon}<br>${escapeHtml(g.name||"")}</button>`;
        }).join("")}</div></div>`;
    }
  }
  if(S.incType.id === "kpi" && S.incSub && typeof kpiFormHtml === "function" && kpiFormHtml(S.incSub)){
    const fixNew = String(S.incSub.id) === "80";
    return `<div class="scard"><div class="shead">Данные KPI</div>
      ${kpiFormHtml(S.incSub)}
      ${renderIncomeScreenAttachButton(fixNew ? { required: true } : undefined)}
      <button class="okbtn" onclick="iSave()" ${S.incScreenUploading?"disabled":""}>Отправить на подтверждение</button></div>`;
  }
  if(S.incType.id === "kpi" && S.incSub){
    return `<div class="scard"><div class="shead">Данные KPI</div>
      <div class="field" style="padding:0 14px 10px"><label>Ссылка OnlyFans</label><input id="link-input" placeholder="https://onlyfans.com/..." value="${S.incMeta.link||""}" oninput="S.incMeta.link=this.value"></div>
      <div class="field" style="padding:0 14px 4px"><label>Telegram ник</label><input id="tg-input" placeholder="@username" value="${S.incMeta.tg||""}" oninput="S.incMeta.tg=this.value"></div>
      <div style="padding:0 14px 10px;font-size:11px;color:var(--hint)">Поля необязательные, KPI сохраняется сразу</div>
      ${renderIncomeScreenAttachButton()}
      <button class="okbtn" onclick="iSave()" ${S.incScreenUploading?"disabled":""}>Сохранить</button></div>`;
  }
  if(S.incType.id === "alt" && S.incSub){
    const mk = String(S.incSub.match_kind||"").trim();
    const fields = mk === "paypal"
      ? `<div class="field" style="padding:0 14px 10px"><label>Имя отправителя</label><input id="paypal-sender" placeholder="Имя отправителя" value="${S.incMeta.paypalSender||""}" oninput="S.incMeta.paypalSender=this.value"></div>
        <div class="field" style="padding:0 14px 4px"><label>Сумма</label><input id="paypal-amt" type="text" inputmode="decimal" data-amount-input="true" data-amount-expr autocomplete="off" placeholder="0.00" value="${S.incMeta.paypalAmt||""}" oninput="setIncomeAmountField('paypalAmt', this)"></div>`
      : mk === "card"
      ? `<div class="field" style="padding:0 14px 10px"><label>Сумма</label><input id="card-amt" type="text" inputmode="decimal" data-amount-input="true" data-amount-expr autocomplete="off" placeholder="0.00" value="${S.incMeta.cardAmt||""}" oninput="setIncomeAmountField('cardAmt', this)"></div>
        <div class="field" style="padding:0 14px 4px"><label>Комментарий</label><input id="card-comment" placeholder="Комментарий" value="${S.incMeta.cardComment||""}" oninput="S.incMeta.cardComment=this.value"></div>`
      : `<div class="field" style="padding:0 14px 10px"><label>Сумма</label><input id="crypto-amt" type="text" inputmode="decimal" data-amount-input="true" data-amount-expr autocomplete="off" placeholder="0.00" value="${S.incMeta.cryptoAmt||""}" oninput="setIncomeAmountField('cryptoAmt', this)"></div>`;
    return `<div class="scard"><div class="shead">Данные перевода</div>
      ${fields}
      ${renderIncomeRequisitePicker()}
      <div style="padding:8px 14px 0;font-size:11px;color:var(--hint)">Скрин можно прикрепить по желанию</div>
      ${renderIncomeSplitToggle()}
      ${renderIncomeScreenAttachButton({ wrapStyle: "padding:10px 14px 0" })}
      <button class="okbtn" onclick="iSave()" ${S.incScreenUploading?"disabled":""}>${S.incSplit?"Отправить разделённый чек":"Отправить админу на подтверждение"}</button>
    </div>`;
  }
  return `<div style="padding:14px;font-size:12px;color:var(--hint)">Выберите параметры выше</div>`;
}

const LATE_INCOME_BUSINESS_TZ = "Europe/Kyiv";

function _pad2(v){ return String(v).padStart(2, "0"); }
function _dateToYmd(dt){ return `${dt.getFullYear()}-${_pad2(dt.getMonth()+1)}-${_pad2(dt.getDate())}`; }
function _timeToHm(dt){ return `${_pad2(dt.getHours())}:${_pad2(dt.getMinutes())}`; }
function _mskNowParts(){
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LATE_INCOME_BUSINESS_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type)=>parts.find((p)=>p.type === type)?.value || "";
  return {
    maxDate: `${get("year")}-${get("month")}-${get("day")}`,
    maxTime: `${get("hour")}:${get("minute")}`,
  };
}
function _normalizeLateIncomeBounds(raw){
  if(!raw) return null;
  const maxDate = String(raw.max_date || raw.maxDate || "").trim();
  if(!maxDate) return null;
  return {
    minDate: String(raw.min_date || raw.minDate || "").trim(),
    maxDate,
    maxTime: String(raw.max_time || raw.maxTime || "").trim(),
    monthLabel: String(raw.month_label || raw.monthLabel || "").trim(),
    timezone: String(raw.timezone || LATE_INCOME_BUSINESS_TZ).trim(),
  };
}
function _lateIncomeBounds(){
  const vmBounds = _normalizeLateIncomeBounds(window.MiniAppStore?.getScreenVm?.("income")?.late_income_bounds);
  if(vmBounds) return vmBounds;
  const cached = _normalizeLateIncomeBounds(S.lateIncomeBoundsCache);
  if(cached) return cached;
  const msk = _mskNowParts();
  return {
    minDate: "",
    maxDate: msk.maxDate,
    maxTime: msk.maxTime,
    monthLabel: "",
    timezone: LATE_INCOME_BUSINESS_TZ,
  };
}
function _defaultLateIncomeDraft(){
  const bounds = _lateIncomeBounds();
  return {
    date: bounds.maxDate,
    time: bounds.maxTime,
  };
}
function _lateIncomeOccurredAtIso(dateVal, timeVal){
  const date = String(dateVal || "").trim();
  const time = String(timeVal || "").trim();
  if(!date || !time) return "";
  const hm = time.length === 5 ? `${time}:00` : time;
  return `${date}T${hm}${_businessUtcOffset(date, hm)}`;
}
function _businessUtcOffset(date, hm){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})/.exec(hm);
  if(!m || !t) return "+00:00";
  const wall = Date.UTC(+m[1], +m[2]-1, +m[3], +t[1], +t[2], 0);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: LATE_INCOME_BUSINESS_TZ, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const offsetAt = (utcMs)=>{
    const p = Object.fromEntries(fmt.formatToParts(new Date(utcMs)).map((x)=>[x.type, x.value]));
    return Math.round((Date.UTC(+p.year, +p.month-1, +p.day, +p.hour, +p.minute, 0) - utcMs) / 60000);
  };
  let off = offsetAt(wall);
  off = offsetAt(wall - off * 60000);
  const sign = off < 0 ? "-" : "+";
  const abs = Math.abs(off);
  return `${sign}${_pad2(Math.floor(abs/60))}:${_pad2(abs%60)}`;
}
async function _loadLateIncomeBounds(){
  try{
    if(typeof IncomeApi !== "undefined" && IncomeApi.lateIncomeBounds){
      const r = await IncomeApi.lateIncomeBounds();
      const data = await r.json().catch(()=>({}));
      if(r.ok && data.ok){
        S.lateIncomeBoundsCache = {
          minDate: data.min_date || "",
          maxDate: data.max_date || "",
          maxTime: data.max_time || "",
          monthLabel: data.month_label || "",
          timezone: data.timezone || LATE_INCOME_BUSINESS_TZ,
        };
        return;
      }
    }
  }catch(_e){}
  S.lateIncomeBoundsCache = null;
}
function _lateIncomeValidationMessage(error, details){
  if(error === "late_income_datetime_required") return "Укажите дату и время долета";
  if(error === "invalid_late_income_datetime") return "Некорректные дата или время долета";
  if(error === "late_income_datetime_in_future") return "Дата/время долета не могут быть из будущего";
  if(error === "late_income_out_of_current_month" || error === "late_income_out_of_current_payroll_period"){
    const label = (details && (details.month_label || details.period_label)) ? ` (${details.month_label || details.period_label})` : "";
    return `Дата долета больше не ограничена текущим месяцем${label}. Обновите miniapp и попробуйте снова.`;
  }
  return error || "не удалось сохранить";
}
function _screenUploadErrorMessage(error, status){
  if(error === "storage_write_failed") return "сервер не может сохранить скрин: напишите админу";
  if(error === "screen_required") return "файл не выбран";
  if(error === "invalid_file_type") return "неверный формат (нужно изображение)";
  if(error === "empty_file") return "пустой файл";
  if(error === "file_too_large") return "файл слишком большой (макс. 25 МБ)";
  if(error === "operator_id_required") return "не выбран оператор";
  if(error === "not an operator") return "нет прав оператора";
  if(error) return error;
  if(status) return `ошибка сервера (${status})`;
  return "не загружен";
}
function _validateLateIncomeDraft(dateRaw, timeRaw){
  const bounds = _lateIncomeBounds();
  const dateVal = (dateRaw || "").trim();
  const timeVal = (timeRaw || "").trim();
  if(!dateVal || !timeVal){
    return { ok:false, error:"Укажите дату и время долета" };
  }
  if(dateVal > bounds.maxDate){
    return { ok:false, error:"Дата долета не может быть в будущем" };
  }
  if(dateVal === bounds.maxDate && bounds.maxTime && timeVal > bounds.maxTime){
    return { ok:false, error:"Время долета не может быть в будущем" };
  }
  return { ok:true, lateIncomeOccurredAt:_lateIncomeOccurredAtIso(dateVal, timeVal) };
}

function _shiftBannerActionBtns(primaryBtnHtml){
  const reqBtn = !S.isAdmin
    ? `<button type="button" onclick="openOperatorCryptoRequisites()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer;white-space:nowrap">Реквизиты</button>`
    : "";
  return `<div style="display:flex;gap:6px;flex-shrink:0;align-items:center">${reqBtn}${primaryBtnHtml}</div>`;
}
function renderOperatorCryptoRequisitesOverlayShell(){
  return `<div class="operator-req-modal card" onclick="event.stopPropagation()">
    <div class="operator-req-modal-head">
      <div class="operator-req-modal-title">Реквизиты Crypto</div>
      <button type="button" class="operator-req-modal-close" onclick="closeOperatorCryptoRequisites()">Закрыть</button>
    </div>
    <div id="operator-req-overlay-list" class="operator-req-list">${typeof renderOperatorCryptoRequisitesListHtml==="function"?renderOperatorCryptoRequisitesListHtml():""}</div>
  </div>`;
}
function mountOperatorRequisitesOverlay(){
  let el = document.getElementById("operator-req-overlay");
  if(!el){
    el = document.createElement("div");
    el.id = "operator-req-overlay";
    el.className = "operator-req-overlay";
    el.addEventListener("click", (e)=>{ if(e.target===el) closeOperatorCryptoRequisites(); });
    document.body.appendChild(el);
  }
  el.innerHTML = renderOperatorCryptoRequisitesOverlayShell();
  el.classList.add("open");
  document.body.classList.add("operator-req-overlay-open");
}
function repaintOperatorRequisitesOverlay(){
  if(!S.operatorRequisitesOpen) return;
  const list = document.getElementById("operator-req-overlay-list");
  if(list && typeof renderOperatorCryptoRequisitesListHtml==="function"){
    list.innerHTML = renderOperatorCryptoRequisitesListHtml();
  }
}
function closeOperatorCryptoRequisites(){
  S.operatorRequisitesOpen = false;
  const el = document.getElementById("operator-req-overlay");
  if(el) el.classList.remove("open");
  document.body.classList.remove("operator-req-overlay-open");
}
async function openOperatorCryptoRequisites(){
  if(S.isAdmin) return;
  S.operatorRequisitesOpen = true;
  try{
    if(typeof loadPaymentRequisites==="function") await loadPaymentRequisites(false);
  }catch(_e){}
  mountOperatorRequisitesOverlay();
}
function _activeShiftStartMs(){
  if(typeof normalizeShiftStartMs === "function"){
    const fromState = normalizeShiftStartMs(S.shiftStart);
    if(fromState != null) return fromState;
  }else{
    const raw = S.shiftStart;
    if(raw != null && raw !== ""){
      if(typeof raw === "number" && !isNaN(raw)) return raw;
      const ts = new Date(raw).getTime();
      if(!isNaN(ts)) return ts;
    }
  }
  const vm = typeof getIncomeScreenVmFull === "function" ? getIncomeScreenVmFull() : null;
  const started = vm?.shift?.session?.started_at || S.shiftSession?.started_at;
  if(started && typeof normalizeShiftStartMs === "function") return normalizeShiftStartMs(started);
  if(started){
    const ts = new Date(started).getTime();
    return isNaN(ts) ? null : ts;
  }
  return null;
}

function renderShiftBanner(){
  const shiftStartMs = _activeShiftStartMs();
  if(S.shiftClosePending){
    return `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.24)">
      <span style="font-size:22px">⏳</span>
      <div style="flex:1"><div style="font-size:13px;font-weight:700;color:var(--c-fbbf24,#fbbf24)">Закрытие смены на проверке</div>
      <div style="font-size:11px;color:var(--hint);margin-top:2px">Новую смену можно открыть после подтверждения админа</div></div>
      ${_shiftBannerActionBtns(`<button onclick="toast('Ожидается подтверждение админа')" style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.28);color:var(--c-fbbf24,#fbbf24);font-size:12px;font-weight:700;padding:8px 14px;border-radius:10px;cursor:pointer">Ожидание</button>`)}
    </div>`;
  }
  if(!shiftStartMs){
    return `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;padding:12px 14px">
      <span style="font-size:22px">🕒</span>
      <div style="flex:1"><div style="font-size:13px;font-weight:600">Смена не начата</div>
      <div style="font-size:11px;color:var(--hint);margin-top:2px">Отметьте старт, чтобы считалось время онлайн</div></div>
      ${_shiftBannerActionBtns(`<button onclick="toggleShift()" style="background:rgba(74,222,128,.15);border:1px solid rgba(74,222,128,.35);color:var(--green);font-size:12px;font-weight:700;padding:8px 14px;border-radius:10px;cursor:pointer">Начать смену</button>`)}
    </div>`;
  }
  const ms=Date.now()-shiftStartMs;
  const h=Math.floor(ms/3600000), m=Math.floor((ms%3600000)/60000);
  return `<div class="card" style="margin-bottom:10px;display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(74,222,128,.07);border:1px solid rgba(74,222,128,.2)">
    <span class="online-dot"></span>
    <div style="flex:1"><div style="font-size:13px;font-weight:600;color:var(--green)">Смена идёт</div>
    <div style="font-size:11px;color:var(--hint);margin-top:2px">${h}ч ${m<10?"0"+m:m}м · старт в ${new Date(shiftStartMs).toTimeString().slice(0,5)}</div></div>
    ${_shiftBannerActionBtns(`<button onclick="toggleShift()" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.3);color:var(--red);font-size:12px;font-weight:700;padding:8px 14px;border-radius:10px;cursor:pointer">Закончить</button>`)}
  </div>${_shiftKpiBlock()}`;
}

// Spec item 9: «Зафиксировать KPI» stays on the income screen until the end of the shift.
function _shiftKpiBlock(){
  if(S.isAdmin || typeof shiftKpiButtonHtml !== "function") return "";
  if(Date.now() - (S.__shiftKpiCheckedAt || 0) > 60000){
    S.__shiftKpiCheckedAt = Date.now();
    setTimeout(()=>checkShiftKpi({ popup: false }), 0);
  }
  return shiftKpiButtonHtml();
}

function toggleShift(){
  if(!_activeShiftStartMs()){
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
    ? `<button class="sheetbtn" onclick="popSubpage();renderIncome()" style="${btn}">Готово</button>`
    : `<button class="sheetbtn" onclick="confirmShiftClose()" ${disabledAttr} style="${btn};${disabledStyle}">${closingNow?"Закрываю...":"Закрыть смену"}</button>`;
  openJournalSubpage("shift-close", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:15px;font-weight:800">Закрытие смены</div>
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Стандартные оплаты сверяются по скринам при внесении дохода. Закрытие смены только фиксирует время.</div>
    </div>
    <div class="journal-list">
      ${busyHtml}
      ${noticeHtml}
      <div style="background:var(--wa-30);border:1px solid var(--wa-80);border-radius:12px;padding:14px 12px;text-align:center">
        <div style="font-size:32px;margin-bottom:8px">🔴</div>
        <div style="font-size:14px;font-weight:800">Завершить текущую смену?</div>
        <div style="font-size:12px;color:var(--hint);margin-top:5px">После подтверждения можно будет открыть новую смену.</div>
      </div>
    </div>
    <div class="journal-footer" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--wa-60)">
      ${footerBtns}
    </div>
  </div>`);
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
    if(typeof patchIncomeScreenShift === "function"){
      patchIncomeScreenShift(d.session || null, d.pending_close || null);
    }else{
      S.shiftStart = d.session?.started_at ? new Date(d.session.started_at).getTime() : Date.now();
      if(typeof applyIncomeShiftSession === "function"){
        applyIncomeShiftSession({
          session: d.session || null,
          pending_close: d.pending_close || null,
        }, { force: true });
      }
    }
    closeSheet();
    toast(d.already_open ? "Смена уже идёт" : "Смена начата ✓");
    pushNotif("Смена начата: удачного дня!","success","🟢");
    renderIncome();
  }catch(e){
    toast("Ошибка соединения");
  }
}

async function confirmShiftClose(){
  if(S.shiftCloseLoading) return;
  // Spec item 9: one reminder to fix the shift KPI when "Закончить смену" is pressed.
  if(typeof beforeShiftClose === "function" && beforeShiftClose(()=>confirmShiftClose())) return;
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
    if(typeof patchIncomeScreenShift === "function"){
      patchIncomeScreenShift(null, null, { force: true, allowClear: true });
    }else{
      S.shiftStart=null;
      S.shiftSession=null;
    }
    S.shiftCloseLoading=false;
    S.shiftCloseDone=true;
    S.shiftCloseNotice={type:"success", text:`Смена закрыта (${h}ч ${String(m).padStart(2,"0")}м)`};
    await (typeof loadShiftsDomain === "function" ? loadShiftsDomain(true) : loadShifts());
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

function incomeInsightBannersHtml(){
  const op=getCurrentOperator();
  if(!S.isAdmin && op && !operatorHasTeam(op)) return "";
  return `<div id="insight-banners-income" class="insight-banners-stack"></div>`;
}

function mountIncomeInsightBanners(){
  const el=findInsightBannerMount("insight-banners-income") || document.getElementById("insight-banners-income");
  if(!el || typeof renderInsightBanners!=="function") return;
  const op=getCurrentOperator();
  if(!S.isAdmin && op && !operatorHasTeam(op)) return;
  const tm=getOperatorTeamMember(op);
  const teamId=tm && tm.team ? tm.team.id : null;
  renderInsightBanners(el, { page:"income", teamId, mountId:"insight-banners-income", immediate:true });
}

function finalizeIncomeInsightBanners(el, savedBanners, hadCarousel){
  // Для оператора всегда монтируем баннеры заново.
  // Сохранение старого DOM баннеров тянуло за собой старое состояние карусели
  // после перерендера формы доходов и из-за этого оператор видел "старое" поведение.
  void savedBanners;
  void hadCarousel;
  mountIncomeInsightBanners();
}

function _ensureIncomeScreenHydration(){
  if(S.__incomeScreenHydratePromise) return S.__incomeScreenHydratePromise;
  const hasFullVm = typeof getIncomeScreenVmFull === "function" && !!getIncomeScreenVmFull();
  if(hasFullVm) return null;
  const qc = window.MiniAppQueryClient;
  const incomeTtl = window.MiniAppDomainRegistry?.get?.("screenIncome")?.ttlMs || 30000;
  if(qc?.isFresh?.("screen:income", incomeTtl)){
    const cached = qc.getData("screen:income");
    if(cached?.ok){
      window.MiniAppStore?.setScreenData?.("income", cached);
      return null;
    }
  }
  const loadIncomeScreen = typeof loadIncomeScreenFast === "function"
    ? ()=>loadIncomeScreenFast({ force: false, keepStale: true })
    : (typeof loadScreenData === "function" ? ()=>loadScreenData("income", { force: false, keepStale: true }) : null);
  if(!loadIncomeScreen) return null;
  S.__incomeScreenHydratePromise = loadIncomeScreen()
    .then(()=>{
      if(S.page === "income" && !(typeof _isIncomeWizardFieldFocused === "function" && _isIncomeWizardFieldFocused())) renderIncome();
    })
    .catch(()=>{
      if(S.page === "income" && !(typeof _isIncomeWizardFieldFocused === "function" && _isIncomeWizardFieldFocused())) renderIncome();
    })
    .finally(()=>{
      S.__incomeScreenHydratePromise = null;
    });
  return S.__incomeScreenHydratePromise;
}

function _isIncomeWizardFieldFocused(){
  const active = document.activeElement;
  if(!active || !active.matches("input, textarea, select")) return false;
  return !!active.closest("#page-income .income-entry-panel, #page-income .income-wizard-body");
}

function _flushDeferredIncomeRender(){
  if(!S.__incomeRenderDeferred || S.page !== "income") return;
  if(_isIncomeWizardFieldFocused()) return;
  S.__incomeRenderDeferred = false;
  renderIncome();
}

function _installIncomeFormFocusGuard(){
  if(window.__incomeFormFocusGuardInstalled) return;
  window.__incomeFormFocusGuardInstalled = true;
  document.addEventListener("focusout", ()=>{
    if(!S.__incomeRenderDeferred || S.page !== "income") return;
    setTimeout(_flushDeferredIncomeRender, 0);
  }, true);
}
_installIncomeFormFocusGuard();

function renderIncomeForm(el){
  if(!el) return;
  const loadErr = typeof screenLoadError === "function" ? screenLoadError("income") : null;
  if(loadErr){
    el.innerHTML = typeof screenErrorHtml === "function"
      ? screenErrorHtml("income", "Страница доходов", loadErr)
      : `<div class="card" style="margin:12px;text-align:center;color:var(--hint)">Не удалось загрузить доходы</div>`;
    return;
  }
  const incomeVm = typeof getIncomeRenderContext === "function"
    ? getIncomeRenderContext()
    : (typeof getIncomeScreenVm === "function" ? getIncomeScreenVm() : { ok: true, people: { models: [] }, totals: { today: {} } });
  const savedBanners=el.querySelector("#insight-banners-income");
  const hadCarousel=savedBanners && savedBanners.querySelector(".insight-carousel");
  if(savedBanners) savedBanners.remove();
  // Баннер смены
  const shiftHtml=renderShiftBanner();
  const op = getCurrentOperator();

  if(!S.isAdmin && op && !operatorHasTeam(op)){
    el.innerHTML = shiftHtml + `<div class="card" style="padding:16px 14px;text-align:center;border-color:rgba(248,113,113,.28);background:rgba(248,113,113,.08)">
      <div style="font-size:28px;margin-bottom:8px">👥</div>
      <div style="font-size:14px;font-weight:800;margin-bottom:6px">Вы не в команде</div>
      <div style="font-size:12px;color:var(--hint);line-height:1.45">Внесение доходов доступно только после добавления в команду. Попросите тимлида или овнера добавить вас в состав.</div>
    </div>`;
    return;
  }

  const shiftStartMs = _activeShiftStartMs();
  const incomeToggle = !S.isAdmin ? renderIncomeEntryToggle() : "";
  const incomeExpanded = S.isAdmin || isIncomeFormExpanded();
  // Без открытой смены оператор может внести только долет.
  if(!S.isAdmin && !shiftStartMs && !S.lateIncomeMode){
    const noShiftCard = incomeExpanded ? `<div class="income-entry-panel"><div class="card" style="padding:14px;text-align:center">
      <div style="font-size:30px;margin-bottom:6px">🕒</div>
      <div style="font-size:14px;font-weight:800;margin-bottom:4px">Смена не открыта</div>
      <div style="font-size:12px;color:var(--hint)">Чтобы вносить доходы, сначала откройте смену кнопкой выше.</div>
      <button onclick="startLateIncome()" style="margin-top:12px;width:100%;background:rgba(74,222,128,.14);border:1px solid rgba(74,222,128,.32);color:var(--green);border-radius:12px;padding:11px 14px;font-size:13px;font-weight:900;cursor:pointer">Внести долет</button>
    </div></div>` : "";
    el.innerHTML = shiftHtml + incomeToggle + noShiftCard + incomeInsightBannersHtml();
    finalizeIncomeInsightBanners(el, savedBanners, hadCarousel);
    return;
  }

  // История последних записей
  const latest=_incomeTodayRows().slice(0,10);
  const lateIncomeBounds = _lateIncomeBounds();
  const lateTimeMaxAttr = (S.lateIncomeDate || "") === lateIncomeBounds.maxDate ? ` max="${lateIncomeBounds.maxTime}"` : "";
  const lateIncomeNote=(!S.isAdmin && !shiftStartMs && S.lateIncomeMode)
    ? `<div style="background:rgba(74,222,128,.08);border:1px solid rgba(74,222,128,.24);color:var(--green);border-radius:12px;padding:10px 12px;margin-bottom:10px;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span>Долет вне смены</span>
        <button onclick="resetIncomeFlow()" style="background:var(--wa-60);border:1px solid var(--wa-120);color:var(--hint);border-radius:8px;padding:5px 8px;font-size:11px;font-weight:800;cursor:pointer">Отмена</button>
      </div>`
    : "";
  const lateIncomeDatetimeHtml=(!S.isAdmin && S.lateIncomeMode)
    ? `<div class="card" style="padding:12px;margin-bottom:10px;border-color:rgba(245,158,11,.24);background:rgba(245,158,11,.06)">
        <div style="font-size:11px;font-weight:900;color:var(--c-fbbf24,#fbbf24);text-transform:uppercase;margin-bottom:8px">Когда деньги реально поступили</div>
        <div style="font-size:11px;color:var(--hint);margin-bottom:8px">Укажите, когда деньги реально поступили. Если период уже выплачен, система сформирует доплату.</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <input id="late-income-date" type="date" max="${lateIncomeBounds.maxDate}" value="${S.lateIncomeDate||""}" oninput="S.lateIncomeDate=this.value" style="width:100%;background:var(--wa-70);border:1px solid var(--wa-120);color:var(--text);border-radius:10px;padding:10px;font-size:13px;font-weight:800;outline:none">
          <input id="late-income-time" type="time"${lateTimeMaxAttr} value="${S.lateIncomeTime||""}" oninput="S.lateIncomeTime=this.value" style="width:100%;background:var(--wa-70);border:1px solid var(--wa-120);color:var(--text);border-radius:10px;padding:10px;font-size:13px;font-weight:800;outline:none">
        </div>
      </div>`
    : "";
  const histHtml=`<div class="card income-today" style="margin-bottom:10px;padding:10px 12px">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <div class="ct" style="margin-bottom:0">Последние записи сегодня</div>
      <button onclick="toggleIncomeHistory()" style="background:var(--wa-60);border:1px solid var(--wa-80);color:var(--text);font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">${S.incomeHistoryOpen?"Скрыть":"Открыть"}</button>
    </div>
    ${S.incomeHistoryOpen?latest.map((h,i)=>{
      // Кнопка «Повтор» отключена для оператора (Последние записи сегодня)
      // ${["standard","kpi"].includes(typeId)?`<button onclick="quickRepeat(${i})" ...>Повтор</button>`:""}
      const typeId = (h.typeId||"").trim();
      const isCompact = (typeId==="kpi" || typeId==="alt");
      const st = String(h.status || "").toLowerCase();
      const canCancelIncome = !["rejected","cancelled","canceled","cancel_requested"].includes(st);
      if(!isCompact){
        const note = _parseIncomeNote(h.note || h.meta?.note || "");
        return `<div class="hist-row">
          <div style="flex:1">
            <div style="font-size:13px;font-weight:600">${h.model} · ${h.subtype?h.subtype+" · ":""}${h.type}</div>
            <div class="hist-sub">${h.time} · ${incomeStatusBadgeHtml(h.status)}${h.metaLabel?` · ${h.metaLabel}`:""}</div>
            ${renderIncomeNoteDetails(note, {margin:"6px 0 0", size:"10px", requisite:h.meta?.requisite})}
            ${typeof rejectReasonHtml === "function" ? rejectReasonHtml(h, {size:"10px"}) : ""}
          </div>
          <div class="hist-amt">${h.amt>0?fmtPay(h.amt):"-"}</div>
          ${h.screenToken?`<button onclick="openIncomeScreen('${h.screenToken}')" style="background:rgba(37,99,235,.15);border:1px solid rgba(37,99,235,.3);color:var(--blue);font-size:11px;font-weight:600;padding:5px 9px;border-radius:8px;cursor:pointer;margin-left:6px">Скрин</button>`:""}
          ${canCancelIncome?`<button onclick="showCancelIncomeSheet(${i})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:11px;font-weight:600;padding:5px 9px;border-radius:8px;cursor:pointer;margin-left:6px">Отменить</button>`:""}
        </div>`;
      }
      const note = _parseIncomeNote(h.note || h.meta?.note || "");
      const amountText = typeId==="kpi" ? "KPI" : (h.amt>0 ? fmtPay(h.amt) : "-");
      const amountColor = typeId==="kpi" ? "var(--c-c4b5fd,#c4b5fd)" : "var(--green)";
      return `<div style="background:var(--wa-30);border:1px solid var(--wa-80);border-radius:12px;padding:9px 10px;margin-top:8px">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h.model || "-"} · ${h.subtype || h.type || "-"}</div>
            <div style="font-size:11px;color:var(--hint);margin-top:2px">${h.time} · ${incomeStatusBadgeHtml(h.status)}</div>
          </div>
          <div style="font-size:16px;font-weight:900;color:${amountColor};line-height:1;white-space:nowrap">${amountText}</div>
        </div>
        ${renderIncomeNoteDetails(note, {margin:"6px 0 0", size:"10px", requisite:h.meta?.requisite})}
        ${typeof rejectReasonHtml === "function" ? rejectReasonHtml(h, {size:"10px"}) : ""}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
          ${h.screenToken?`<button onclick="openIncomeScreen('${h.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
          ${canCancelIncome?`<button onclick="showCancelIncomeSheet(${i})" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Отменить</button>`:""}
        </div>
      </div>`;
    }).join(""):""}
    <div style="font-size:11px;color:var(--hint);text-align:center;padding:6px 0 0">Подтверждено сегодня: <b style="color:var(--green)">${fmtA(Number(incomeVm.totals?.today?.approved_amount || 0))}</b></div>
  </div>`;

  const wizardFoot = (S.incMod || S.incType)
    ? `<button onclick="resetIncomeFlow()" style="background:none;border:none;color:var(--hint);font-size:13px;padding:8px;width:100%;cursor:pointer">Начать заново</button>`
    : "";
  const wizardHtml = renderIncomeWizardShell(renderIncomeStepBody(), wizardFoot);
  const incomeBody = S.isAdmin || incomeExpanded
    ? `<div class="income-entry-panel">${lateIncomeNote}${lateIncomeDatetimeHtml}${wizardHtml}</div>`
    : "";

  el.innerHTML=shiftHtml+histHtml+incomeToggle+incomeBody+incomeInsightBannersHtml();
  finalizeIncomeInsightBanners(el, savedBanners, hadCarousel);
}

function checkAmtWarn(inp){
  const v=window.OfAmountExpr ? (OfAmountExpr.read(inp)||0) : (parseFloat(inp.value)||0);
  const warn=document.getElementById("amt-warn");
  if(v>5000){ inp.classList.add("warn"); warn.style.display="flex"; }
  else { inp.classList.remove("warn"); warn.style.display="none"; }
}

async function startLateIncome(){
  S.incomeFormOpen = true;
  S.lateIncomeMode=true;
  S.incMod=null; S.incType=null; S.incSub=null; S.incMeta={};
  _resetIncomeScreenDraft();
  S.incSaving=false;
  S.incSplit=false; S.incSplitWith=""; S.incSplitWithName="";
  renderIncome();
  Promise.resolve(typeof loadIncomeScreenFast === "function"
    ? loadIncomeScreenFast({ force: false, keepStale: true })
    : null).catch(()=>null);
  await _loadLateIncomeBounds();
  const draft = _defaultLateIncomeDraft();
  S.lateIncomeDate = draft.date;
  S.lateIncomeTime = draft.time;
  renderIncome();
}

function quickRepeat(i){
  const h=_incomeRecentRows().slice(0,10)[i];
  toast(`Повтор: ${h.model} · ${h.type} → введите сумму`);
  const pickList = getIncomeModelsForSelect();
  const m=pickList.find(x=>x.name===h.model)||pickList[0];
  if(!m){ toast("Нет доступных моделей"); return; }
  S.incMod={id:m.id,name:m.name,_uuid:m._uuid};
  S.incType={id:h.typeId||"standard",label:h.type||incomeEntryTypeLabel(h.typeId||"standard")};
  S.incSub=h.subtypeId?{id:h.subtypeId,label:h.subtype||"",icon:h.subtypeIcon||"•"}:null;
  S.incMeta={};
  _resetIncomeScreenDraft();
  renderIncome();
  setTimeout(()=>{
    const a=document.getElementById("amt-input");
    if(a && h.amt){ a.value=h.amt; a.focus(); }
  },100);
}

function showCancelIncomeSheet(i){
  const h=_incomeTodayRows().slice(0,10)[i];
  if(!h) return;
  showSheet(`<h3>Отменить запись?</h3>
    <div style="background:var(--wa-40);border-radius:12px;padding:12px;margin-bottom:12px">
      <div style="font-size:13px;font-weight:700">${h.model} · ${h.subtype?h.subtype+" · ":""}${h.type}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${h.time} · ${h.amt>0?fmtPay(h.amt):"-"}</div>
    </div>
    <div class="field">
      <label>Комментарий / причина удаления</label>
      <input type="text" id="cancel-income-comment" placeholder="Опишите причину">
    </div>
    <button class="sheetbtn" style="background:rgba(248,113,113,.18);border:1px solid rgba(248,113,113,.35);color:var(--red)" onclick="confirmCancelIncome(${i})">Подтвердить отмену</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

// Zone B — operator income UI (VM only for entry lists; Zone C for admin approve notifications).
async function confirmCancelIncome(i){
  const comment=document.getElementById("cancel-income-comment")?.value?.trim()||"";
  if(!comment){ toast("Нужно указать комментарий"); return; }
  const h=_incomeTodayRows().slice(0,10)[i];
  if(!h) return;
  if(!h._uuid){ toast("Нельзя отменить локальную запись"); return; }
  try{
    const r = await IncomeApi.cancel(h._uuid, { comment });
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось отменить")); return; }
    if(S.isAdmin){
      await Promise.all([
        typeof loadScreenData === "function" ? loadScreenData("income", { force: true, keepStale: true }) : null,
        typeof loadIncomeHistoryDomain === "function" ? loadIncomeHistoryDomain(true) : loadIncomeHistory(),
        typeof loadNotificationsDomain === "function" ? loadNotificationsDomain(true) : loadAdminNotifications(),
      ].map(p=>Promise.resolve(p).catch(()=>null)));
    }else{
      await (typeof refreshOperatorIncomeScreen === "function" ? refreshOperatorIncomeScreen() : null);
    }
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
        <div style="background:var(--wa-40);border-radius:10px;padding:10px">
          <div style="font-size:10px;color:var(--hint);text-transform:uppercase;font-weight:800;margin-bottom:4px">Введено</div>
          <div style="font-size:20px;font-weight:900;color:var(--red)">${fmtPay(parseFloat(review?.entered_total||0))}</div>
        </div>
        <div style="background:var(--wa-40);border-radius:10px;padding:10px">
          <div style="font-size:10px;color:var(--hint);text-transform:uppercase;font-weight:800;margin-bottom:4px">OCR найдено</div>
          <div style="font-size:20px;font-weight:900;color:var(--green)">${fmtPay(parseFloat(review?.detected_total||0))}</div>
        </div>
      </div>
      ${review?.ocr_error?`<div style="font-size:11px;color:var(--red);margin-top:8px">OCR: ${review.ocr_error}</div>`:""}
      ${amountChips}
    </div>
    <button class="sheetbtn" onclick="closeSheet()">Исправить сумму или скрин</button>
    <button class="sheetbtn cancel" style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.28);color:var(--c-fbbf24,#fbbf24)" onclick="closeSheet();iSave(true)">Отправить админу на ручное подтверждение</button>`);
}

function getIncomeSplitCandidates(){
  const me = String(S.operatorId || "");
  // Spec item 11 (when the owner switched it on): anyone in the agency, grouped by team, own team first.
  const agency = window.MiniAppStore?.getScreenVm?.("income")?.split_candidates;
  if(!S.isAdmin && Array.isArray(agency) && agency.length){
    return agency.filter(m => String(m.operator_id || "") !== me);
  }
  const vmMembers = window.MiniAppStore?.getScreenVm?.("income")?.team?.members;
  if(!S.isAdmin && Array.isArray(vmMembers) && vmMembers.length){
    return vmMembers.filter(m => String(m.operator_id || "") !== me);
  }
  const d = (typeof getLoadedTeamDashboard === "function" ? getLoadedTeamDashboard() : S.teamDashboard) || {};
  for(const t of (d.teams || [])){
    const members = t.members || [];
    if(members.some(m => String(m.operator_id) === me)){
      return members.filter(m => String(m.operator_id) !== me);
    }
  }
  return [];
}
// Ticking «Разделить чек» opens the list at once; the chosen colleague's name is shown under the tick.
function renderIncomeSplitToggle(){
  const name = String(S.incSplitWithName || "");
  return `<label style="display:flex;align-items:center;gap:8px;padding:0 14px ${S.incSplit ? 2 : 8}px;font-size:12px;font-weight:700;color:var(--text);cursor:pointer">
        <input type="checkbox" ${S.incSplit?"checked":""} onchange="toggleIncomeSplit(this.checked)" style="width:16px;height:16px">
        Разделить чек с коллегой из команды
      </label>
      ${S.incSplit ? `<button type="button" class="split-with" onclick="showIncomeSplitPartnerSheet()" style="display:block;width:100%;text-align:left;background:none;border:0;padding:0 14px 10px 38px;font-size:12px;color:${name ? "var(--text)" : "var(--hint)"};cursor:pointer">${name ? `С кем: <b>${escapeHtml(name)}</b>` : "Выберите, с кем разделить"}</button>` : ""}`;
}
function toggleIncomeSplit(on){
  S.incSplit = !!on;
  if(!S.incSplit){ S.incSplitWith=""; S.incSplitWithName=""; renderIncome(); return; }
  if(!getIncomeSplitCandidates().length){ S.incSplit = false; renderIncome(); toast("В команде нет других операторов"); return; }
  renderIncome();
  showIncomeSplitPartnerSheet();
}
function cancelIncomeSplitPick(){
  closeSheet();
  if(!S.incSplitWith){ S.incSplit = false; S.incSplitWithName = ""; }
  renderIncome();
}
// Spec item 11: compact list grouped by team (own team first). Each team shows 5 people, the rest open with
// "Ещё N"; with many people a search field filters the whole agency.
const SPLIT_TEAM_VISIBLE = 5;
function showIncomeSplitPartnerSheet(){
  const rows = getIncomeSplitCandidates();
  if(!rows.length){ toast("В команде нет других операторов"); return; }
  S.__splitQ = "";
  S.__splitOpen = {};
  showSheet(`<h3>Разделить платёж</h3>
    ${rows.length > 8 ? `<input class="split-search" type="text" placeholder="Поиск по имени" oninput="S.__splitQ=this.value;_paintSplitList()">` : ""}
    <div id="split-list"></div>
    <button class="sheetbtn cancel" onclick="cancelIncomeSplitPick()">Отмена</button>`);
  _paintSplitList();
}
function _splitGroups(rows){
  const teams = [];
  rows.forEach(o=>{
    const key = String(o.team_id || "") || "-";
    let g = teams.find(x=>x.key === key);
    if(!g){ g = { key, name: o.team_name || (o.team_name === undefined ? "Моя команда" : "Без команды"), own: o.team_name === undefined || !!o.own_team, rows: [] }; teams.push(g); }
    g.rows.push(o);
  });
  return teams;
}
function _paintSplitList(){
  const box = document.getElementById("split-list");
  if(!box) return;
  const q = String(S.__splitQ || "").trim().toLowerCase();
  const all = getIncomeSplitCandidates();
  const rows = q ? all.filter(o=>String(o.name || o.display_name || "").toLowerCase().includes(q)) : all;
  if(!rows.length){ box.innerHTML = `<div class="split-empty">Никого не найдено</div>`; return; }
  const row = (o)=>{
    const id = String(o.operator_id || "");
    const name = String(o.name || o.display_name || "Оператор");
    const on = id && id === String(S.incSplitWith || "");
    return `<button type="button" class="split-row${on ? " on" : ""}" onclick="selectIncomeSplitPartner('${id.replace(/'/g,"&#39;")}','${name.replace(/\\/g,"").replace(/'/g,"&#39;")}')">
      ${typeof personAva === "function" ? personAva({ name: name.replace(/^[^\p{L}\p{N}]+/u, "") || name, color: o.avatar_color }, 26) : ""}
      <span class="split-name">${escapeHtml(name)}</span>
      <span class="split-pick">${on ? "✓" : ""}</span>
    </button>`;
  };
  box.innerHTML = _splitGroups(rows).map(g=>{
    const open = q || S.__splitOpen[g.key];
    const shown = open ? g.rows : g.rows.slice(0, SPLIT_TEAM_VISIBLE);
    const more = g.rows.length - shown.length;
    return `<div class="split-team-head">${escapeHtml(g.name)}${g.own ? " · моя" : ""} <span>${g.rows.length}</span></div>
      <div class="split-team">${shown.map(row).join("")}
        ${more > 0 ? `<button type="button" class="split-more" onclick="S.__splitOpen['${g.key.replace(/'/g,"&#39;")}']=1;_paintSplitList()">Ещё ${more}</button>` : ""}
      </div>`;
  }).join("");
}
window._paintSplitList = _paintSplitList;
function selectIncomeSplitPartner(id, name){
  S.incSplitWith = id;
  S.incSplitWithName = name;
  closeSheet();
  renderIncome();
}
function resetIncomeFlow(clearLateMode=true){
  S.incMod=null; S.incType=null; S.incSub=null; S.incMeta={};
  _resetIncomeScreenDraft();
  S.incSaving=false;
  S.incSplit=false; S.incSplitWith=""; S.incSplitWithName="";
  if(clearLateMode){
    S.lateIncomeMode=false;
    S.lateIncomeDate="";
    S.lateIncomeTime="";
  }
  renderIncome();
}
function toggleIncomeHistory(){ S.incomeHistoryOpen=!S.incomeHistoryOpen; renderIncome(); }

function isIncomeFormExpanded(){
  if(S.isAdmin) return true;
  return !!(S.incomeFormOpen || S.incMod || S.incType || S.lateIncomeMode);
}

function toggleIncomeFormOpen(){
  if(S.isAdmin) return;
  S.incomeFormOpen = !isIncomeFormExpanded();
  renderIncome();
  schedulePersist();
}

function renderIncomeEntryToggle(){
  const open = isIncomeFormExpanded();
  return `<button type="button" class="income-entry-toggle${open?" is-open":""}" onclick="toggleIncomeFormOpen()">
    <span>${open?"Скрыть внесение":"Внести доход"}</span>
    <span class="income-entry-toggle-chevron">${open?"▴":"▾"}</span>
  </button>`;
}
/** Platform picked in the income form (type button label); "OnlyFans" by default. */
function _incomePlatformLabel(){
  return (S.incType?.id === "standard" && S.incType.label) ? String(S.incType.label) : "OnlyFans";
}
/** entry_subtype for a platform entry: "" for OnlyFans (system platform), otherwise the platform name. */
function _incomePlatformSubtype(){
  const name = _incomePlatformLabel();
  const p = platformsList().find(x=>x.name === name);
  return (!p || p.isSystem || name === "OnlyFans") ? "" : name;
}
function iSetMod(id,name,uuid){
  const model = (getIncomeModelsForSelect() || []).find(m=>m.id===id || String(m._uuid)===String(uuid) || m.name===name)
    || MODELS.find(m=>m.id===id || String(m._uuid)===String(uuid) || m.name===name);
  if(!model){ toast("Модель не найдена"); return; }
  if(!S.isAdmin && !model.active){ toast("Модель отключена администратором"); return; }
  S.incMod={id:model.id,name:model.name,_uuid:model._uuid};
  S.incSub=null; S.incMeta={};
  _resetIncomeScreenDraft();
  renderIncome();
}
function iSetType(id,label){
  S.incType={id,label}; S.incSub=null; S.incMeta={};
  // The page list depends on the source: a page picked before that is not on this platform is dropped.
  if(S.incMod && !incomeModelsForSource().some(m=>String(m._uuid)===String(S.incMod._uuid))) S.incMod=null;
  _resetIncomeScreenDraft();
  renderIncome();
}
/** Pages for the chosen source: a platform shows only its pages; KPI and Crypto show all pages. */
function incomeModelsForSource(){
  const all = getIncomeModelsForSelect() || [];
  if(S.incType?.id !== "standard") return all;
  const name = String(S.incType.label || "OnlyFans");
  const platform = platformsList().find(p=>p.name === name);
  if(!platform || !platform.id) return all;
  return all.filter(m=>modelPlatformId(m) === String(platform.id));
}
function iSetSub(id,label,icon){ S.incSub={id,label,icon}; S.incMeta={}; _resetIncomeScreenDraft(); renderIncome(); }
function setIncomeMeta(key,val){
  S.incMeta[key]=val;
  if(key==="cryptoSub") S.incMeta.requisiteId="";
  renderIncome();
}
function sanitizeMoneyValue(raw){
  // Spec item 5: keep an expression (150+150) as typed; OfAmountExpr turns it into a number.
  if(window.OfAmountExpr && /[+\-*/()×÷−x:]/i.test(String(raw || "").replace(/^\s*\+/, ""))) return window.OfAmountExpr.sanitize(raw).replace(/\s+/g, "");
  let value = String(raw || "").replace(/,/g, ".").replace(/[^\d.]/g, "");
  const dotIndex = value.indexOf(".");
  if(dotIndex >= 0) value = value.slice(0, dotIndex + 1) + value.slice(dotIndex + 1).replace(/\./g, "");
  if(value.startsWith(".")) value = "0" + value;
  return value;
}
function setIncomeAmountField(key, input, warn=false){
  const value = sanitizeMoneyValue(input?.value || "");
  if(input && input.value !== value) input.value = value;
  S.incMeta[key] = value;
  if(warn && typeof checkAmtWarn === "function") checkAmtWarn(input);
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
    if(el) S.incMeta[key] = /amt/i.test(key) ? sanitizeMoneyValue(el.value||"") : (el.value||"").trim();
  });
  const lateDate=document.getElementById("late-income-date");
  const lateTime=document.getElementById("late-income-time");
  if(lateDate) S.lateIncomeDate=(lateDate.value||"").trim();
  if(lateTime) S.lateIncomeTime=(lateTime.value||"").trim();
}
function attachIncomeScreen(required){
  if(S.incScreenUploading) return;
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
  if(!file || S.incScreenUploading) return;
  S.incScreenUploading = true;
  S.incScreenAttached = false;
  S.incScreenToken = "";
  S.incScreenViewUrl = "";
  if(!_repaintIncomeScreenAttachButton()) renderIncome(true);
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
      toast("Ошибка скрина: "+_screenUploadErrorMessage(d.error, r.status));
      return;
    }
    S.incScreenAttached=true;
    S.incScreenToken=d.screen_token || "";
    S.incScreenViewUrl=d.view_url || (S.incScreenToken?IncomeApi.screenUrl(S.incScreenToken):"");
    toast(required?"Скрин прикреплён (обязательно)":"Скрин прикреплён");
  }catch(e){
    toast("Ошибка загрузки скрина");
  }finally{
    S.incScreenUploading = false;
    if(!_repaintIncomeScreenAttachButton()) renderIncome(true);
  }
}

function installIncomePasteHandler(){
  if(window.__incomePasteHandlerInstalled) return;
  window.__incomePasteHandlerInstalled = true;
  document.addEventListener("paste", async (event)=>{
    if(S.page!=="income") return;
    if(S.incScreenUploading) return;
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
  if(S.incScreenUploading){ toast("Дождитесь загрузки скрина"); return; }
  if(S.incSplit && !S.incSplitWith){ showIncomeSplitPartnerSheet(); return; }
  // Spec item 5: put calculated results into the amount fields; a broken expression blocks saving.
  const amountInputs=["amt-input","paypal-amt","card-amt","crypto-amt"].map(id=>document.getElementById(id)).filter(Boolean);
  if(window.OfAmountExpr && amountInputs.some(el=>Number.isNaN(OfAmountExpr.commit(el)))){ toast("Ошибка в сумме: проверьте выражение"); return; }
  syncIncomeDraftMeta();
  const readAmt=(v)=>window.OfAmountExpr ? (OfAmountExpr.read(v)||0) : (parseFloat(v)||0);
  const amt=readAmt(S.incMeta.stdAmt||document.getElementById("amt-input")?.value||"0");
  let historyAmt=amt;
  let subtypeLabel=S.incSub?.label||"";
  if(S.incType?.id==="standard") subtypeLabel=_incomePlatformSubtype();
  const meta={};

  if(!S.incMod){ toast("Выберите модель"); return; }
  if(!S.incType){ toast("Выберите тип"); return; }
  let lateIncomeOccurredAt="";
  if(S.lateIncomeMode){
    if(!S.lateIncomeDate || !S.lateIncomeTime){
      const draft = _defaultLateIncomeDraft();
      S.lateIncomeDate = draft.date;
      S.lateIncomeTime = draft.time;
    }
    const lateValidation = _validateLateIncomeDraft(S.lateIncomeDate, S.lateIncomeTime);
    if(!lateValidation.ok){ toast(lateValidation.error); return; }
    lateIncomeOccurredAt = lateValidation.lateIncomeOccurredAt;
  }
  if(S.incType.id==="standard" && amt<=0){ toast("Введите сумму"); return; }
  if(S.incType.id==="standard" && (!S.incScreenAttached || !S.incScreenToken)){ toast(`Нужно прикрепить скрин ${_incomePlatformLabel()}`); return; }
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
  const bonusExtras = {};
  if(S.incType.id==="kpi" && typeof kpiPayloadExtras === "function"){
    const bonusErr = kpiPayloadExtras(S.incSub, bonusExtras);
    if(bonusErr){ toast(bonusErr); return; }
    if(bonusExtras.note) meta.note = bonusExtras.note;
  }
  if(S.incType.id==="alt"){
    if(!S.incSub){ toast("Выберите способ оплаты"); return; }
    const req = ensureSelectedRequisite();
    if(!req){ toast("Нет активных реквизитов для выбранного типа"); return; }
    const mk = String(S.incSub.match_kind||"").trim();
    subtypeLabel = S.incSub.label || subtypeLabel;
    if(mk === "paypal" || S.incSub.id === "paypal"){
      const sender=document.getElementById("paypal-sender")?.value?.trim()||"";
      historyAmt=readAmt(document.getElementById("paypal-amt")?.value||"0");
      if(!sender || historyAmt<=0){ toast("Введите имя отправителя и сумму"); return; }
      meta.note=`paypal_sender:${sender}`;
    } else if(mk === "card" || S.incSub.id === "card"){
      historyAmt=readAmt(document.getElementById("card-amt")?.value||"0");
      const comment=document.getElementById("card-comment")?.value?.trim()||"";
      if(historyAmt<=0){ toast("Введите сумму"); return; }
      if(comment) meta.note=`card_comment:${comment}`;
    } else {
      historyAmt=readAmt(document.getElementById("crypto-amt")?.value||"0");
      if(historyAmt<=0){ toast("Введите сумму"); return; }
      subtypeLabel = S.incMeta.cryptoSub || S.incSub.match_value || S.incSub.label || subtypeLabel;
    }
    meta.requisite_id = req.id;
    if(S.incSub.groupId) meta.group_id = S.incSub.groupId;
  }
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
    split: !!(S.incSplit && (S.incType.id === "standard" || S.incType.id === "alt")),
    split_with_operator_id: S.incSplit ? (S.incSplitWith || "") : "",
  };
  if(bonusExtras.fan) payload.fan = bonusExtras.fan;
  if(bonusExtras.fan_reached_at) payload.fan_reached_at = bonusExtras.fan_reached_at;
  if(bonusExtras.fixation_id) payload.fixation_id = bonusExtras.fixation_id;
  if(payload.split && !payload.split_with_operator_id){ toast("Выберите оператора для разделения чека"); return; }
  try{
    S.incSaving=true;
    renderIncome();
    const r = await IncomeApi.create(payload, { timeoutMs: 90000 });
    const d = await r.json();
    if(!r.ok || !d.ok){ toast((typeof bonusError === "function" && bonusError(d.error)) || ("Ошибка: "+_lateIncomeValidationMessage(d.error, d.details))); return; }
    if(d.status==="review_required"){
      showStandardOcrReview(d.review || {});
      return;
    }
    if(d.entry && typeof mapIncomeEntryFromApi === "function"){
      if(S.isAdmin){
        const row = mapIncomeEntryFromApi(d.entry);
        const dupIdx = (INCOME_HISTORY || []).findIndex(h=>String(h._uuid)===String(row._uuid));
        if(dupIdx >= 0) INCOME_HISTORY.splice(dupIdx, 1);
        INCOME_HISTORY.unshift(row);
      }
    }
    S.incSaving = false;
    if(S.isAdmin){
      renderIncome();
      Promise.resolve(typeof loadIncomeHistoryDomain === "function" ? loadIncomeHistoryDomain(true) : loadIncomeHistory()).catch(()=>null);
      Promise.resolve(typeof loadNotificationsDomain === "function" ? loadNotificationsDomain(true) : loadAdminNotifications()).catch(()=>null);
    }else{
      await (typeof refreshOperatorIncomeScreen === "function" ? refreshOperatorIncomeScreen() : null);
      Promise.resolve(typeof refreshOperatorStatsScreen === "function" ? refreshOperatorStatsScreen() : null).catch(()=>null);
    }
    if(d.deduplicated){
      resetIncomeFlow();
      toast("Запись уже отправлена, дубликат не создан");
      return;
    }
    if(S.incType.id==="alt") pushNotif(`${S.incMod.name} · Crypto отправлено админу`, "success", "💸");
    else if(S.incType.id==="kpi") pushNotif(`${S.incMod.name} · ${subtypeLabel} сохранено`, "success", "🏆");
    else if(d.entry?.status==="pending_admin") pushNotif(`${S.incMod.name} · стандарт отправлен админу`, "success", "📨");
    else pushNotif(`${S.incMod.name} · ${S.incType.label} · ${fmtPay(historyAmt)} сохранено`, "success", "✅");
    const lateInfo = S.lateIncomeMode && lateIncomeOccurredAt ? ` (${lateIncomeOccurredAt.replace("T"," ")})` : "";
    const wasKpi = S.incType.id==="kpi";
    resetIncomeFlow();
    if(!S.isAdmin){
      if(wasKpi && typeof loadBonusMe === "function") loadBonusMe(true).catch(()=>null);
      // Spec item 9: the payment that brings the shift to $100 / $250 net opens the "fix KPI" window.
      else if(typeof checkShiftKpi === "function") checkShiftKpi({ popup: true });
    }
    toast((d.entry?.status==="pending_admin" ? "Отправлено админу" : "Сохранено ✓") + lateInfo);
  }catch(e){
    const timedOut = String(e && e.name || "") === "AbortError";
    toast(timedOut ? "Слишком долго (OCR). Попробуйте «на ручное подтверждение»." : "Ошибка соединения");
  }finally{
    if(S.incSaving){
      S.incSaving=false;
      renderIncome();
    }
  }
}

function openIncomeScreenWithOpts(token, allowReplace, screenRequired){
  if(typeof openIncomeScreen !== "function") return;
  openIncomeScreen(token, { allowReplace: !!allowReplace, screenRequired: !!screenRequired });
}
window.openIncomeScreenWithOpts = openIncomeScreenWithOpts;

window.renderIncome = renderIncome;
window.toggleShift = toggleShift;
window.confirmShiftOpen = confirmShiftOpen;
window.startLateIncome = startLateIncome;
window.toggleIncomeFormOpen = toggleIncomeFormOpen;
window.iSetMod = iSetMod;
window.iSetType = iSetType;
window.iSetSub = iSetSub;
window.iSave = iSave;
window.resetIncomeFlow = resetIncomeFlow;

