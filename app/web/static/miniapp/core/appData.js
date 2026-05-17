// ═══════════════════════════════════════════════════════════════
// APP DATA
// ═══════════════════════════════════════════════════════════════
const NOW = new Date();
const DAY_OF_MONTH = NOW.getDate(); // напр. 20
const DAYS_IN_MONTH = new Date(NOW.getFullYear(), NOW.getMonth()+1, 0).getDate();
const DAYS_LEFT = DAYS_IN_MONTH - DAY_OF_MONTH;

// ── Real data from DB (populated by loadRealData) ──
let OPS = [];
let DB_OPS = [];
let DELETED_OPS = [];
const ADMINS = [];
const MODELS = [];
let EXPENSES = [];

// Computed team stats (recalculated after data load)
let TEAM_TOTAL = 0;
let TEAM_GOAL  = 50000;
let TEAM_GOAL_FROM = new Date(NOW.getFullYear(), NOW.getMonth(), 1);
let TEAM_GOAL_TO = new Date(NOW.getFullYear(), NOW.getMonth()+1, 0);
let TEAM_PCT   = 0;
let EXPECTED_BY_NOW = 0;
let TEMPO_PCT  = 0;
let PREV_MONTH_TOTAL = 0;
let CHANGE_PCT = 0;
let TEAM_DAILY = [];
let TEAM_BEST_DAY = null;
let TEAM_WORST_DAY = null;
let TEAM_OPERATOR_PERIOD_TOTALS = [];
let AGENCY_GOAL = null;
let AGENCY_GOAL_CAN_EDIT = false;
let TEAM_OPERATOR_TARGETS = {}; // {operatorUuid: {targetAmount,total,shiftDaysLeft,shiftDaysTotal}}
let KPI_GOALS = {}; // {operatorUuid: {subtypeLabel: targetCount}}
let KPI_PROGRESS = {}; // {operatorUuid: {subtypeLabel: doneCount}}
let OPERATOR_PAYROLL = [];
let MODEL_PAYROLL = [];
let MY_PAYROLL = null;
let MY_PAYOUTS = [];
let SHIFT_SUBMISSIONS = [];
let SHIFT_ASSIGNMENTS = [];
let SHIFT_ACTIVE_SESSIONS = [];
let SHIFT_WORKED_DATES = [];

// Map API operator → UI operator format
function apiOpToUi(o) {
  const joined  = o.joined_at ? o.joined_at.slice(0,10).split("-").reverse().join(".") : "";
  const isValidTgUsername = (v) => /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v || "");
  const usernameFromUser = (o.username || "").replace(/^@/,"").trim();
  const usernameFromOp   = (o.telegram_username || "").replace(/^@/,"").trim();
  const uname = isValidTgUsername(usernameFromUser)
    ? usernameFromUser
    : (isValidTgUsername(usernameFromOp) ? usernameFromOp : "");
  const rawName = (o.display_name || o.user_display_name || "").trim().replace(/^@+/, "");
  // Чистое отображаемое имя: если display_name содержит только цифры или начинается с "id:" — не используем
  const isIdFallback = /^(id:)?\d+$/.test(rawName);
  const normalizedRaw = rawName.replace(/^@/, "").toLowerCase();
  const isUsernameDuplicate = !!(uname && normalizedRaw === uname.toLowerCase());
  // Если в БД осталось старое "id:12345" — заменяем на @username или Оператор
  const displayName = (!rawName || isIdFallback || isUsernameDuplicate)
    ? (uname ? "@"+uname : "Оператор")
    : rawName;
  return {
    tg:           parseInt(o.telegram_id) || 0,
    _uuid:        o.id,
    name:         displayName,
    username:     uname,           // чистый username без @
    color:        o.avatar_color || "#6366f1",
    photo_url:    o.photo_url || "",
    goal:         parseFloat(o.goal_amount_month) || 0,
    joined:       joined,
    alltime_earned: 0,
    tg_contact:   uname ? "@"+uname : "",
    contact_other: o.other_contact || "",
    profile_note:  o.note || "",
    spark:        Array(31).fill(0),
    paid_history: [],
    last_paid:    null,
    online:       false,
    earned:       0,
    prev_earned:  0,
    salary:       0,
    bonus:        0,
    owed:         0,
    paid_total:   0,
  };
}

function sortModelsByActiveThenName(arr){
  return (arr || []).slice().sort((a,b)=>{
    const aa = a && a.active ? 1 : 0;
    const bb = b && b.active ? 1 : 0;
    if(aa !== bb) return bb - aa;
    return String(a?.name || "").localeCompare(String(b?.name || ""), "ru", {sensitivity:"base"});
  });
}

function apiModelToUi(m, i, prevByUuid){
  const prev = prevByUuid.get(String(m.id)) || {};
  return {
    id: i + 1,
    _uuid: m.id,
    name: m.name,
    joined: m.joined_at || "",
    alltime_earned: prev.alltime_earned || 0,
    tg_contact: m.telegram_contact || "",
    contact_other: m.other_contact || "",
    profile_note: m.note || "",
    active: !!m.is_active,
  };
}

function replaceModelsFromApi(rawModels){
  const prevByUuid = new Map((MODELS || []).map(m=>[String(m._uuid), m]));
  const sortedRaw = sortModelsByActiveThenName((rawModels || []).map(m=>({
    ...m,
    is_active: !!m.is_active,
  })));
  MODELS.length = 0;
  sortedRaw.forEach((m, i)=>MODELS.push(apiModelToUi(m, i, prevByUuid)));
}

function upsertModelFromApi(apiModel){
  const idx = MODELS.findIndex(m=>String(m._uuid)===String(apiModel.id));
  const next = {
    _uuid: apiModel.id,
    name: apiModel.name,
    joined: apiModel.joined_at || "",
    alltime_earned: idx>=0 ? (MODELS[idx].alltime_earned || 0) : 0,
    tg_contact: apiModel.telegram_contact || "",
    contact_other: apiModel.other_contact || "",
    profile_note: apiModel.note || "",
    active: !!apiModel.is_active,
  };
  if(idx>=0) MODELS[idx] = { ...MODELS[idx], ...next };
  else MODELS.push({ id: MODELS.length + 1, ...next });
  const sorted = sortModelsByActiveThenName(MODELS);
  MODELS.length = 0;
  sorted.forEach((m, i)=>MODELS.push({ ...m, id: i + 1 }));
}

function getIncomeModelsForSelect(){
  const sorted = sortModelsByActiveThenName(MODELS);
  return S.isAdmin ? sorted : sorted.filter(m=>m.active);
}

function recalcTeamStats() {
  const p = getTeamGoalPeriodInfo();
  const goalEntries = getApprovedEntriesByRange(p.from, p.to);
  if(!TEAM_DAILY.length){
    TEAM_TOTAL = goalEntries.reduce((s,e)=>s+Math.max(0, Number(e.amt || 0)),0);
  }
  TEAM_PCT         = TEAM_GOAL > 0 ? Math.min(Math.round(TEAM_TOTAL/TEAM_GOAL*100),100) : 0;
  if(!EXPECTED_BY_NOW){
    EXPECTED_BY_NOW = TEAM_GOAL * ((p.daysElapsed || 0) / Math.max(p.daysTotal || 1, 1));
  }
  TEMPO_PCT        = EXPECTED_BY_NOW > 0 ? Math.round((TEAM_TOTAL/EXPECTED_BY_NOW-1)*100) : 0;
  const prevTo = new Date(p.from);
  prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo);
  prevFrom.setDate(prevFrom.getDate() - (Math.max(p.daysTotal,1) - 1));
  const prevEntries = getApprovedEntriesByRange(prevFrom, prevTo);
  PREV_MONTH_TOTAL = prevEntries.reduce((s,e)=>s+Math.max(0, Number(e.amt || 0)),0);
  CHANGE_PCT       = PREV_MONTH_TOTAL > 0 ? Math.round((TEAM_TOTAL/PREV_MONTH_TOTAL-1)*100) : 0;
}

function buildTeamGoalDailySeries(opTg=null){
  const p = getTeamGoalPeriodInfo();
  const from = p.from;
  const to = p.to;
  const totals = [];
  const labels = [];
  if(isNaN(from.getTime()) || isNaN(to.getTime()) || to < from){
    return { labels, totals };
  }
  const map = new Map();
  getApprovedEntriesByRange(from, to, { opTg }).forEach(e=>{
    const d = _entryDate(e);
    if(!d) return;
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    map.set(key, (map.get(key) || 0) + Math.max(0, Number(e.amt||0)));
  });
  for(let d = new Date(from); d <= to; d.setDate(d.getDate()+1)){
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    labels.push(d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}));
    totals.push(Math.round(map.get(key) || 0));
  }
  return { labels, totals };
}

async function loadRealData() {
  try {
    let [opsRes, modRes, usersRes] = await Promise.all([
      TeamApi.listOperators(),
      TeamApi.listModels(),
      S.isAdmin && canManageAdmins() ? TeamApi.listAdminUsers() : Promise.resolve(null),
    ]);
    const has401 = [opsRes, modRes, usersRes].some(r => r && r.status === 401);
    if (has401) {
      const ok = await initAuth();
      if (!ok) return;
      [opsRes, modRes, usersRes] = await Promise.all([
        TeamApi.listOperators(),
        TeamApi.listModels(),
        S.isAdmin && canManageAdmins() ? TeamApi.listAdminUsers() : Promise.resolve(null),
      ]);
    }
    if (opsRes.ok) {
      const d = await opsRes.json();
      const mapped = (d.operators||[]).map(apiOpToUi);
      OPS.length = 0; DB_OPS.length = 0;
      mapped.forEach(o => { OPS.push(o); DB_OPS.push(o); });
    }
    if (modRes.ok) {
      const d = await modRes.json();
      replaceModelsFromApi(d.models||[]);
    }
    if (S.isAdmin && canManageAdmins() && usersRes && usersRes.ok) {
      const d = await usersRes.json();
      ADMINS.length = 0;
      (d.users || [])
        .filter(u => u.role === "admin")
        .forEach(u => {
          const uname = (u.username || "").replace(/^@/, "");
          const displayName = (u.display_name || "").trim() || (uname ? `@${uname}` : "Администратор");
          ADMINS.push({
            _uuid: u.id,
            tg: parseInt(u.telegram_id) || 0,
            username: uname,
            name: displayName,
            photo_url: u.photo_url || "",
            color: u.avatar_color || "#2563eb",
            contact_other: u.other_contact || "",
            profile_note: u.note || "",
            status: u.status || "active",
            notifications_enabled: u.admin_notifications_enabled !== false,
            can_approve: u.admin_can_approve !== false,
            can_manage_admins: u.admin_can_manage_admins !== false,
            can_manage_payroll: u.admin_can_manage_payroll !== false,
            can_view_other_teams: u.admin_can_view_other_teams !== false,
            can_view_analytics: u.admin_can_view_analytics !== false,
          });
        });
    } else {
      ADMINS.length = 0;
    }
    recalcTeamStats();
  } catch(e) {
    console.warn("loadRealData failed", e);
  }
}

async function loadModelsOnly(){
  try{
    const r = await TeamApi.listModelsNoStore();
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    replaceModelsFromApi(d.models||[]);
    if(!S.isAdmin && S.incMod){
      const selected = MODELS.find(m=>String(m._uuid)===String(S.incMod._uuid));
      if(!selected || !selected.active){
        resetIncomeFlow();
        toast("Модель отключена администратором");
      }
    }
  }catch(e){
    // no-op for live polling
  }
}

function normalizeReqType(type){
  const t=String(type||"").trim().toLowerCase();
  return ["paypal","crypto","card"].includes(t) ? t : "";
}
function normalizeReqNetwork(type, network){
  if(normalizeReqType(type)!=="crypto") return "";
  const n=String(network||"").trim();
  const key=n.toLowerCase();
  const map={
    "usdt trc20":"USDT TRC 20",
    "usdt trc-20":"USDT TRC 20",
    "usdt trc 20":"USDT TRC 20",
    "usdc ethereum erc20":"USDC Ethereum erc 20",
    "usdc ethereum erc 20":"USDC Ethereum erc 20",
    "btc":"Bitcoin",
    "bitcoin":"Bitcoin",
    "eth":"Ethereum",
    "ethereum":"Ethereum",
    "sol":"Solana",
    "solana":"Solana",
  };
  return map[key] || n;
}
const REQUISITE_CRYPTO_NETWORKS = ["USDT TRC 20", "USDC Ethereum erc 20", "Bitcoin", "Ethereum", "Solana"];
function reqGroupLabel(type, network=""){
  const t=normalizeReqType(type);
  if(t==="paypal") return "PayPal";
  if(t==="card") return "Карта";
  if(t==="crypto") return normalizeReqNetwork("crypto", network) || "Крипта";
  return "Реквизиты";
}
function reqGroupKey(r){
  const type=normalizeReqType(r?.payment_type);
  const network=normalizeReqNetwork(type, r?.network||"");
  return `${type}:${network}`;
}
function reqWalletTitle(r, idx=0){
  const type=normalizeReqType(r?.payment_type);
  const network=normalizeReqNetwork(type, r?.network||"");
  const title=String(r?.title||"").trim();
  if(title && title!==network && title!==reqGroupLabel(type, network)) return title;
  if(type==="paypal") return "PayPal";
  if(type==="card") return `Карта ${idx+1}`;
  return `Кошелек ${idx+1}`;
}
function setPaymentRequisites(rows, version){
  const before = JSON.stringify(PAYMENT_REQUISITES.map(r=>[r.id,r.payment_type,r.network,r.value,r.is_active,r.updated_at]));
  PAYMENT_REQUISITES.splice(0, PAYMENT_REQUISITES.length, ...(Array.isArray(rows)?rows:[]).map(r=>({
    id:String(r.id||""),
    payment_type:normalizeReqType(r.payment_type),
    network:String(r.network||""),
    title:String(r.title||""),
    value:String(r.value||""),
    note:String(r.note||""),
    is_active:r.is_active!==false,
    sort_order:parseInt(r.sort_order||100,10)||100,
    updated_at:r.updated_at||"",
    created_at:r.created_at||"",
  })));
  PAYMENT_REQUISITES_VERSION = String(version||"");
  const after = JSON.stringify(PAYMENT_REQUISITES.map(r=>[r.id,r.payment_type,r.network,r.value,r.is_active,r.updated_at]));
  return before !== after;
}
async function loadPaymentRequisites(includeInactive=false){
  try{
    let r = await RequisiteApi.list(S.isAdmin ? null : S.operatorId, includeInactive);
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return false;
      r = await RequisiteApi.list(S.isAdmin ? null : S.operatorId, includeInactive);
    }
    if(!r.ok) return false;
    const d = await r.json();
    if(!d.ok) return false;
    return setPaymentRequisites(d.requisites||[], d.version||"");
  }catch(e){
    console.warn("loadPaymentRequisites failed", e);
  }
  return false;
}
function activeRequisitesForCurrentIncome(){
  if(S.incType?.id!=="alt" || !S.incSub) return [];
  const subtype = S.incSub.id;
  if(subtype==="paypal") return PAYMENT_REQUISITES.filter(r=>r.is_active && r.payment_type==="paypal");
  if(subtype==="card") return PAYMENT_REQUISITES.filter(r=>r.is_active && r.payment_type==="card");
  if(subtype==="crypto"){
    const network=normalizeReqNetwork("crypto", S.incMeta.cryptoSub||"");
    return PAYMENT_REQUISITES.filter(r=>r.is_active && r.payment_type==="crypto" && normalizeReqNetwork("crypto", r.network)===network);
  }
  return [];
}
function selectedIncomeRequisite(){
  return PAYMENT_REQUISITES.find(r=>String(r.id)===String(S.incMeta.requisiteId||"")) || null;
}
function setIncomeRequisite(id){
  S.incMeta.requisiteId=String(id||"");
  renderIncome();
}
function ensureSelectedRequisite(){
  const list=activeRequisitesForCurrentIncome();
  if(!list.length){
    S.incMeta.requisiteId="";
    return null;
  }
  const selected=list.find(r=>String(r.id)===String(S.incMeta.requisiteId||""));
  if(selected) return selected;
  S.incMeta.requisiteId=String(list[0].id||"");
  return list[0] || null;
}
function renderIncomeRequisitePicker(){
  const list=activeRequisitesForCurrentIncome();
  const selected=ensureSelectedRequisite();
  if(!list.length){
    return `<div style="margin:8px 14px 0;background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.24);border-radius:12px;padding:10px;font-size:12px;color:var(--red);font-weight:800">
      Нет активных реквизитов для выбранного типа. Сообщите админу.
    </div>`;
  }
  const groupLabel = reqGroupLabel(S.incSub?.id==="crypto"?"crypto":S.incSub?.id, S.incMeta.cryptoSub||"");
  const selectedIndex = list.findIndex(r=>String(r.id)===String(selected?.id||""));
  const selectedTitle = selected ? reqWalletTitle(selected, selectedIndex < 0 ? 0 : selectedIndex) : "выберите";
  return `<details open style="margin:8px 14px 0;background:rgba(74,222,128,.06);border:1px solid rgba(74,222,128,.22);border-radius:12px;overflow:hidden">
    <summary style="list-style:none;cursor:pointer;padding:10px 11px;display:flex;align-items:center;justify-content:space-between;gap:8px">
      <span style="font-size:12px;font-weight:900;color:var(--green)">${escapeHtml(groupLabel)} · реквизиты</span>
      <span style="font-size:11px;color:var(--hint)">${escapeHtml(selectedTitle)} · ${list.length} шт.</span>
    </summary>
    <div style="padding:0 10px 10px;display:grid;gap:7px">
      ${list.map((r,idx)=>{
        const active=String(r.id)===String(S.incMeta.requisiteId||"");
        return `<button type="button" onclick='setIncomeRequisite(${escapeHtml(jsArg(r.id))})' style="text-align:left;background:${active?"rgba(74,222,128,.14)":"rgba(255,255,255,.04)"};border:1px solid ${active?"rgba(74,222,128,.34)":"rgba(255,255,255,.08)"};color:var(--text);border-radius:10px;padding:8px 9px;cursor:pointer">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
            <span style="font-size:12px;font-weight:900;color:${active?"var(--green)":"var(--text)"}">${escapeHtml(reqWalletTitle(r, idx))}</span>
            ${active?`<span style="font-size:10px;color:var(--green);font-weight:900">выбрано</span>`:""}
          </div>
          <div style="font-size:12px;color:var(--hint);margin-top:4px;overflow-wrap:anywhere">${escapeHtml(r.value)}</div>
          ${r.note?`<div style="font-size:10px;color:var(--hint);margin-top:4px">${escapeHtml(r.note)}</div>`:""}
        </button>`;
      }).join("")}
    </div>
  </details>`;
}

// База расходов

function toIsoDate(d){
  const x = new Date(d);
  if(isNaN(x.getTime())) return "";
  return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,"0")}-${String(x.getDate()).padStart(2,"0")}`;
}
function parseIsoDate(v){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v||""))) return null;
  const d = new Date(`${v}T00:00:00`);
  return isNaN(d.getTime()) ? null : d;
}
function parseGoalDateInput(v){
  const raw = String(v||"").trim();
  const iso = parseIsoDate(raw);
  if(iso) return iso;
  const m = raw.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/);
  if(!m) return null;
  const day = parseInt(m[1],10);
  const mon = parseInt(m[2],10);
  let year = m[3] ? parseInt(m[3],10) : NOW.getFullYear();
  if(year < 100) year += 2000;
  const d = new Date(year, mon-1, day);
  if(isNaN(d.getTime()) || d.getDate()!==day || d.getMonth()!==mon-1) return null;
  return d;
}
function fmtGoalDate(d){
  const x = new Date(d);
  if(isNaN(x.getTime())) return "—";
  return x.toLocaleDateString("ru-RU", {day:"2-digit", month:"2-digit", year:"numeric"});
}
function fmtAgencyGoalDate(d){
  const x = new Date(d);
  if(isNaN(x.getTime())) return "—";
  return x.toLocaleDateString("ru-RU", {day:"2-digit", month:"2-digit", year:"2-digit"});
}
function getGoalPeriodInfoFromDates(dateFrom, dateTo, nowDate = NOW){
  const from = new Date(dateFrom);
  const to = new Date(dateTo);
  if(isNaN(from.getTime()) || isNaN(to.getTime()) || to < from){
    return { from, to, daysTotal:1, daysElapsed:0, daysLeft:0 };
  }
  const total = Math.max(1, Math.floor((_endOfDay(to).getTime() - _startOfDay(from).getTime())/86400000) + 1);
  const now = new Date(nowDate);
  let elapsed = 0;
  if(now >= _startOfDay(from)){
    const bound = now <= _endOfDay(to) ? now : _endOfDay(to);
    elapsed = Math.max(1, Math.floor((_startOfDay(bound).getTime() - _startOfDay(from).getTime())/86400000) + 1);
  }
  const left = Math.max(0, total - elapsed);
  return { from, to, daysTotal: total, daysElapsed: elapsed, daysLeft: left };
}

function getTeamGoalPeriodInfo(nowDate = NOW){
  return getGoalPeriodInfoFromDates(TEAM_GOAL_FROM, TEAM_GOAL_TO, nowDate);
}
function getApprovedEntriesByRange(fromDate, toDate, opts={}){
  const from = fromDate ? _startOfDay(fromDate) : null;
  const to = toDate ? _endOfDay(toDate) : null;
  const onlyOpTg = opts.opTg != null ? String(opts.opTg) : null;
  return (INCOME_HISTORY || []).filter(h=>{
    if((h.status || "") !== "approved") return false;
    if(onlyOpTg && String(h.tg || "") !== onlyOpTg) return false;
    const d = _entryDate(h);
    if(!d) return false;
    if(from && d < from) return false;
    if(to && d > to) return false;
    return true;
  });
}

function getShiftRange(){
  const from = getWeekStart(-1);
  const to = getWeekStart(Math.max(5, S.shiftCalWeeksVisible || 1));
  to.setDate(to.getDate()+6);
  return { from: toIsoDate(from), to: toIsoDate(to) };
}

function rebuildShiftIndex(){
  replaceObject(SHIFTS, {});
  const latestByDate = new Map();
  (SHIFT_SUBMISSIONS||[])
    .slice()
    .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))
    .forEach(s=>{
      const dates=Array.isArray(s.payload_json?.dates)?s.payload_json.dates:[];
      dates.forEach(ds=>{
        const opKey=String(s.operator_id||"");
        const key=String(ds).slice(0,10);
        const mapKey=`${opKey}:${key}`;
        if(key && !latestByDate.has(mapKey)) latestByDate.set(mapKey, s.status||"");
      });
    });
  (SHIFT_ASSIGNMENTS || []).forEach(a=>{
    if((a.status || "") !== "approved") return;
    const latestStatus = latestByDate.get(`${String(a.operator_id||"")}:${String(a.shift_date||"").slice(0,10)}`);
    if(latestStatus && latestStatus !== "approved") return;
    const tg = parseInt(a.telegram_id || 0);
    if(!tg || !a.shift_date) return;
    const key = String(a.shift_date).slice(0,10);
    if(!SHIFTS[tg]) SHIFTS[tg] = {};
    SHIFTS[tg][key] = {
      status: a.status || "planned",
      submissionId: a.submission_id || "",
      assignmentId: a.id || "",
    };
  });
}

function getDailyTotals(){
  return Array.from({length:DAY_OF_MONTH},(_,i)=>OPS.reduce((s,o)=>s+(o.spark[i]||0),0));
}
const _ALL_DAILY = getDailyTotals();
let _bestDayIdx=0,_worstDayIdx=0;
_ALL_DAILY.forEach((v,i)=>{if(v>_ALL_DAILY[_bestDayIdx])_bestDayIdx=i;if(v<_ALL_DAILY[_worstDayIdx])_worstDayIdx=i;});

const INCOME_HISTORY = [];
const PAYMENT_REQUISITES = [];
let PAYMENT_REQUISITES_VERSION = "";

// Смены загружаются из backend. Объект оставлен как индекс для старых UI-хелперов.
const SHIFTS = {};
