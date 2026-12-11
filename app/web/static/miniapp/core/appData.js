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
let DELETED_MODELS = [];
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
function formatPersonDisplayName(opts) {
  const o = opts || {};
  const role = String(o.role || "operator");
  const isValidTgUsername = (v) => /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v || "");
  const usernameFromUser = String(o.username || "").replace(/^@/, "").trim();
  const usernameFromOp = String(o.telegram_username || "").replace(/^@/, "").trim();
  const uname = isValidTgUsername(usernameFromUser)
    ? usernameFromUser
    : (isValidTgUsername(usernameFromOp) ? usernameFromOp : "");
  const rawName = String(o.display_name || o.user_display_name || o.name || "").trim().replace(/^@+/, "");
  const isIdFallback = /^(id:)?\d+$/.test(rawName);
  const normalizedRaw = rawName.replace(/^@/, "").toLowerCase();
  const isUsernameDuplicate = !!(uname && normalizedRaw === uname.toLowerCase());

  if (role === "admin") {
    if (o.is_owner === true) return rawName && !isIdFallback ? rawName : "Owner";
    if (rawName && !isIdFallback && !isUsernameDuplicate) return rawName;
    return uname ? `@${uname}` : "Тимлид";
  }

  if (!rawName || isIdFallback || isUsernameDuplicate) {
    return uname ? `@${uname}` : "Оператор";
  }
  return rawName;
}

function apiOpToUi(o) {
  const joined  = o.joined_at ? o.joined_at.slice(0,10).split("-").reverse().join(".") : "";
  const isValidTgUsername = (v) => /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v || "");
  const usernameFromUser = (o.username || "").replace(/^@/,"").trim();
  const usernameFromOp   = (o.telegram_username || "").replace(/^@/,"").trim();
  const uname = isValidTgUsername(usernameFromUser)
    ? usernameFromUser
    : (isValidTgUsername(usernameFromOp) ? usernameFromOp : "");
  const displayName = formatPersonDisplayName({
    role: "operator",
    display_name: o.display_name,
    user_display_name: o.user_display_name,
    username: o.username,
    telegram_username: o.telegram_username,
  });
  return {
    tg:           parseInt(o.telegram_id) || 0,
    _uuid:        o.id,
    name:         displayName,
    username:     uname,           // чистый username без @
    color:        o.avatar_color || "#6366f1",
    photo_url:    o.photo_url || "",
    goal:         parseFloat(o.goal_amount_month) || 0,
    joined:       joined,
    alltime_earned: Number(o.total_earned || 0),
    standard_earned: Number(o.standard_earned || 0),
    alt_earned: Number(o.alt_earned || 0),
    kpi_count: Number(o.kpi_count || 0),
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
    active:       o.is_active !== false,
    is_active:    o.is_active !== false,
  };
}

function isActiveApiOperator(o){
  return !!(o && o.is_active !== false);
}

function replaceOperatorsFromApi(rawOps){
  const mapped = (rawOps || []).filter(isActiveApiOperator).map(apiOpToUi);
  OPS.length = 0;
  DB_OPS.length = 0;
  mapped.forEach((op)=>OPS.push(op));
  mapped.forEach((op)=>DB_OPS.push(op));
}

function upsertOperatorFromApi(apiOp){
  if(!apiOp || !apiOp.id) return;
  const opId = String(apiOp.id);
  const idx = OPS.findIndex((item)=>String(item._uuid)===opId);
  const dbIdx = DB_OPS.findIndex((item)=>String(item._uuid)===opId);
  if(apiOp.is_active === false){
    if(idx >= 0) OPS.splice(idx, 1);
    if(dbIdx >= 0) DB_OPS.splice(dbIdx, 1);
    return;
  }
  const mapped = apiOpToUi(apiOp);
  if(idx >= 0) OPS[idx] = { ...OPS[idx], ...mapped };
  else OPS.push(mapped);
  if(dbIdx >= 0) DB_OPS[dbIdx] = { ...DB_OPS[dbIdx], ...mapped };
  else DB_OPS.push(mapped);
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
  const prev = prevByUuid && typeof prevByUuid.get === "function"
    ? (prevByUuid.get(String(m.id)) || {})
    : {};
  return {
    id: i + 1,
    _uuid: m.id,
    name: m.name,
    joined: m.joined_at || "",
    alltime_earned: Number(m.total_earned ?? prev.alltime_earned ?? 0),
    standard_earned: Number(m.standard_earned ?? prev.standard_earned ?? 0),
    alt_earned: Number(m.alt_earned ?? prev.alt_earned ?? 0),
    kpi_count: Number(m.kpi_count ?? prev.kpi_count ?? 0),
    tg_contact: m.telegram_contact || "",
    contact_other: m.other_contact || "",
    profile_note: m.note || "",
    active: !!m.is_active,
    // Spec item 17: the model (person) this page belongs to.
    groupId: m.group_id || "",
    groupName: m.group_name || "",
    // Platform of the page (Управление → Реквизиты → Площадки); empty = OnlyFans.
    platformId: m.platform_id || "",
  };
}

// Spec item 2: income platforms (OnlyFans first); item 17: models (persons). From /models and bootstrap.
let PLATFORMS = [];
let MODEL_GROUPS = [];
function applyPlatformsFromApi(list){
  if(Array.isArray(list)) PLATFORMS = list.map(p=>({ id: String(p.id || ""), name: String(p.name || ""), isSystem: !!p.is_system })).filter(p=>p.name);
}
function applyModelGroupsFromApi(list){
  if(Array.isArray(list)) MODEL_GROUPS = list.map(g=>({ id: String(g.id || ""), name: String(g.name || "") })).filter(g=>g.name);
}
function platformsList(){
  return PLATFORMS.length ? PLATFORMS.slice() : [{ id: "", name: "OnlyFans", isSystem: true }];
}
/** Platform id of a page; a page without a platform is on OnlyFans (system platform). */
function modelPlatformId(m){
  if(m && m.platformId) return String(m.platformId);
  const sys = platformsList().find(p=>p.isSystem);
  return sys ? String(sys.id || "") : "";
}
/** Icon of an income source (OnlyFans / Fansly / KPI / Crypto); other platforms use a generic one. */
function incomeSourceIconHtml(kind){
  const k = String(kind || "").toLowerCase();
  const file = k === "onlyfans" ? "onlyfans" : (k === "fansly" ? "fansly" : (k === "kpi" ? "kpi" : (k === "crypto" ? "crypto" : "")));
  if(!file) return `<span class="src-ico src-ico--text">💵</span>`;
  const ext = file === "fansly" ? "png" : "svg";  // Fansly: heart cut from the official logo (owner, 2026-12-11)
  return `<img class="src-ico" src="/static/miniapp/assets/income/${file}.${ext}" alt="" draggable="false">`;
}
/** Platform of an income entry: 'standard' entries carry it in subtype, empty = OnlyFans. "" for KPI/Crypto. */
function platformOfEntry(typeId, subtype){
  if(String(typeId || "") !== "standard") return "";
  return String(subtype || "").trim() || "OnlyFans";
}
function modelGroupsList(){ return MODEL_GROUPS.slice(); }
// Item 17 (owner's rework): a group is the model (person); pages are only the detail. Admin-only data from
// /model-groups: group % and, with payroll access, the % of every page (for the model payout estimate).
let MODEL_GROUP_PERCENTS = { groups: {}, pages: {}, known: false };
let __modelGroupsFullPromise = null;
function loadModelGroupsFull(force=false){
  if(!S.isAdmin || typeof TeamApi === "undefined" || !TeamApi.listModelGroups) return Promise.resolve(MODEL_GROUP_PERCENTS);
  if(__modelGroupsFullPromise && !force) return __modelGroupsFullPromise;
  __modelGroupsFullPromise = (async()=>{
    try{
      const r = await TeamApi.listModelGroups();
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok) return MODEL_GROUP_PERCENTS;
      const groups = {};
      (d.groups || []).forEach(g=>{ groups[String(g.id)] = g.payout_percent == null ? null : Number(g.payout_percent); });
      const pages = {};
      Object.entries(d.page_percents || {}).forEach(([k,v])=>{ pages[String(k)] = v == null ? null : Number(v); });
      MODEL_GROUP_PERCENTS = { groups, pages, known: !!d.page_percents };
    }catch(_e){ __modelGroupsFullPromise = null; }
    return MODEL_GROUP_PERCENTS;
  })();
  return __modelGroupsFullPromise;
}
/** Group payout % (fraction) or null when unknown / not allowed. */
function modelGroupPercent(groupId){
  const v = MODEL_GROUP_PERCENTS.groups[String(groupId || "")];
  return v == null ? null : v;
}
/** Page payout % (fraction) or null (no payroll access or not set). */
function modelPagePercent(modelId){
  const v = MODEL_GROUP_PERCENTS.pages[String(modelId || "")];
  return v == null ? null : v;
}
function modelPagePercentsKnown(){ return !!MODEL_GROUP_PERCENTS.known; }
/** Active pages of a group, sorted. */
function modelGroupPages(groupId, includeInactive=false){
  return (MODELS || []).filter(m=>String(m.groupId || "") === String(groupId) && (includeInactive || m.active))
    .sort((a,b)=>String(a.name).localeCompare(String(b.name), "ru"));
}
function findModelRef(ref){
  if(ref == null || ref === "") return null;
  const s = String(ref);
  const all = (MODELS || []).concat(typeof DELETED_MODELS !== "undefined" ? (DELETED_MODELS || []) : []);
  return all.find(m=>String(m._uuid) === s) || all.find(m=>String(m.name) === s) || null;
}
window.applyPlatformsFromApi = applyPlatformsFromApi;
window.applyModelGroupsFromApi = applyModelGroupsFromApi;
window.platformsList = platformsList;
window.modelGroupsList = modelGroupsList;
window.loadModelGroupsFull = loadModelGroupsFull;
window.modelGroupPercent = modelGroupPercent;
window.modelPagePercent = modelPagePercent;
window.modelPagePercentsKnown = modelPagePercentsKnown;
window.modelGroupPages = modelGroupPages;
window.platformOfEntry = platformOfEntry;
window.findModelRef = findModelRef;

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
  if(apiModel && apiModel.is_active === false){
    if(idx >= 0) MODELS.splice(idx, 1);
    return;
  }
  const next = {
    _uuid: apiModel.id,
    name: apiModel.name,
    joined: apiModel.joined_at || "",
    alltime_earned: Number(apiModel.total_earned ?? (idx>=0 ? MODELS[idx].alltime_earned : 0) ?? 0),
    standard_earned: Number(apiModel.standard_earned ?? (idx>=0 ? MODELS[idx].standard_earned : 0) ?? 0),
    alt_earned: Number(apiModel.alt_earned ?? (idx>=0 ? MODELS[idx].alt_earned : 0) ?? 0),
    kpi_count: Number(apiModel.kpi_count ?? (idx>=0 ? MODELS[idx].kpi_count : 0) ?? 0),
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
  const incomeVm = typeof getIncomeRenderContext === "function"
    ? getIncomeRenderContext()
    : (typeof getIncomeScreenVm === "function" ? getIncomeScreenVm() : null);
  let vmModels = incomeVm?.people?.models
    || window.MiniAppStore?.getScreenVm?.("income")?.people?.models;
  if(!Array.isArray(vmModels) || !vmModels.length){
    const people = window.MiniAppStore?.getState?.()?.domains?.people
      || window.MiniAppQueryClient?.getData?.("people");
    if(Array.isArray(people?.models) && people.models.length) vmModels = people.models;
  }
  if(Array.isArray(vmModels) && vmModels.length){
    const mapped = sortModelsByActiveThenName(vmModels.map((m, i)=>apiModelToUi(m, i)));
    return S.isAdmin ? mapped : mapped.filter(m=>m.active);
  }
  const sorted = sortModelsByActiveThenName(MODELS);
  return S.isAdmin ? sorted : sorted.filter(m=>m.active);
}

function recalcTeamStats() {
  if(window.MiniAppStore?.getScreenVm?.("stats")?.team_progress) return;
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

function applyAdminsFromApiUsers(users) {
  ADMINS.length = 0;
  if (!S.isAdmin || !canManageAdmins()) return;
  (users || [])
    .filter(u => u.role === "admin")
    .forEach(u => {
      const displayName = formatPersonDisplayName({
        role: "admin",
        display_name: u.display_name,
        username: u.username,
        is_owner: u.is_owner === true,
      });
      ADMINS.push({
        _uuid: u.id,
        tg: parseInt(u.telegram_id) || 0,
        username: (u.username || "").replace(/^@/, ""),
        name: displayName,
        is_owner: u.is_owner === true,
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
        can_delete_income: u.admin_can_delete_income === true,
        lead_operator_id: u.lead_operator_id || null,
      });
    });
}

function mapDeletedOperatorApiToUi(o){
  const joined = o.joined_at ? String(o.joined_at).slice(0,10).split("-").reverse().join(".") : "";
  const removed = o.deactivated_at ? String(o.deactivated_at).slice(0,10).split("-").reverse().join(".") : "";
  const usernameFromUser = (o.username || "").replace(/^@/,"").trim();
  const usernameFromOp = (o.telegram_username || "").replace(/^@/,"").trim();
  const uname = usernameFromUser || usernameFromOp || "";
  const rawName = (o.display_name || o.user_display_name || "").trim().replace(/^@+/, "");
  const displayName = rawName || (uname ? "@"+uname : "Оператор");
  return {
    tg: parseInt(o.telegram_id, 10) || 0,
    _uuid: o.id,
    name: displayName,
    username: uname,
    tg_contact: uname ? "@"+uname : "",
    color: o.avatar_color || "#6366f1",
    photo_url: o.photo_url || "",
    joined,
    removed,
    days_worked: Number(o.days_worked || 0),
    alltime_earned: Number(o.total_earned || 0),
    paid_total: Number(o.paid_total || 0),
    pending_total: Number(o.pending_total || 0),
    pending_count: Number(o.pending_count || 0),
  };
}

let __deletedOperatorsLoadPromise = null;
let __deletedOperatorsLoadedOnce = false;
async function loadDeletedOperators(){
  let r = await TeamApi.listDeactivatedOperators();
  if(r.status===401){
    const ok = await initAuth();
    if(!ok) return [];
    r = await TeamApi.listDeactivatedOperators();
  }
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) throw new Error(d.error || "deleted_operators_failed");
  DELETED_OPS.length = 0;
  (d.operators || []).map(mapDeletedOperatorApiToUi).forEach((row)=>DELETED_OPS.push(row));
  __deletedOperatorsLoadedOnce = true;
  return DELETED_OPS.slice();
}
function ensureDeletedOperatorsLoaded(){
  if(__deletedOperatorsLoadedOnce) return Promise.resolve(DELETED_OPS);
  if(__deletedOperatorsLoadPromise) return __deletedOperatorsLoadPromise;
  __deletedOperatorsLoadPromise = loadDeletedOperators()
    .catch(()=>[])
    .finally(()=>{ __deletedOperatorsLoadPromise = null; });
  return __deletedOperatorsLoadPromise;
}
function invalidateDeletedOperatorsCache(){
  __deletedOperatorsLoadedOnce = false;
  __deletedOperatorsLoadPromise = null;
}
window.loadDeletedOperators = loadDeletedOperators;
window.ensureDeletedOperatorsLoaded = ensureDeletedOperatorsLoaded;
window.invalidateDeletedOperatorsCache = invalidateDeletedOperatorsCache;
window.upsertOperatorFromApi = upsertOperatorFromApi;
window.replaceOperatorsFromApi = replaceOperatorsFromApi;

let __deletedModelsLoadPromise = null;
let __deletedModelsLoadedOnce = false;
async function loadDeletedModels(){
  let r = await TeamApi.listDeactivatedModels();
  if(r.status===401){
    const ok = await initAuth();
    if(!ok) return [];
    r = await TeamApi.listDeactivatedModels();
  }
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) throw new Error(d.error || "deleted_models_failed");
  DELETED_MODELS.length = 0;
  (d.models || []).forEach((model)=>DELETED_MODELS.push({
    ...model,
    id: model.id,
    name: model.name || "Модель",
    is_active: false,
    active: false,
  }));
  __deletedModelsLoadedOnce = true;
  return DELETED_MODELS.slice();
}
function ensureDeletedModelsLoaded(){
  if(__deletedModelsLoadedOnce) return Promise.resolve(DELETED_MODELS);
  if(__deletedModelsLoadPromise) return __deletedModelsLoadPromise;
  __deletedModelsLoadPromise = loadDeletedModels()
    .catch(()=>[])
    .finally(()=>{ __deletedModelsLoadPromise = null; });
  return __deletedModelsLoadPromise;
}
window.loadDeletedModels = loadDeletedModels;
window.ensureDeletedModelsLoaded = ensureDeletedModelsLoaded;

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
      replaceOperatorsFromApi(d.operators||[]);
    }
    if (modRes.ok) {
      const d = await modRes.json();
      replaceModelsFromApi(d.models||[]);
    applyPlatformsFromApi(d.platforms); applyModelGroupsFromApi(d.model_groups);
    }
    if (S.isAdmin && canManageAdmins() && usersRes && usersRes.ok) {
      const d = await usersRes.json();
      applyAdminsFromApiUsers(d.users || []);
    } else {
      ADMINS.length = 0;
    }
    recalcTeamStats();
    return {
      operators: DB_OPS.slice(),
      models: MODELS.slice(),
      admins: ADMINS.slice(),
    };
  } catch(e) {
    console.warn("loadRealData failed", e);
    return {
      operators: DB_OPS.slice(),
      models: MODELS.slice(),
      admins: ADMINS.slice(),
    };
  }
}

async function loadModelsOnly(){
  try{
    const r = await TeamApi.listModelsNoStore();
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    replaceModelsFromApi(d.models||[]);
    applyPlatformsFromApi(d.platforms); applyModelGroupsFromApi(d.model_groups);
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
    "xrp":"XRP",
    "ripple":"XRP",
    "xrp ripple":"XRP",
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
function _isCryptoBucketRequisite(r){
  if(String(r?.bucket||"")==="crypto") return true;
  const pt = normalizeReqType(r?.payment_type);
  return pt==="paypal" || pt==="card" || pt==="crypto";
}
function getOperatorCryptoRequisiteLines(){
  const lines = [];
  const bucket = (PAYMENT_REQUISITES_TREE.buckets||[]).find(b=>b.id==="crypto");
  function walk(groups, pathNames){
    (groups||[]).slice()
      .sort((a,b)=>(a.sort_order-b.sort_order)||String(a.name||"").localeCompare(String(b.name||"")))
      .forEach(g=>{
        if(g.is_active===false) return;
        const path = pathNames.concat([String(g.name||"").trim()].filter(Boolean));
        const groupName = String(g.name||"").trim() || "Crypto";
        (g.requisites||[]).slice()
          .sort((a,b)=>(parseInt(a.sort_order||100,10)-parseInt(b.sort_order||100,10)))
          .forEach(r=>{
            if(r.is_active===false) return;
            lines.push({
              id: String(r.id||""),
              groupName,
              value: String(r.value||"").trim(),
              pathKey: path.join("\0"),
              sort_order: parseInt(r.sort_order||100,10)||100,
            });
          });
        walk(g.children, path);
      });
  }
  if(bucket && (bucket.groups||[]).length) walk(bucket.groups, []);
  if(!lines.length){
    PAYMENT_REQUISITES.filter(r=>r.is_active && _isCryptoBucketRequisite(r)).forEach(r=>{
      const path = Array.isArray(r.group_path)?r.group_path.filter(Boolean):[];
      const groupName = path.length ? path[path.length-1] : reqGroupLabel(r.payment_type, r.network);
      lines.push({
        id: r.id,
        groupName: String(groupName||"").trim(),
        value: String(r.value||"").trim(),
        pathKey: path.join("\0"),
        sort_order: r.sort_order,
      });
    });
  }
  lines.sort((a,b)=>(a.pathKey.localeCompare(b.pathKey))||(a.sort_order-b.sort_order)||a.groupName.localeCompare(b.groupName));
  return lines.filter(x=>x.value);
}
function renderOperatorCryptoRequisitesListHtml(){
  const lines = getOperatorCryptoRequisiteLines();
  if(!lines.length){
    return `<div style="font-size:11px;color:var(--hint);text-align:center;padding:14px 8px">Нет активных реквизитов Crypto</div>`;
  }
  return lines.map(row=>{
    const text = `${row.groupName} ${row.value}`.trim();
    return `<div class="operator-req-line">
      <span class="operator-req-line-text">${escapeHtml(text)}</span>
      <button type="button" class="operator-req-copy" onclick='copyToClipboard(${escapeHtml(jsArg(row.value))})' title="Копировать адрес" aria-label="Копировать адрес">⧉</button>
    </div>`;
  }).join("");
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
const INCOME_ENTRY_TYPE_LABELS = { standard: "OnlyFans", alt: "Crypto", kpi: "KPI" };
function incomeEntryTypeLabel(id){
  const key = String(id || "").trim().toLowerCase();
  return INCOME_ENTRY_TYPE_LABELS[key] || id || "—";
}
function setPaymentRequisites(rows, version){
  const before = JSON.stringify(PAYMENT_REQUISITES.map(r=>[r.id,r.group_id,r.payment_type,r.network,r.value,r.is_active,r.updated_at]));
  PAYMENT_REQUISITES.splice(0, PAYMENT_REQUISITES.length, ...(Array.isArray(rows)?rows:[]).map(r=>({
    id:String(r.id||""),
    group_id:String(r.group_id||""),
    group_path:Array.isArray(r.group_path)?r.group_path.slice():[],
    bucket:String(r.bucket||""),
    match_kind:String(r.match_kind||""),
    match_value:String(r.match_value||""),
    payment_type:normalizeReqType(r.payment_type),
    network:String(r.network||""),
    title:String(r.title||""),
    value:String(r.value||""),
    note:String(r.note||""),
    limit_amount:parseFloat(r.limit_amount||0)||0,
    limit_note:String(r.limit_note||""),
    is_active:r.is_active!==false,
    sort_order:parseInt(r.sort_order||100,10)||100,
    updated_at:r.updated_at||"",
    created_at:r.created_at||"",
  })));
  PAYMENT_REQUISITES_VERSION = String(version||"");
  const after = JSON.stringify(PAYMENT_REQUISITES.map(r=>[r.id,r.group_id,r.payment_type,r.network,r.value,r.is_active,r.updated_at]));
  const changed = before !== after;
  if(changed && typeof syncIncomeVmRequisites === "function") syncIncomeVmRequisites();
  return changed;
}
function syncIncomeVmRequisites(){
  const full = typeof getIncomeScreenVmFull === "function" ? getIncomeScreenVmFull() : null;
  if(!full) return;
  const next = {
    ...full,
    requisites: {
      ...(full.requisites || {}),
      requisites: PAYMENT_REQUISITES.slice(),
      version: PAYMENT_REQUISITES_VERSION,
      tree: PAYMENT_REQUISITES_TREE,
      groups: full.requisites?.groups || [],
    },
  };
  window.MiniAppStore?.setScreenData?.("income", next);
  window.MiniAppQueryClient?.setQueryData?.("screen:income", next);
}
window.syncIncomeVmRequisites = syncIncomeVmRequisites;
window.replacePaymentRequisites = setPaymentRequisites;
function setPaymentRequisitesTree(tree){
  PAYMENT_REQUISITES_TREE = tree && tree.buckets ? tree : { buckets: [] };
}
function buildRequisitesTreeClient(groups, requisites){
  const bucketDefs = [
    ["onlyfans", "OnlyFans"],
    ["kpi", "KPI"],
    ["crypto", "Crypto"],
  ];
  const groupRows = Array.isArray(groups) ? groups.slice() : [];
  const reqRows = Array.isArray(requisites) ? requisites.slice() : [];
  const byId = {};
  groupRows.forEach(g=>{
    const id = String(g.id || "");
    if(!id) return;
    byId[id] = {
      id,
      bucket: String(g.bucket || "crypto"),
      parent_id: g.parent_id ? String(g.parent_id) : null,
      name: String(g.name || ""),
      sort_order: parseInt(g.sort_order || 100, 10) || 100,
      is_active: g.is_active !== false,
      is_protected: g.is_protected === true,
      match_kind: String(g.match_kind || ""),
      match_value: String(g.match_value || ""),
      children: [],
      requisites: [],
    };
  });
  if(!groupRows.length && reqRows.length){
    reqRows.forEach(r=>{
      const pt = normalizeReqType(r.payment_type);
      const net = normalizeReqNetwork(pt, r.network || "");
      const gid = String(r.group_id || "");
      const key = gid || `synth:${pt}:${net}`;
      if(!byId[key]){
        let match_kind = "";
        let match_value = "";
        if(pt==="paypal"){ match_kind="paypal"; match_value="PayPal"; }
        else if(pt==="card"){ match_kind="card"; match_value="Карта"; }
        else if(pt==="crypto"){ match_kind="crypto_network"; match_value=net || reqGroupLabel("crypto", net); }
        const path = Array.isArray(r.group_path) ? r.group_path : [];
        byId[key] = {
          id: key,
          bucket: String(r.bucket || "crypto"),
          parent_id: null,
          name: path.length ? path[path.length - 1] : reqGroupLabel(pt, net),
          sort_order: parseInt(r.sort_order || 100, 10) || 100,
          is_active: true,
          is_protected: match_kind === "paypal" || match_kind === "card",
          match_kind,
          match_value,
          children: [],
          requisites: [],
        };
      }
      byId[key].requisites.push(r);
    });
  } else {
    reqRows.forEach(r=>{
      const gid = String(r.group_id || "");
      if(gid && byId[gid]) byId[gid].requisites.push(r);
    });
  }
  function nest(bucket, parentId){
    const nodes = Object.values(byId)
      .filter(g=>g.bucket===bucket && (parentId ? g.parent_id===parentId : !g.parent_id))
      .sort((a,b)=>(a.sort_order-b.sort_order)||a.name.localeCompare(b.name));
    return nodes.map(g=>({
      ...g,
      children: nest(bucket, g.id),
      requisites: (g.requisites || []).slice().sort((a,b)=>(a.sort_order-b.sort_order)||String(a.title).localeCompare(String(b.title))),
    }));
  }
  return {
    buckets: bucketDefs.map(([id,label])=>({ id, label, groups: nest(id, null) })),
  };
}
function _requisitesTreeHasGroups(tree){
  return (tree?.buckets || []).some(b=>(b.groups || []).length > 0);
}
async function loadPaymentRequisites(includeInactive=false){
  try{
    const isAdmin = !!S.isAdmin;
    let r = isAdmin
      ? await RequisiteApi.tree(includeInactive)
      : await RequisiteApi.list(isAdmin ? null : S.operatorId, includeInactive);
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return false;
      r = isAdmin
        ? await RequisiteApi.tree(includeInactive)
        : await RequisiteApi.list(isAdmin ? null : S.operatorId, includeInactive);
    }
    if(isAdmin && !r.ok){
      r = await RequisiteApi.list(null, includeInactive);
    }
    if(!r.ok) return false;
    const d = await r.json();
    if(!d.ok) return false;
    const changed = setPaymentRequisites(d.requisites||[], d.version||"");
    const rows = PAYMENT_REQUISITES.slice();
    if(d.tree && _requisitesTreeHasGroups(d.tree)){
      setPaymentRequisitesTree(d.tree);
    } else {
      setPaymentRequisitesTree(buildRequisitesTreeClient(d.groups || [], rows));
    }
    if(typeof syncIncomeVmRequisites === "function") syncIncomeVmRequisites();
    return changed;
  }catch(e){
    console.warn("loadPaymentRequisites failed", e);
  }
  return false;
}
function _requisiteMatchesIncomeSub(r, subtype){
  const groupId = String(S.incSub?.groupId || "").trim();
  if(groupId && String(r.group_id||"")===groupId) return true;
  const kind = String(r.match_kind || "").trim();
  const val = String(r.match_value || "").trim();
  const subKind = String(S.incSub?.match_kind || "").trim();
  if(subKind && kind===subKind){
    if(kind==="crypto_network"){
      const network = normalizeReqNetwork("crypto", S.incSub?.match_value || S.incMeta.cryptoSub || "");
      return normalizeReqNetwork("crypto", val) === network;
    }
    return true;
  }
  if(kind==="paypal" && subtype==="paypal") return true;
  if(kind==="card" && subtype==="card") return true;
  if(kind==="crypto_network" && subtype==="crypto"){
    const network = normalizeReqNetwork("crypto", S.incMeta.cryptoSub || S.incSub?.match_value || "");
    return normalizeReqNetwork("crypto", val) === network;
  }
  if(!kind){
    if(subtype==="paypal") return r.payment_type==="paypal";
    if(subtype==="card") return r.payment_type==="card";
    if(subtype==="crypto"){
      const network = normalizeReqNetwork("crypto", S.incMeta.cryptoSub || S.incSub?.match_value || "");
      return r.payment_type==="crypto" && normalizeReqNetwork("crypto", r.network) === network;
    }
  }
  return false;
}
function activeRequisitesForCurrentIncome(){
  if(S.incType?.id!=="alt" || !S.incSub) return [];
  const subtype = S.incSub.id;
  return PAYMENT_REQUISITES.filter(r=>r.is_active && _requisiteMatchesIncomeSub(r, subtype));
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
  const groupLabel = S.incSub?.label || reqGroupLabel(S.incSub?.id==="crypto"?"crypto":S.incSub?.id, S.incMeta.cryptoSub||S.incSub?.match_value||"");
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
        return `<button type="button" onclick='setIncomeRequisite(${escapeHtml(jsArg(r.id))})' style="text-align:left;background:${active?"rgba(74,222,128,.14)":(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")};border:1px solid ${active?"rgba(74,222,128,.34)":(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};color:var(--text);border-radius:10px;padding:8px 9px;cursor:pointer">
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
  const from = typeof _dateFromDM === "function"
    ? _dateFromDM(dateFrom)
    : (parseIsoDate(dateFrom) || parseGoalDateInput(dateFrom) || new Date(dateFrom));
  const to = typeof _dateFromDM === "function"
    ? _dateFromDM(dateTo)
    : (parseIsoDate(dateTo) || parseGoalDateInput(dateTo) || new Date(dateTo));
  const isoFrom = from && !isNaN(from.getTime()) ? toIsoDate(_startOfDay(from)) : "";
  const isoTo = to && !isNaN(to.getTime()) ? toIsoDate(_startOfDay(to)) : "";
  if(!from || !to || isNaN(from.getTime()) || isNaN(to.getTime()) || to < from){
    return { from, to, isoFrom, isoTo, daysTotal:1, daysElapsed:0, daysLeft:0 };
  }
  const total = Math.max(1, Math.floor((_endOfDay(to).getTime() - _startOfDay(from).getTime())/86400000) + 1);
  const now = new Date(nowDate);
  let elapsed = 0;
  if(now >= _startOfDay(from)){
    const bound = now <= _endOfDay(to) ? now : _endOfDay(to);
    elapsed = Math.max(1, Math.floor((_startOfDay(bound).getTime() - _startOfDay(from).getTime())/86400000) + 1);
  }
  const left = Math.max(0, total - elapsed);
  return { from, to, isoFrom, isoTo, daysTotal: total, daysElapsed: elapsed, daysLeft: left };
}

function getTeamGoalPeriodInfo(nowDate = NOW){
  return getGoalPeriodInfoFromDates(TEAM_GOAL_FROM, TEAM_GOAL_TO, nowDate);
}
function getApprovedEntriesByRange(fromDate, toDate, opts={}){
  const from = fromDate ? _startOfDay(fromDate) : null;
  const to = toDate ? _endOfDay(toDate) : null;
  if(typeof getApprovedEntriesByExplicitRange === "function"){
    return getApprovedEntriesByExplicitRange(from, to, opts);
  }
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
let PAYMENT_REQUISITES_TREE = { buckets: [] };
let REQ_ADMIN_BUCKET = "crypto";
let REQ_SHOW_INACTIVE = false;
const KPI_SUBTYPES = [];

async function loadKpiSubtypes(includeInactive=false){
  try{
    const params = new URLSearchParams();
    if(includeInactive) params.set("include_inactive", "1");
    params.set("_ts", String(Date.now()));
    const r = await MiniAppApi.request(`/api/miniapp/kpi-subtypes?${params.toString()}`, { cache: "no-store" });
    if(!r.ok) return false;
    const d = await r.json().catch(()=>({}));
    if(!d.ok) return false;
    KPI_SUBTYPES.splice(0, KPI_SUBTYPES.length, ...(d.subtypes||[]).map(s=>({
      id: String(s.id||""),
      external_id: String(s.external_id||""),
      label: String(s.label||""),
      icon: String(s.icon||"🎯"),
      sort_order: parseInt(s.sort_order||100, 10)||100,
      is_active: s.is_active !== false,
    })));
    return true;
  }catch(e){
    console.warn("loadKpiSubtypes failed", e);
  }
  return false;
}
function getKpiSubtypesForIncome(){
  const vmRows = window.MiniAppStore?.getScreenVm?.("income")?.kpi_subtypes;
  const source = Array.isArray(vmRows) ? vmRows.map(s=>({
    id: String(s.id||""),
    external_id: String(s.external_id||""),
    label: String(s.label||""),
    icon: String(s.icon||"🎯"),
    sort_order: parseInt(s.sort_order||100, 10)||100,
    is_active: s.is_active !== false,
  })) : KPI_SUBTYPES;
  const rows = source.filter(s=>s.is_active).sort((a,b)=>(a.sort_order-b.sort_order)||a.label.localeCompare(b.label));
  return rows.map(s=>({
    id: String(s.external_id||s.id),
    label: s.label,
    icon: s.icon || "🎯",
    _uuid: s.id,
  }));
}
function flattenCryptoLeafGroups(groups, pathLabels=[]){
  const out = [];
  (groups||[]).forEach(g=>{
    if(g.is_active===false) return;
    const path = pathLabels.concat([g.name||""]);
    const kind = String(g.match_kind||"").trim();
    if(kind){
      out.push({ ...g, pathLabels: path });
      return;
    }
    if((g.children||[]).length){
      out.push(...flattenCryptoLeafGroups(g.children, path));
    }
  });
  return out.sort((a,b)=>(a.sort_order-b.sort_order)||String(a.name).localeCompare(String(b.name)));
}
function getCryptoIncomePickGroups(){
  const vmTree = window.MiniAppStore?.getScreenVm?.("income")?.requisites?.tree;
  const tree = vmTree?.buckets ? vmTree : PAYMENT_REQUISITES_TREE;
  const bucket = (tree.buckets||[]).find(b=>b.id==="crypto")||{};
  return flattenCryptoLeafGroups(bucket.groups||[]);
}
function isProtectedReqGroup(g, groupId=""){
  if(typeof _isProtectedReqGroup === "function") return _isProtectedReqGroup(g, groupId);
  if(!g) return false;
  if(g.is_protected === true) return true;
  const kind = String(g.match_kind || "").trim();
  if(kind === "paypal" || kind === "card") return true;
  if(!g.parent_id){
    const name = String(g.name || "").trim().toLowerCase();
    if(name === "paypal" || name === "карта") return true;
  }
  return false;
}
function reqAdminErrorText(code, d, httpStatus){
  const cg = d?.child_groups||0;
  const cr = d?.child_reqs||0;
  if(code==="system_group_protected"){
    return "Системный тип PayPal / Карта: только кошельки, без изменения типа.";
  }
  if(code==="group_has_active_children"){
    return `В типе ${cr} кошелёк(ов)${cg?` и ${cg} подтипов`:""}. Удалите их или подтвердите каскадное удаление.`;
  }
  if(code==="not_found" || code==="group_not_found") return "Не найдено. Обновите список.";
  if(httpStatus===404 || httpStatus===405) return "API недоступен — перезапустите ofbot_web.";
  return code || "ошибка";
}

function findOperatorByTg(tg){
  const id = Number(tg || 0);
  if(!id) return null;
  return (OPS || []).find((o) => Number(o.tg) === id)
    || (DELETED_OPS || []).find((o) => Number(o.tg) === id)
    || null;
}
function findOperatorByUuid(opId){
  const id = String(opId || "").trim();
  if(!id) return null;
  return (OPS || []).find((o) => String(o._uuid) === id)
    || (DELETED_OPS || []).find((o) => String(o._uuid) === id)
    || null;
}
function getActiveOperators(){
  return (OPS || []).slice();
}
function getDeletedOperatorsList(){
  return (DELETED_OPS || []).slice();
}
function isDeletedOperatorUuid(opId){
  const id = String(opId || "").trim();
  if(!id) return false;
  return (DELETED_OPS || []).some((o) => String(o._uuid) === id);
}
window.findOperatorByTg = findOperatorByTg;
window.findOperatorByUuid = findOperatorByUuid;
window.getDeletedOperatorsList = getDeletedOperatorsList;
window.isDeletedOperatorUuid = isDeletedOperatorUuid;

// Смены загружаются из backend. Объект оставлен как индекс для старых UI-хелперов.
const SHIFTS = {};
