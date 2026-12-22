// ═══════════════════════════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════════════════════════
function fmtA(n){ return "$"+Math.round(n).toLocaleString("ru"); }

function escapeHtml(value){
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
window.escapeHtml = escapeHtml;
const NUM_COLOR_GREEN = "var(--green)";
const NUM_COLOR_RED = "var(--red)";
const NUM_COLOR_GOLD = "var(--gold)";
const NUM_COLOR_NEUTRAL = "var(--num-neutral)";
const MONEY_COLOR_GOAL = NUM_COLOR_GOLD;
const MONEY_COLOR_EARNED = NUM_COLOR_GREEN;
function goalAmountReached(earned, goal){
  return Number(goal || 0) > 0 && Number(earned || 0) >= Number(goal || 0);
}
function moneyColorGoal(earned, goal){
  return goalAmountReached(earned, goal) ? NUM_COLOR_GREEN : NUM_COLOR_GOLD;
}
function moneyColorEarned(earned, goal){
  return NUM_COLOR_GREEN;
}
function journalAmountColor(n){
  if(!n) return NUM_COLOR_GREEN;
  if(n.kind==="cancel") return NUM_COLOR_RED;
  if(n.isLateIncome) return NUM_COLOR_GOLD;
  if(n.typeId==="alt") return NUM_COLOR_GOLD;
  if(n.kind==="split") return NUM_COLOR_NEUTRAL;
  if(n.typeId==="kpi" || n.kind==="kpi_info") return NUM_COLOR_NEUTRAL;
  return NUM_COLOR_GREEN;
}
// Spec item 10: one color per status everywhere (admin journal, operator journal,
// approval queue, profile): pending = yellow, approved = green, rejected = red.
const INCOME_STATUS_TONES = {
  pending:  { fg:"var(--gold)",  bg:"rgba(245,158,11,.16)",  border:"rgba(245,158,11,.42)" },
  approved: { fg:"var(--green)", bg:"rgba(34,197,94,.14)",   border:"rgba(34,197,94,.40)" },
  rejected: { fg:"var(--red)",   bg:"rgba(248,113,113,.14)", border:"rgba(248,113,113,.42)" },
  neutral:  { fg:"var(--hint)",  bg:"var(--wa-50)",          border:"transparent" },
};
function incomeStatusTone(status){
  const s = String(status || "").trim().toLowerCase();
  if(s === "approved") return "approved";
  if(s === "rejected" || s === "cancel_requested") return "rejected";
  if(s === "pending_admin" || s === "pending" || s === "new") return "pending";
  return "neutral";
}
// Spec item 25: reason line on a rejected entry / journal row. Accepts an income entry (meta.rejection) or a
// journal row (rejectReason).
function rejectReasonHtml(src, opts={}){
  const text = String((src && (src.rejectReason || (src.meta && src.meta.rejection && src.meta.rejection.text))) || "").trim();
  if(!text) return "";
  const esc = typeof escapeHtml === "function" ? escapeHtml : (s)=>String(s);
  return `<div style="margin:${opts.margin || "6px 0 0"};background:rgba(248,113,113,.10);border:1px solid rgba(248,113,113,.28);border-radius:9px;padding:6px 8px;font-size:${opts.size || "11px"};color:var(--red);font-weight:700;line-height:1.35">Причина отклонения: ${esc(text)}</div>`;
}
window.rejectReasonHtml = rejectReasonHtml;

function incomeStatusBadgeHtml(status, label){
  const tone = INCOME_STATUS_TONES[incomeStatusTone(status)];
  const text = label || (typeof toIncomeStatusLabel === "function" ? toIncomeStatusLabel(status) : String(status || ""));
  return `<span class="income-status-badge" style="font-size:9px;font-weight:800;color:${tone.fg};background:${tone.bg};border:1px solid ${tone.border};padding:2px 7px;border-radius:999px;white-space:nowrap">${text}</span>`;
}
// "Долет" is a record kind, not a status: neutral indigo so it is never mistaken for "pending".
const LATE_INCOME_BADGE_TONE = { fg:"#818cf8", bg:"rgba(99,102,241,.14)", border:"rgba(99,102,241,.40)" };
function lateIncomeBadgeHtml(){
  const t = LATE_INCOME_BADGE_TONE;
  return `<span class="late-income-badge" style="font-size:9px;font-weight:900;color:${t.fg};background:${t.bg};border:1px solid ${t.border};padding:2px 7px;border-radius:999px;text-transform:uppercase">долет</span>`;
}
function fmtMoneyByRole(amount, role, earned, goal){
  const color = role === "goal" ? moneyColorGoal(earned, goal) : moneyColorEarned(earned, goal);
  if(role === "neutral") return fmtA(amount);
  return `<span style="color:${color}">${fmtA(amount)}</span>`;
}
function goalMoneyLabel(prefix, amount, earned, goal){
  return `${prefix} ${fmtMoneyByRole(amount, "goal", earned, goal)}`;
}
function earnedMoneyLabel(prefix, amount, earned, goal){
  return `${prefix} ${fmtMoneyByRole(amount, "earned", earned, goal)}`;
}
function teamGoalRemainingLabel(done, goal){
  const earned = Number(done || 0);
  const target = Number(goal || 0);
  const left = Math.max(0, target - earned);
  if(target <= 0) return `Осталось ${fmtA(0)}`;
  if(earned >= target){
    const over = Math.max(0, earned - target);
    return over > 0
      ? `<span style="color:${NUM_COLOR_GREEN}">+${fmtA(over)}</span>`
      : `<span style="color:${NUM_COLOR_GREEN}">Выполнено</span>`;
  }
  return `Осталось ${fmtA(left)}`;
}
function fmtPay(n){
  const num = Number(n || 0);
  const cents = Math.abs(Math.round(num * 100)) % 100;
  return "$" + num.toLocaleString("ru-RU", {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: 2,
  });
}
function safeDiv(num, den, fallback=0){
  const n=Number(num||0), d=Number(den||0);
  if(!Number.isFinite(n) || !Number.isFinite(d) || d===0) return fallback;
  const v=n/d;
  return Number.isFinite(v) ? v : fallback;
}
function progressPct(value, target, cap=100){
  const pct=Math.round(safeDiv(value, target, 0)*100);
  return Math.max(0, Math.min(cap, pct));
}
function changePct(current, previous){
  const prev=Number(previous||0);
  if(!Number.isFinite(prev) || prev<=0) return null;
  const pct=Math.round((safeDiv(current, prev, 1)-1)*100);
  return Number.isFinite(pct) ? pct : null;
}
function changeBadgeText(pct, suffix=""){
  if(pct===null || pct===undefined || !Number.isFinite(Number(pct))) return `нет данных${suffix?` ${suffix}`:""}`;
  const n=Number(pct);
  return `${n>=0?"↑ +":"↓ "}${n}%${suffix?` ${suffix}`:""}`;
}
function changeBadgeColor(pct){
  if(pct===null || pct===undefined || !Number.isFinite(Number(pct))) return "var(--hint)";
  return Number(pct)>=0 ? "var(--green)" : "var(--red)";
}
function fmtDT(v){
  if(!v) return "-";
  const d = new Date(v);
  if(isNaN(d.getTime())) return String(v);
  return d.toLocaleString("ru-RU", {
    day:"2-digit", month:"2-digit", year:"numeric",
    hour:"2-digit", minute:"2-digit"
  });
}
function ava(name,color,size=28){
  const c=color||"#2563eb";
  const l=(name||"?").replace("@","")[0].toUpperCase();
  return `<span class="ava" style="width:${size}px;height:${size}px;background:${c};font-size:${Math.round(size*0.38)}px">${l}</span>`;
}
function operatorNameOnly(ref){
  if(ref == null) return "Оператор";
  if(typeof ref === "object"){
    const uname = String(ref.username || (ref.tg_contact || "").replace(/^@/, "")).trim();
    let name = String(ref.name || ref.display_name || ref.operator_name || ref.entity_name || "").trim();
    name = name.replace(/\s+@[A-Za-z][A-Za-z0-9_]{4,31}\s*$/,"").trim();
    if(name.startsWith("@")) name = name.slice(1);
    if(!name || (uname && name.toLowerCase() === uname.toLowerCase())) return uname || "Оператор";
    return name;
  }
  const cleaned = String(ref).trim().replace(/\s+@[A-Za-z][A-Za-z0-9_]{4,31}\s*$/,"").trim();
  return cleaned || "Оператор";
}
function lookupOpsPerson(ref){
  if(!ref || typeof OPS === "undefined" || !Array.isArray(OPS)) return null;
  const opId = String(ref._uuid || ref.operator_id || "");
  if(opId){
    const byId = OPS.find((o)=>String(o._uuid || "") === opId);
    if(byId) return byId;
  }
  const tg = String(parseInt(ref.tg || ref.telegram_id || 0) || 0);
  if(tg !== "0"){
    const byTg = OPS.find((o)=>String(o.tg) === tg);
    if(byTg) return byTg;
  }
  return null;
}
function mergePerson(ref, fallbackColor="#2563eb"){
  const linked = lookupOpsPerson(ref);
  return {
    name: ref?.name || ref?.display_name || linked?.name || "?",
    color: ref?.color || ref?.avatar_color || ref?.current_team_color || linked?.color || fallbackColor,
    photo_url: String(ref?.photo_url || linked?.photo_url || "").trim(),
  };
}
function personAva(person, size=28, fallbackColor="#2563eb"){
  const merged = mergePerson(person || {}, fallbackColor);
  const base = ava(merged.name, merged.color, size);
  if(!merged.photo_url) return base;
  return `<div style="position:relative;width:${size}px;height:${size}px;flex-shrink:0">
    ${base.replace("flex-shrink:0", "position:absolute;top:0;left:0")}
    <img src="${merged.photo_url}" style="position:absolute;top:0;left:0;width:${size}px;height:${size}px;border-radius:50%;object-fit:cover" onerror="this.remove()">
  </div>`;
}
function workDuration(joinedStr){
  // joinedStr = "DD.MM.YY" or "DD.MM.YYYY"
  if(!joinedStr) return "-";
  const parts=joinedStr.split(".");
  if(parts.length<3) return "-";
  let [d,m,y]=parts;
  if(y.length===2) y="20"+y;
  const from=new Date(+y,+m-1,+d);
  const to=NOW;
  let years=to.getFullYear()-from.getFullYear();
  let months=to.getMonth()-from.getMonth();
  let ddays=to.getDate()-from.getDate();
  if(ddays<0){ months--; ddays+=new Date(to.getFullYear(),to.getMonth(),0).getDate(); }
  if(months<0){ years--; months+=12; }
  const parts2=[];
  if(years>0) parts2.push(years+" "+(years===1?"год":years<5?"года":"лет"));
  if(months>0) parts2.push(months+" "+(months===1?"месяц":months<5?"месяца":"месяцев"));
  if(ddays>0&&years===0) parts2.push(ddays+" "+(ddays===1?"день":ddays<5?"дня":"дней"));
  return parts2.length?parts2.join(" "):"Меньше дня";
}
function getCurrentOperator(){
  if(!S.isAdmin){
    const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
    const profileVm = window.MiniAppStore?.getScreenVm?.("profile");
    const incomeVm = window.MiniAppStore?.getScreenVm?.("income");
    const vmOp = statsVm?.operator || profileVm?.operator || incomeVm?.operator;
    if(vmOp){
      const analytics = statsVm?.income_analytics || profileVm?.operator_stats || incomeVm?.income_analytics || {};
      const progress = statsVm?.operator_progress || {};
      return {
        tg: parseInt(vmOp.telegram_id || vmOp.tg || S.meTg || 0, 10) || 0,
        _uuid: vmOp.operator_id || vmOp.id || S.operatorId || "",
        name: vmOp.display_name || vmOp.name || S.me || "Оператор",
        username: String(vmOp.username || "").replace(/^@/, ""),
        color: vmOp.avatar_color || "#6366f1",
        photo_url: vmOp.photo_url || "",
        goal: Number(progress.target ?? vmOp.goal ?? 0),
        joined: vmOp.joined_at || "",
        alltime_earned: Number(vmOp.total_earned ?? analytics.total ?? 0),
        standard_earned: Number(vmOp.standard_earned ?? 0),
        alt_earned: Number(vmOp.alt_earned ?? 0),
        kpi_count: Number(vmOp.kpi_count ?? 0),
        tg_contact: vmOp.username ? "@" + String(vmOp.username).replace(/^@/, "") : "",
        contact_other: "",
        profile_note: vmOp.note || "",
        spark: Array(31).fill(0),
        paid_history: [],
        last_paid: null,
        online: !!vmOp.online,
        earned: Number(progress.fact ?? analytics.total ?? vmOp.total_earned ?? 0),
        prev_earned: Number(analytics.previous_total ?? 0),
        salary: 0,
        bonus: 0,
        owed: 0,
        paid_total: 0,
      };
    }
  }
  if(S.operatorId){
    const byUuid = OPS.find(o=>String(o._uuid)===String(S.operatorId));
    if(byUuid) return byUuid;
  }
  if(S.meTg){
    const byTg = OPS.find(o=>o.tg===S.meTg);
    if(byTg) return byTg;
  }
  const teams = (S.teamDashboard && Array.isArray(S.teamDashboard.teams)) ? S.teamDashboard.teams : [];
  for(const team of teams){
    const member = (team.members || []).find(m=>
      String(m.operator_id || "") === String(S.operatorId || "") ||
      String(m.telegram_id || "") === String(S.meTg || "")
    );
    if(member){
      const metrics = member.metrics || {};
      const standard = Number(metrics.standard_amount || 0);
      const alt = Number(metrics.alt_amount || 0);
      return {
        tg: parseInt(member.telegram_id || S.meTg || 0, 10) || 0,
        _uuid: member.operator_id || S.operatorId || "",
        name: member.name || S.me || "Оператор",
        username: String(member.username || "").replace(/^@/, ""),
        color: member.avatar_color || "#6366f1",
        photo_url: member.photo_url || "",
        goal: Number(member.target_amount || 0),
        joined: "",
        alltime_earned: standard + alt,
        standard_earned: standard,
        alt_earned: alt,
        kpi_count: Number(metrics.kpi_count || 0),
        tg_contact: member.username ? "@" + String(member.username).replace(/^@/, "") : "",
        contact_other: "",
        profile_note: "",
        spark: Array(31).fill(0),
        paid_history: [],
        last_paid: null,
        online: false,
        earned: standard + alt,
        prev_earned: 0,
        salary: 0,
        bonus: 0,
        owed: 0,
        paid_total: 0,
      };
    }
  }
  if(!S.isAdmin && (S.operatorId || S.meTg)){
    return {
      tg: parseInt(S.meTg || 0, 10) || 0,
      _uuid: S.operatorId || "",
      name: S.me || "Оператор",
      username: "",
      color: "#6366f1",
      photo_url: "",
      goal: 0,
      joined: "",
      alltime_earned: 0,
      standard_earned: 0,
      alt_earned: 0,
      kpi_count: 0,
      tg_contact: "",
      contact_other: "",
      profile_note: "",
      spark: Array(31).fill(0),
      paid_history: [],
      last_paid: null,
      online: false,
      earned: 0,
      prev_earned: 0,
      salary: 0,
      bonus: 0,
      owed: 0,
      paid_total: 0,
    };
  }
  return OPS[0] || null;
}

const JOURNAL_SORT_SCOPES = new Set(["adminJournal", "operatorJournal"]);

function isJournalSortScope(scope){
  return JOURNAL_SORT_SCOPES.has(String(scope || ""));
}

function getAmountSortDir(scope){
  if(isJournalSortScope(scope)){
    return (S.amountSortDirs && S.amountSortDirs[scope]) || "date";
  }
  return (S.amountSortDirs && S.amountSortDirs[scope]) || "desc";
}

function resetAmountSortDir(scope){
  if(!S.amountSortDirs) S.amountSortDirs = {};
  S.amountSortDirs[scope] = isJournalSortScope(scope) ? "date" : "desc";
  syncAmountSortToggleUi(scope);
}

function journalSortTitle(scope){
  const dir = getAmountSortDir(scope);
  if(dir === "date") return "По дате поступления (новые сверху)";
  if(dir === "desc") return "По сумме: от большего к меньшему";
  return "По сумме: от меньшего к большему";
}

function syncAmountSortToggleUi(scope){
  const dir = getAmountSortDir(scope);
  const title = isJournalSortScope(scope) ? journalSortTitle(scope) : (dir === "desc" ? "Сначала больше" : "Сначала меньше");
  document.querySelectorAll(`.amount-sort-toggle[data-sort-scope="${scope}"]`).forEach((btn) => {
    btn.title = title;
    btn.setAttribute("aria-label", title);
    const arrows = btn.querySelectorAll(".amount-sort-arrow");
    if(arrows[0]) arrows[0].classList.toggle("is-active", dir === "desc");
    if(arrows[1]) arrows[1].classList.toggle("is-active", dir === "asc");
    btn.classList.toggle("is-date-sort", dir === "date");
  });
}

function toggleAmountSortDir(scope, rerenderFn){
  if(!S.amountSortDirs) S.amountSortDirs = {};
  const cur = getAmountSortDir(scope);
  let next;
  if(isJournalSortScope(scope)){
    next = cur === "date" ? "desc" : cur === "desc" ? "asc" : "date";
  }else{
    next = cur === "desc" ? "asc" : "desc";
  }
  S.amountSortDirs[scope] = next;
  syncAmountSortToggleUi(scope);
  if(typeof rerenderFn === "function") rerenderFn();
}

function amountSortToggleBtn(scope, rerenderFnName){
  const dir = getAmountSortDir(scope);
  const title = isJournalSortScope(scope) ? journalSortTitle(scope) : (dir === "desc" ? "Сначала больше" : "Сначала меньше");
  return `<button type="button" class="amount-sort-toggle${dir==="date"?" is-date-sort":""}" data-sort-scope="${scope}" title="${title}" aria-label="${title}" onclick="toggleAmountSortDir('${scope}', ${rerenderFnName})"><span class="amount-sort-toggle-arrows" aria-hidden="true"><span class="amount-sort-arrow ${dir==="desc"?"is-active":""}">↓</span><span class="amount-sort-arrow ${dir==="asc"?"is-active":""}">↑</span></span></button>`;
}

function journalRowSortTs(row){
  const raw = row.lateIncomeOccurredAt || row.occurredAt || row.createdAt || "";
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : 0;
}

function sortJournalRows(items, getAmount, scope){
  const list = Array.isArray(items) ? items.slice() : [];
  const dir = getAmountSortDir(scope);
  if(dir === "date"){
    return list.sort((a, b) => {
      const av = journalRowSortTs(a);
      const bv = journalRowSortTs(b);
      if(av === bv) return 0;
      return bv - av;
    });
  }
  const mult = dir === "asc" ? 1 : -1;
  return list.sort((a, b) => {
    const av = Number(getAmount(a) || 0);
    const bv = Number(getAmount(b) || 0);
    if(av === bv) return journalRowSortTs(b) - journalRowSortTs(a);
    return (av - bv) * mult;
  });
}

function sortByAmountDir(items, getAmount, scope){
  if(isJournalSortScope(scope)) return sortJournalRows(items, getAmount, scope);
  const list = Array.isArray(items) ? items.slice() : [];
  const mult = getAmountSortDir(scope) === "asc" ? 1 : -1;
  return list.sort((a, b) => {
    const av = Number(getAmount(a) || 0);
    const bv = Number(getAmount(b) || 0);
    if(av === bv) return 0;
    return (av - bv) * mult;
  });
}

function getAdminPermissions(){
  return S.adminPermissions || {};
}

function hasAdminCapability(name){
  if(!S.isAdmin) return false;
  return getAdminPermissions()[name] !== false;
}

function canManageAdmins(){
  return hasAdminCapability("can_manage_admins");
}

function isCurrentOwner(){
  return S.scopeRole === "owner" || !!(S.scope && S.scope.is_owner);
}

function canAccessDashboard(){
  return !!S.isAdmin;
}
window.canAccessDashboard = canAccessDashboard;

function applyAuthPayload(data){
  if(!data || data.ok !== true) return false;
  S.isAdmin = (data.role === "admin");
  S.scopeRole = data.scope_role || (data.scope && data.scope.role) || (S.isAdmin ? "teamlead" : "operator");
  S.scope = data.scope || null;
  S.meUserId = data.user_id || null;
  S.meTg = data.tg_id ? parseInt(data.tg_id, 10) : null;
  S.operatorId = data.operator_id || null;
  S.adminPermissions = data.admin_permissions || {};
  S.adminCanApprove = data.can_approve !== false;
  S.adminCanDeleteIncome = data.can_delete_income === true;
  // Item 27: teamlead who is also an operator; operatorMode = the app works as his operator account.
  S.canOperatorMode = data.can_operator_mode === true || data.operator_mode === true;
  S.operatorMode = data.operator_mode === true;
  if(data.operator_mode === true) S.__opAuth = data;
  else if(data.role === "admin" && S.canOperatorMode) S.__leadAuth = data;
  if(data.display_name) S.me = data.display_name;
  window.MiniAppSessionStore?.bind(S);
  return true;
}

function canManagePayroll(){
  return hasAdminCapability("can_manage_payroll");
}

function canViewOtherTeams(){
  return hasAdminCapability("can_view_other_teams");
}

function canViewAnalytics(){
  return hasAdminCapability("can_view_analytics");
}

function clearStatsOperatorContext(){
  S.statsOpContext = null;
}

function setStatsOperatorContext(ctx){
  S.statsOpContext = ctx || null;
}

function pickTeamMetric(...values){
  for(const value of values){
    if(value === null || value === undefined || value === "") continue;
    const num = Number(value);
    if(!Number.isFinite(num)) continue;
    if(num > 0) return num;
  }
  for(const value of values){
    if(value === null || value === undefined || value === "") continue;
    const num = Number(value);
    if(Number.isFinite(num)) return num;
  }
  return 0;
}

function getOperatorTeamMember(op){
  if(!S.isAdmin){
    const vm = window.MiniAppStore?.getScreenVm?.("stats") || window.MiniAppStore?.getScreenVm?.("income") || window.MiniAppStore?.getScreenVm?.("profile");
    const teamCtx = vm?.team_context || vm?.team;
    const member = (teamCtx?.members || []).find(m=>
      String(m.operator_id || "") === String(op?._uuid || S.operatorId || "") ||
      String(m.telegram_id || "") === String(op?.tg || S.meTg || "")
    );
    if(member) return { team: teamCtx.primary_team || teamCtx.team || null, member };
  }
  if(!op) return null;
  const teams = (S.teamDashboard && Array.isArray(S.teamDashboard.teams)) ? S.teamDashboard.teams : [];
  for(const team of teams){
    const member = (team.members || []).find(m=>
      String(m.operator_id || "") === String(op._uuid || "") ||
      String(m.telegram_id || "") === String(op.tg || "")
    );
    if(member) return { team, member };
  }
  return null;
}

function operatorHasTeam(op){
  if(!S.isAdmin){
    const vm = window.MiniAppStore?.getScreenVm?.("stats") || window.MiniAppStore?.getScreenVm?.("income") || window.MiniAppStore?.getScreenVm?.("profile");
    const teamCtx = vm?.team_context || vm?.team;
    if(teamCtx?.primary_team) return true;
    if(Array.isArray(teamCtx?.members) && teamCtx.members.length) return true;
  }
  if(S.teamDashboard && S.teamDashboard.has_team === true) return true;
  if(S.teamDashboard && S.teamDashboard.has_team === false) return false;
  return !!getOperatorTeamMember(op);
}

function memberKpiTargets(member){
  if(!member && !S.isAdmin){
    return window.MiniAppStore?.getScreenVm?.("stats")?.operator_progress?.kpi_targets || {};
  }
  return (member && (member.kpi_targets_by_subtype || member.kpi_targets)) ? (member.kpi_targets_by_subtype || member.kpi_targets) : {};
}

function memberHasAssignedKpi(member){
  const targets = memberKpiTargets(member);
  return Object.values(targets).some(v => Number(v) > 0);
}

function countKpiTotalsFromTargets(targets){
  let done = 0;
  let target = 0;
  Object.entries(targets || {}).forEach(([name, tgt]) => {
    const t = parseInt(tgt || 0, 10) || 0;
    if(t <= 0) return;
    target += t;
  });
  return { done, target };
}

function buildKpiRowsForMember(member, op, goalInfo){
  const targets = memberKpiTargets(member);
  if(!memberHasAssignedKpi(member)) return { hasGoal: false, rows: [], totalDone: 0, totalTarget: 0 };
  const counts = new Map();
  if(!S.isAdmin){
    const progress = window.MiniAppStore?.getScreenVm?.("stats")?.operator_progress;
    const doneMap = progress?.kpi_done || {};
    Object.entries(doneMap || {}).forEach(([name, count]) => counts.set(name, parseInt(count || 0, 10) || 0));
  }
  if(op && goalInfo && !counts.size){
    getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg })
      .filter(e => (e.typeId || "") === "kpi")
      .forEach(e => {
        const key = (e.subtype || "Без подтипа").trim();
        counts.set(key, (counts.get(key) || 0) + 1);
      });
  }
  const rows = Object.entries(targets)
    .map(([name, tgt]) => {
      const target = parseInt(tgt || 0, 10) || 0;
      if(target <= 0) return null;
      const count = counts.get(name) || 0;
      return { name, count, target };
    })
    .filter(Boolean)
    .sort((a, b) => b.target - a.target || b.count - a.count || a.name.localeCompare(b.name, "ru"));
  const totalDone = rows.reduce((s, x) => s + x.count, 0);
  const totalTarget = rows.reduce((s, x) => s + x.target, 0);
  return { hasGoal: totalTarget > 0, rows, totalDone, totalTarget };
}

const _goalPeriodChartInst = {};
function drawGoalPeriodBarChart(canvasId, dailySeries, earned, opts){
  const paint = () => {
    const cc = document.getElementById(canvasId);
    if(!cc || typeof Chart === "undefined") return null;
    if(_goalPeriodChartInst[canvasId]){
      _goalPeriodChartInst[canvasId].destroy();
      delete _goalPeriodChartInst[canvasId];
    }
    let labels = dailySeries?.labels || [];
    let totals = dailySeries?.totals || [];
    const options = opts || {};
    const factDays = labels.length;
    const totalEarned = Number(earned || totals.reduce((s, v) => s + Number(v || 0), 0) || 0);
    const goalAmount = Number(options.goalAmount || 0);
    const daysTotal = Math.max(1, Number(options.daysTotal || labels.length || 1));
    // Spec item 20: the axis covers the whole period (series start at periodFrom);
    // days that have not come yet stay empty so bar width does not change during the period.
    const periodStart = options.periodFrom ? _startOfDay(options.periodFrom) : null;
    if(periodStart && !isNaN(periodStart.getTime()) && daysTotal > labels.length && daysTotal <= 62){
      const fullLabels = [];
      const fullTotals = [];
      for(let i = 0; i < daysTotal; i++){
        const d = new Date(periodStart.getFullYear(), periodStart.getMonth(), periodStart.getDate() + i);
        fullLabels.push(i < labels.length ? labels[i] : d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }));
        fullTotals.push(i < totals.length ? totals[i] : null);
      }
      labels = fullLabels;
      totals = fullTotals;
    }
    // Daily plan from assigned goal (goal / period days). Fallback: average fact.
    const planVal = goalAmount > 0
      ? Math.round(goalAmount / daysTotal)
      : Math.round(totalEarned / Math.max(factDays, 1));
    const lineLabel = goalAmount > 0 ? "План" : "Среднее";
    const dataMax = totals.reduce((m, v) => Math.max(m, Number(v || 0)), 0);
    const ySuggestedMax = Math.max(planVal, dataMax, 1);
    _goalPeriodChartInst[canvasId] = new Chart(cc, {
    type: "bar",
    data: {
      labels,
      datasets: [
        { label: "Факт", data: totals, backgroundColor: (window.OfUiDesign&&OfUiDesign.design()==="clean")?"#12b886":"rgba(251,146,60,.55)", borderColor: (window.OfUiDesign&&OfUiDesign.design()==="clean")?"#12b886":"#fb923c", borderWidth: (window.OfUiDesign&&OfUiDesign.design()==="clean")?0:1, borderRadius: (window.OfUiDesign&&OfUiDesign.design()==="clean")?8:3 },
        { label: lineLabel, data: labels.map(() => planVal), type: "line", borderColor: (window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"), borderDash: [4, 3], borderWidth: 1.5, fill: false, pointRadius: 0 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: (window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"), font: { size: 9 }, maxTicksLimit: 16, autoSkip: true, maxRotation: 0 } },
        y: {
          suggestedMax: ySuggestedMax,
          grid: { color: (window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)") },
          ticks: { color: (window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"), font: { size: 9 }, callback: v => "$" + v },
        },
      },
    },
    });
    return _goalPeriodChartInst[canvasId];
  };
  if(typeof Chart === "undefined" && window.MiniAppChartLoader){
    window.MiniAppChartLoader.ensureChartJs().then(paint).catch(() => null);
    return null;
  }
  return paint();
}
window.drawGoalPeriodBarChart = drawGoalPeriodBarChart;

const TEAM_PHOTO_MAX_DATA_URL_LEN = 390000;
const TEAM_PHOTO_MAX_EDGE_PX = 512;

async function loadImageFromFile(file){
  if(typeof createImageBitmap === "function"){
    try{
      return await createImageBitmap(file);
    }catch(_e){}
  }
  return new Promise((resolve, reject)=>{
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = ()=>{ URL.revokeObjectURL(url); resolve(img); };
    img.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error("load_failed")); };
    img.src = url;
  });
}

async function compressImageFileToDataUrl(file, opts = {}){
  const maxDataUrlLen = Number(opts.maxDataUrlLen || TEAM_PHOTO_MAX_DATA_URL_LEN);
  const maxEdge = Number(opts.maxEdge || TEAM_PHOTO_MAX_EDGE_PX);
  const minEdge = Number(opts.minEdge || 96);
  const minQuality = Number(opts.minQuality || 0.42);
  if(!file || !String(file.type || "").startsWith("image/")) throw new Error("not_image");

  const source = await loadImageFromFile(file);
  const srcW = Number(source.width || source.naturalWidth || 0);
  const srcH = Number(source.height || source.naturalHeight || 0);
  if(!srcW || !srcH){
    if(source.close) source.close();
    throw new Error("invalid_image");
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  if(!ctx){
    if(source.close) source.close();
    throw new Error("no_canvas");
  }

  const paint = (edgePx)=>{
    const scale = Math.min(1, edgePx / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = "#0d1528";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
  };

  try{
    let edge = maxEdge;
    while(edge >= minEdge){
      paint(edge);
      let quality = 0.92;
      while(quality >= minQuality){
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if(dataUrl.length <= maxDataUrlLen) return dataUrl;
        quality -= 0.07;
      }
      edge = Math.round(edge * 0.82);
    }
    paint(minEdge);
    const fallback = canvas.toDataURL("image/jpeg", minQuality);
    if(fallback.length <= maxDataUrlLen) return fallback;
    throw new Error("too_large");
  }finally{
    if(source.close) source.close();
  }
}

function buildTeamGoalPeriodDailySeries(team){
  const goalInfo = getGoalPeriodInfoFromDates(team?.goal?.date_from, team?.goal?.date_to);
  const serverDaily = team?.metrics?.daily;
  if(Array.isArray(serverDaily)){
    const map = new Map(serverDaily.map((row) => [String(row.date || "").slice(0, 10), Number(row.amount || 0)]));
    const rows = [];
    const periodEnd = _endOfDay(goalInfo.to);
    for(let d = _startOfDay(goalInfo.from); d <= periodEnd; d.setDate(d.getDate() + 1)){
      const k = dateKey(d);
      rows.push({ key: k, date: new Date(d), value: map.get(k) || 0 });
    }
    return {
      labels: rows.map((r) => r.date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })),
      totals: rows.map((r) => Math.round(Number(r.value || 0))),
    };
  }
  const tgSet = new Set((team?.members || []).map(m => Number(m.telegram_id || m.tg || 0)).filter(Boolean));
  const entries = getApprovedEntriesByRange(goalInfo.from, goalInfo.to).filter(e => tgSet.has(Number(e.tg)));
  const rows = buildDailyRowsFromEntries(entries, goalInfo.from, goalInfo.to);
  return {
    labels: rows.map(row => row.date.getDate()),
    totals: rows.map(row => Math.round(Number(row.value || 0))),
  };
}

function normalizeAnalyticsDayKey(value){
  if(value == null || value === "") return "";
  if(value instanceof Date && !isNaN(value.getTime())) return dateKey(value);
  const raw = String(value).trim();
  const iso = raw.slice(0, 10);
  if(/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? "" : dateKey(parsed);
}

function analyticsMatchesGoalPeriod(analytics, goalInfo){
  if(!analytics?.period?.from || !goalInfo) return true;
  const goalFrom = goalInfo.isoFrom || goalInfo.fromIso || dateKey(_startOfDay(goalInfo.from));
  const goalTo = goalInfo.isoTo || goalInfo.toIso || dateKey(_startOfDay(goalInfo.to));
  if(!goalFrom || !goalTo) return true;
  return normalizeAnalyticsDayKey(analytics.period.from) === normalizeAnalyticsDayKey(goalFrom)
    && normalizeAnalyticsDayKey(analytics.period.to) === normalizeAnalyticsDayKey(goalTo);
}
window.analyticsMatchesGoalPeriod = analyticsMatchesGoalPeriod;

function getOperatorStatsAnalyticsVm(){
  if(S.isAdmin) return null;
  return window.MiniAppStore?.getScreenVm?.("stats")?.income_analytics
    || window.MiniAppStore?.getScreenVm?.("profile")?.operator_stats
    || window.MiniAppStore?.getScreenVm?.("income")?.income_analytics
    || null;
}
window.getOperatorStatsAnalyticsVm = getOperatorStatsAnalyticsVm;

function mapVmIncomeEntries(rows){
  return (rows || []).map(e => typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e);
}

const _adminOpPeriodEntriesCache = {};
const _adminOpPeriodEntriesLoading = {};

function _adminOpPeriodCacheKey(op, goalInfo){
  const opId = String(op?._uuid || op?.operator_id || "");
  const from = goalInfo?.isoFrom || (goalInfo?.from ? toIsoDate(_startOfDay(goalInfo.from)) : "");
  const to = goalInfo?.isoTo || (goalInfo?.to ? toIsoDate(_startOfDay(goalInfo.to)) : "");
  return `${opId}|${from}|${to}`;
}

function _mergeIncomeHistoryRows(rows){
  if(!Array.isArray(rows) || !Array.isArray(INCOME_HISTORY)) return;
  const seen = new Set(INCOME_HISTORY.map(h => String(h._uuid || h.id || "")));
  rows.forEach((row) => {
    const id = String(row?._uuid || row?.id || "");
    if(id && seen.has(id)) return;
    if(id) seen.add(id);
    INCOME_HISTORY.push(row);
  });
}

async function ensureAdminOperatorPeriodEntries(op, goalInfo){
  if(!S.isAdmin || !op || !goalInfo?.from || !goalInfo?.to) return null;
  if(typeof IncomeApi === "undefined" || typeof IncomeApi.list !== "function") return null;
  const key = _adminOpPeriodCacheKey(op, goalInfo);
  if(Array.isArray(_adminOpPeriodEntriesCache[key])) return _adminOpPeriodEntriesCache[key];
  if(_adminOpPeriodEntriesLoading[key]) return _adminOpPeriodEntriesLoading[key];

  const fromIso = goalInfo.isoFrom || toIsoDate(_startOfDay(goalInfo.from));
  const toIso = goalInfo.isoTo || toIsoDate(_startOfDay(goalInfo.to));
  const from = _startOfDay(goalInfo.from);
  const rawTo = _endOfDay(goalInfo.to);
  const today = _entryDate({ occurredAt: new Date().toISOString() });
  const todayEnd = today ? _endOfDay(today) : null;
  const to = rawTo && todayEnd ? (rawTo > todayEnd ? todayEnd : rawTo) : rawTo;
  const filterOpts = _operatorEntryFilterOpts(op);
  const local = _filterApprovedEntries(readAdminIncomeLegacy(), from, to, filterOpts);
  if(local.length){
    _adminOpPeriodEntriesCache[key] = local;
    return local;
  }

  const task = IncomeApi.list({ from: fromIso, to: toIso })
    .then((r) => r.json().catch(() => ({})))
    .then((d) => {
      const rows = Array.isArray(d.entries)
        ? d.entries.map((e) => (typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e))
        : [];
      _mergeIncomeHistoryRows(rows);
      const filtered = _filterApprovedEntries(rows, from, to, filterOpts);
      _adminOpPeriodEntriesCache[key] = filtered;
      return filtered;
    })
    .catch(() => {
      _adminOpPeriodEntriesCache[key] = [];
      return [];
    })
    .finally(() => {
      delete _adminOpPeriodEntriesLoading[key];
    });
  _adminOpPeriodEntriesLoading[key] = task;
  return task;
}
window.ensureAdminOperatorPeriodEntries = ensureAdminOperatorPeriodEntries;

function getOperatorGoalPeriodEntries(op, goalInfo, opts={}){
  const from = goalInfo?.from ? _startOfDay(goalInfo.from) : null;
  const rawTo = goalInfo?.to ? _endOfDay(goalInfo.to) : null;
  const today = _entryDate({ occurredAt: new Date().toISOString() });
  const todayEnd = today ? _endOfDay(today) : null;
  const to = rawTo && todayEnd ? (rawTo > todayEnd ? todayEnd : rawTo) : rawTo;
  const filterOpts = _operatorEntryFilterOpts(op, opts);
  if(S.isAdmin){
    const cached = _adminOpPeriodEntriesCache[_adminOpPeriodCacheKey(op, goalInfo)];
    if(Array.isArray(cached)) return cached;
  }
  const vmEntries = getOperatorVmApprovedEntries();
  if(vmEntries){
    return _filterApprovedEntries(vmEntries, from, to, filterOpts);
  }
  return _filterApprovedEntries(INCOME_HISTORY, from, to, filterOpts);
}
window.getOperatorGoalPeriodEntries = getOperatorGoalPeriodEntries;

function buildOperatorGoalPeriodDailySeries(op, goalInfo){
  const rawGoalTo = goalInfo?.to ? _endOfDay(goalInfo.to) : null;
  const today = _entryDate({ occurredAt: new Date().toISOString() });
  const todayEnd = today ? _endOfDay(today) : null;
  const effectiveTo = rawGoalTo && todayEnd ? (rawGoalTo > todayEnd ? todayEnd : rawGoalTo) : rawGoalTo;
  if(!S.isAdmin){
    const analytics = getOperatorStatsAnalyticsVm();
    const analyticsDaily = Array.isArray(analytics?.daily) ? analytics.daily : null;
    const dailyHasAmounts = !!(analyticsDaily && analyticsDaily.some(row => Number(row.amount || 0) > 0));
    if(analyticsDaily && analyticsMatchesGoalPeriod(analytics, goalInfo) && (dailyHasAmounts || !Number(analytics?.total || 0))){
      const map = new Map(
        analyticsDaily.map(row => [normalizeAnalyticsDayKey(row.day || row.date), Number(row.amount || 0)])
          .filter(([key]) => !!key)
      );
      const rows = [];
      const periodEnd = effectiveTo || _endOfDay(goalInfo.to);
      for(let d = _startOfDay(goalInfo.from); d <= periodEnd; d.setDate(d.getDate() + 1)){
        const key = dateKey(d);
        rows.push({ key, date: new Date(d), value: map.get(key) || 0 });
      }
      return {
        entries: mapVmIncomeEntries(analytics.entries_recent),
        rows,
        labels: rows.map(row => row.date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })),
        totals: rows.map(row => Math.round(Number(row.value || 0))),
      };
    }
  }
  const entries = getOperatorGoalPeriodEntries(op, goalInfo);
  const rows = buildDailyRowsFromEntries(entries, goalInfo.from, effectiveTo || goalInfo.to);
  return {
    entries,
    rows,
    labels: rows.map(row => row.date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })),
    totals: rows.map(row => Math.round(Number(row.value || 0))),
  };
}

function syncTeamOperatorTargets(rows){
  TEAM_OPERATOR_TARGETS = {};
  (rows||[]).forEach(r=>{
    const id=String(r.operator_id||"");
    if(!id) return;
    TEAM_OPERATOR_TARGETS[id]={
      targetAmount:pickTeamMetric(r.target_amount),
      total:pickTeamMetric(r.total),
      shiftDaysTotal:pickTeamMetric(r.shift_days_total),
      shiftDaysLeft:pickTeamMetric(r.shift_days_left),
      shiftDaysWorked:pickTeamMetric(r.shift_days_worked),
      shiftDaysMissed:pickTeamMetric(r.shift_days_missed),
    };
  });
}

function getTeamOperatorTarget(op){
  if(!S.isAdmin){
    const progress = window.MiniAppStore?.getScreenVm?.("stats")?.operator_progress;
    if(progress && (!op || String(progress.operator_id || "") === String(op._uuid || S.operatorId || ""))){
      let total = pickTeamMetric(progress.fact);
      if(total <= 0){
        const analytics = typeof getOperatorStatsAnalyticsVm === "function" ? getOperatorStatsAnalyticsVm() : null;
        total = pickTeamMetric(analytics?.total);
      }
      return {
        targetAmount: pickTeamMetric(progress.target),
        total,
        shiftDaysTotal: pickTeamMetric(progress.shift_days_total),
        shiftDaysLeft: pickTeamMetric(progress.shift_days_left),
        shiftDaysWorked: pickTeamMetric(progress.shift_days_worked),
        shiftDaysMissed: pickTeamMetric(progress.shift_days_missed),
      };
    }
  }
  if(!op) return {targetAmount:0,total:0,shiftDaysTotal:0,shiftDaysLeft:0,shiftDaysWorked:0,shiftDaysMissed:0};
  const byId=TEAM_OPERATOR_TARGETS[String(op._uuid||"")];
  const byTg=(TEAM_OPERATOR_PERIOD_TOTALS||[]).find(x=>String(x.telegram_id||"")===String(op.tg||""));
  let byDashboard = null;
  const teams = (S.teamDashboard && Array.isArray(S.teamDashboard.teams)) ? S.teamDashboard.teams : [];
  for(const team of teams){
    const member = (team.members || []).find(m=>
      String(m.operator_id || "") === String(op._uuid || "") ||
      String(m.telegram_id || "") === String(op.tg || "")
    );
    if(member){
      byDashboard = {
        targetAmount: pickTeamMetric(member.target_amount),
        total: pickTeamMetric(member.metrics?.standard_amount) + pickTeamMetric(member.metrics?.alt_amount),
      };
      break;
    }
  }
  if(byDashboard || byId || byTg){
    return {
      targetAmount:pickTeamMetric(byDashboard?.targetAmount, byId?.targetAmount, byTg?.target_amount, byTg?.targetAmount, op.goal),
      total:pickTeamMetric(byDashboard?.total, byId?.total, byTg?.total),
      shiftDaysTotal:pickTeamMetric(byId?.shiftDaysTotal, byTg?.shift_days_total),
      shiftDaysLeft:pickTeamMetric(byId?.shiftDaysLeft, byTg?.shift_days_left),
      shiftDaysWorked:pickTeamMetric(byId?.shiftDaysWorked, byTg?.shift_days_worked),
      shiftDaysMissed:pickTeamMetric(byId?.shiftDaysMissed, byTg?.shift_days_missed),
    };
  }
  return {
    targetAmount:pickTeamMetric(byDashboard?.targetAmount, op.goal),
    total:pickTeamMetric(byDashboard?.total),
    shiftDaysTotal:0,
    shiftDaysLeft:0,
    shiftDaysWorked:0,
    shiftDaysMissed:0,
  };
}

function _coerceGoalDate(v){
  if(v instanceof Date && !isNaN(v.getTime())) return _startOfDay(v);
  const s = String(v || "").trim();
  const isoDay = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(isoDay){
    const y=parseInt(isoDay[1],10), mon=parseInt(isoDay[2],10), day=parseInt(isoDay[3],10);
    if(mon >= 1 && mon <= 12 && day >= 1 && day <= 31){
      return _startOfDay(new Date(y, mon - 1, day));
    }
  }
  const parsed = typeof _dateFromDM === "function" ? _dateFromDM(v) : null;
  if(parsed && !isNaN(parsed.getTime())) return _startOfDay(parsed);
  return null;
}

function _inclusiveCalendarDays(from, to){
  const a = from ? _startOfDay(from) : null;
  const b = to ? _startOfDay(to) : null;
  if(!a || !b || isNaN(a.getTime()) || isNaN(b.getTime()) || b < a) return 0;
  const utc1 = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utc2 = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.floor((utc2 - utc1) / 86400000) + 1;
}

function operatorGoalWindow(op){
  const teams = (S.teamDashboard && Array.isArray(S.teamDashboard.teams)) ? S.teamDashboard.teams : [];
  for(const team of teams){
    const member = (team.members || []).find(m=>
      String(m.operator_id || "") === String(op?._uuid || "") ||
      String(m.telegram_id || "") === String(op?.tg || "")
    );
    if(!member) continue;
    const g = team.goal || {};
    const from = _coerceGoalDate(g.date_from);
    const to = _coerceGoalDate(g.date_to);
    if(from && to && to >= from) return { from, to };
  }
  const info = typeof getTeamGoalPeriodInfo === "function" ? getTeamGoalPeriodInfo() : null;
  const from = _coerceGoalDate(info?.from) || _coerceGoalDate(typeof TEAM_GOAL_FROM !== "undefined" ? TEAM_GOAL_FROM : null);
  const to = _coerceGoalDate(info?.to) || _coerceGoalDate(typeof TEAM_GOAL_TO !== "undefined" ? TEAM_GOAL_TO : null);
  if(from && to && to >= from) return { from, to };
  return null;
}

function operatorPlanForRange(op, from, to){
  const targetAmount = pickTeamMetric(getTeamOperatorTarget(op)?.targetAmount, op?.goal);
  if(!(targetAmount > 0)) return 0;
  const win = operatorGoalWindow(op);
  if(!win) return 0;
  const goalDays = _inclusiveCalendarDays(win.from, win.to);
  if(goalDays < 1) return 0;
  const rangeFrom = from ? _startOfDay(from) : win.from;
  const rangeTo = to ? _startOfDay(to) : win.to;
  if(!rangeFrom || !rangeTo || isNaN(rangeFrom.getTime()) || isNaN(rangeTo.getTime())) return 0;
  const overlapFrom = rangeFrom > win.from ? rangeFrom : win.from;
  const overlapTo = rangeTo < win.to ? rangeTo : win.to;
  const overlapDays = _inclusiveCalendarDays(overlapFrom, overlapTo);
  if(overlapDays < 1) return 0;
  return targetAmount * overlapDays / goalDays;
}

function humanizeApiError(err, msg){
  if(typeof bonusError === "function" && bonusError(err)) return bonusError(err);  // spec item 9
  if(err==="admin_conflict_operator_exists") return "Этот ID уже назначен оператором. Сначала удалите его из операторов.";
  if(err==="operator_conflict_admin_exists") return "Этот ID уже назначен администратором. Сначала удалите его из админов.";
  if(err==="cannot_delete_self") return "Нельзя удалить самого себя из админов.";
  if(err==="cannot_delete_super_admin") return "Нельзя удалить супер-админа.";
  if(err==="forbidden_owner_admin") return "Тимлиды не могут изменять owner.";
  if(err==="forbidden") return "Недостаточно прав";
  if(err==="not_found") return "Запись не найдена";
  if(err==="entry_not_found") return "Запись не найдена";
  if(msg) return msg;
  return err || "неизвестная ошибка";
}
function toast(msg,dur=2200){
  const t=document.getElementById("toast");
  t.textContent=msg; t.classList.add("show");
  setTimeout(()=>t.classList.remove("show"),dur);
}
function showSheet(html, opts={}){
  const sh = document.getElementById("sheet");
  const ov = document.getElementById("overlay");
  sh.innerHTML = html;
  sh.classList.toggle("fullscreen", !!opts.fullscreen);
  const overSubpage = typeof isSubpageStackActive === "function" && isSubpageStackActive();
  ov.classList.toggle("over-subpage", overSubpage || !!opts.fullscreen);
  ov.classList.add("open");
}
function closeSheet(){
  const sh = document.getElementById("sheet");
  const ov = document.getElementById("overlay");
  if (sh) sh.classList.remove("fullscreen");
  if (ov) ov.classList.remove("open", "over-subpage");
}

const API_BASE = `${location.protocol}//${location.host}`;
let __BOOTSTRAP_DONE = false;
let __persistTimer = null;
let __livePollTimer = null;

function recalcOperator(op){
  if(!op) return;
  if(!S.isAdmin){
    const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
    const vmOpId = String(statsVm?.operator?.operator_id || statsVm?.operator?.id || S.operatorId || "");
    if(statsVm?.income_analytics && vmOpId && String(op._uuid || "") === vmOpId){
      return;
    }
  }
  let spark=Array.isArray(op.spark)?op.spark:[];
  if(Array.isArray(INCOME_HISTORY) && INCOME_HISTORY.length){
    const daysInMon = new Date(NOW.getFullYear(), NOW.getMonth()+1, 0).getDate();
    spark = Array(daysInMon).fill(0);
    INCOME_HISTORY.forEach(h=>{
      if((h.status||"") !== "approved") return;
      if(String(h.tg||"") !== String(op.tg||"")) return;
      const d = _entryDate(h);
      if(!d || d.getFullYear()!==NOW.getFullYear() || d.getMonth()!==NOW.getMonth()) return;
      spark[d.getDate()-1] += Math.max(0, Number(h.amt||0));
    });
    op.spark = spark;
    const prevFrom = new Date(NOW.getFullYear(), NOW.getMonth()-1, 1);
    // op.earned is the month up to today: the previous month is counted up to the same date.
    const prevTo = samePeriodLastMonth(new Date(NOW.getFullYear(), NOW.getMonth(), 1), NOW).to;
    op.prev_earned = sumEntriesAmount(getApprovedEntriesByExplicitRange(prevFrom, prevTo, {opTg: op.tg}));
  }
  op.earned = spark.slice(0, DAY_OF_MONTH).reduce((a,b)=>a+b,0);
  if(typeof op.prev_earned !== "number"){
    op.prev_earned = spark.reduce((a,b)=>a+b,0) * 0.87;
  }
  op.paid_total = (op.paid_history||[]).reduce((s,p)=>s+(p.amt||0),0);
  op.salary = Number(op.salary || 0);
  op.bonus = 0;
  op.owed = Math.max(Number(op.owed || op.salary || 0) - (op.paid_total||0), 0);
}

function recalcAllData(){
  OPS.forEach(op=>{
    recalcOperator(op);
    syncOperatorAlltimeFromHistory(op);
  });
  DB_OPS.forEach(op=>{
    recalcOperator(op);
    syncOperatorAlltimeFromHistory(op);
  });
}

function buildPersistableState(){
  return {
    ops: OPS,
    dbOps: DB_OPS,
    models: MODELS,
    expenses: EXPENSES,
    incomeHistory: INCOME_HISTORY,
    shifts: SHIFTS,
    ui: {
      isAdmin: S.isAdmin,
      analyticsTab: S.analyticsTab,
      analyticsPeriod: S.analyticsPeriod,
      analyticsOpId: S.analyticsOpId,
      analyticsCustomFrom: S.analyticsCustomFrom,
      analyticsCustomTo: S.analyticsCustomTo,
      analyticsSelectedDay: S.analyticsSelectedDay,
      salaryTab: S.salaryTab,
      projTab: S.projTab,
      shiftWeekOffset: S.shiftWeekOffset,
      shiftStart: S.shiftStart,
      shiftCalYear: S.shiftCalYear,
      shiftCalMonth: S.shiftCalMonth,
      myShifts: S.myShifts ? Array.from(S.myShifts) : null,
      shiftCalDraftOffset: S.shiftCalDraftOffset,
      shiftDraftDirty: S.shiftDraftDirty,
      shiftDraftSourceId: S.shiftDraftSourceId,
      shiftPickerOpen: S.shiftPickerOpen,
      shiftEditApproved: S.shiftEditApproved,
      showOtherShifts: S.showOtherShifts,
      otherShiftsVisible: Array.from(S.otherShiftsVisible||[]),
      shiftsSubmitted: S.shiftsSubmitted,
      shiftsEditing: S.shiftsEditing,
      shiftCalWeeksVisible: S.shiftCalWeeksVisible,
      opPayDetailsOpen: S.opPayDetailsOpen,
      opGoalTab: S.opGoalTab,
      opStatsPeriod: S.opStatsPeriod,
      opStatsPeriodCustomFrom: S.opStatsPeriodCustomFrom,
      opStatsPeriodCustomTo: S.opStatsPeriodCustomTo,
      opStatsCustomCalYear: S.opStatsCustomCalYear,
      opStatsCustomCalMonth: S.opStatsCustomCalMonth,
      opStatsCustomSurface: S.opStatsCustomSurface,
      incomeHistoryOpen: S.incomeHistoryOpen,
      incomeFormOpen: S.incomeFormOpen,
      lateIncomeMode: S.lateIncomeMode,
      expensesMonthOffset: S.expensesMonthOffset,
      analyticsDetailOpen: S.analyticsDetailOpen,
      opStatsDetailOpen: S.opStatsDetailOpen,
      opStatsDetailMonthOffset: S.opStatsDetailMonthOffset,
      analyticsDetailMonthOffset: S.analyticsDetailMonthOffset,
      adminJournalOperatorFilter: S.adminJournalOperatorFilter,
      adminJournalModelFilter: S.adminJournalModelFilter
    }
  };
}

function replaceArray(target, source){
  target.splice(0, target.length, ...(Array.isArray(source)?source:[]));
}

function replaceObject(target, source){
  Object.keys(target).forEach(k=>delete target[k]);
  Object.assign(target, source||{});
}

function applyLoadedState(data){
  if(!data) return;
  if(data.ops) replaceArray(OPS, data.ops);
  if(data.dbOps) replaceArray(DB_OPS, data.dbOps);
  if(data.models) replaceArray(MODELS, data.models);
  if(data.expenses) EXPENSES = data.expenses;
  if(data.incomeHistory){
    INCOME_HISTORY.splice(0, INCOME_HISTORY.length, ...data.incomeHistory);
  }
  if(data.shifts) replaceObject(SHIFTS, data.shifts);

  const ui=data.ui||{};
  if(ui.analyticsTab) S.analyticsTab = ui.analyticsTab;
  if(ui.analyticsPeriod) S.analyticsPeriod = ui.analyticsPeriod;
  if(ui.analyticsOpId) S.analyticsOpId = ui.analyticsOpId;
  if(typeof ui.analyticsCustomFrom==="string") S.analyticsCustomFrom = ui.analyticsCustomFrom;
  if(typeof ui.analyticsCustomTo==="string") S.analyticsCustomTo = ui.analyticsCustomTo;
  if(ui.analyticsSelectedDay) S.analyticsSelectedDay = ui.analyticsSelectedDay;
  if(ui.salaryTab) S.salaryTab = ui.salaryTab;
  if(ui.projTab) S.projTab = ui.projTab;
  if(typeof ui.shiftWeekOffset==="number") S.shiftWeekOffset = ui.shiftWeekOffset;
  if(typeof ui.shiftStart==="number" || ui.shiftStart===null) S.shiftStart = ui.shiftStart;
  if(typeof ui.shiftCalYear==="number") S.shiftCalYear = ui.shiftCalYear;
  if(typeof ui.shiftCalMonth==="number") S.shiftCalMonth = ui.shiftCalMonth;
  S.myShifts = Array.isArray(ui.myShifts) ? new Set(ui.myShifts) : null;
  if(typeof ui.shiftCalDraftOffset==="number") S.shiftCalDraftOffset = ui.shiftCalDraftOffset;
  if(typeof ui.shiftDraftDirty==="boolean") S.shiftDraftDirty = ui.shiftDraftDirty;
  if(typeof ui.shiftDraftSourceId==="string") S.shiftDraftSourceId = ui.shiftDraftSourceId;
  if(typeof ui.shiftPickerOpen==="boolean") S.shiftPickerOpen = ui.shiftPickerOpen;
  if(typeof ui.shiftEditApproved==="boolean") S.shiftEditApproved = ui.shiftEditApproved;
  if(typeof ui.showOtherShifts==="boolean") S.showOtherShifts = ui.showOtherShifts;
  S.otherShiftsVisible = new Set(Array.isArray(ui.otherShiftsVisible)?ui.otherShiftsVisible:[]);
  if(typeof ui.shiftsSubmitted==="boolean") S.shiftsSubmitted = ui.shiftsSubmitted;
  if(typeof ui.shiftsEditing==="boolean") S.shiftsEditing = ui.shiftsEditing;
  if(typeof ui.shiftCalWeeksVisible==="number") S.shiftCalWeeksVisible = ui.shiftCalWeeksVisible;
  if(typeof ui.opPayDetailsOpen==="boolean") S.opPayDetailsOpen = ui.opPayDetailsOpen;
  if(ui.opGoalTab) S.opGoalTab = ui.opGoalTab;
  if(ui.opStatsPeriod) S.opStatsPeriod = ui.opStatsPeriod;
  if(typeof ui.opStatsPeriodCustomFrom==="string") S.opStatsPeriodCustomFrom = ui.opStatsPeriodCustomFrom;
  if(typeof ui.opStatsPeriodCustomTo==="string") S.opStatsPeriodCustomTo = ui.opStatsPeriodCustomTo;
  if(typeof ui.opStatsCustomCalYear==="number") S.opStatsCustomCalYear = ui.opStatsCustomCalYear;
  if(typeof ui.opStatsCustomCalMonth==="number") S.opStatsCustomCalMonth = ui.opStatsCustomCalMonth;
  if(typeof ui.opStatsCustomSurface==="string") S.opStatsCustomSurface = ui.opStatsCustomSurface;
  if(typeof ui.incomeHistoryOpen==="boolean") S.incomeHistoryOpen = ui.incomeHistoryOpen;
  if(typeof ui.incomeFormOpen==="boolean") S.incomeFormOpen = ui.incomeFormOpen;
  if(typeof ui.lateIncomeMode==="boolean") S.lateIncomeMode = ui.lateIncomeMode;
  if(typeof ui.expensesMonthOffset==="number") S.expensesMonthOffset = ui.expensesMonthOffset;
  if(typeof ui.analyticsDetailOpen==="boolean") S.analyticsDetailOpen = ui.analyticsDetailOpen;
  if(typeof ui.opStatsDetailOpen==="boolean") S.opStatsDetailOpen = ui.opStatsDetailOpen;
  if(typeof ui.opStatsDetailMonthOffset==="number") S.opStatsDetailMonthOffset = ui.opStatsDetailMonthOffset;
  if(typeof ui.analyticsDetailMonthOffset==="number") S.analyticsDetailMonthOffset = ui.analyticsDetailMonthOffset;
  if(typeof ui.adminJournalOperatorFilter==="string") S.adminJournalOperatorFilter = ui.adminJournalOperatorFilter;
  if(typeof ui.adminJournalModelFilter==="string") S.adminJournalModelFilter = ui.adminJournalModelFilter;

  recalcAllData();
}

function _queryClient(){
  return window.MiniAppQueryClient || null;
}

function _domainTtl(name){
  const spec = window.MiniAppDomainRegistry && window.MiniAppDomainRegistry.get(name);
  return spec ? spec.ttlMs : 15000;
}

function _domainFresh(name){
  const qc = window.MiniAppQueryClient;
  if(!qc || typeof qc.isFresh !== "function") return false;
  return qc.isFresh(name, _domainTtl(name));
}

function _hydrateIfFreshSkip(domainName, loaderFn){
  if(_domainFresh(domainName)){
    return Promise.resolve(window.MiniAppQueryClient?.getData?.(domainName) ?? null);
  }
  return Promise.resolve(loaderFn()).catch(()=>null);
}

function _withTimeout(promise, ms){
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve)=>setTimeout(()=>resolve("__timeout__"), Number(ms || 1200))),
  ]);
}

function applyAgencyGoalPayload(agencyGoal, canEdit){
  AGENCY_GOAL = agencyGoal || null;
  if(canEdit != null) AGENCY_GOAL_CAN_EDIT = !!canEdit;
  window.MiniAppQueryClient?.setQueryData?.("goals", {
    agency: AGENCY_GOAL,
    teamGoal: TEAM_GOAL || 0,
  });
}

function applyTeamProgressPayload(progress, teamGoalRow){
  if(!progress) return false;
  const p = progress || {};
  TEAM_TOTAL = Number(p.team_total || 0);
  if(teamGoalRow === null || Number(p.team_goal) === 0){
    TEAM_GOAL = Number(p.team_goal || 0);
  }else{
    TEAM_GOAL = Number(p.team_goal || TEAM_GOAL || 0);
  }
  TEAM_PCT = Number(p.team_pct || 0);
  EXPECTED_BY_NOW = Number(p.expected_by_now || 0);
  TEMPO_PCT = Number(p.tempo_pct || 0);
  TEAM_DAILY = Array.isArray(p.daily) ? p.daily : [];
  TEAM_BEST_DAY = p.best_day || null;
  TEAM_WORST_DAY = p.worst_day || null;
  TEAM_OPERATOR_PERIOD_TOTALS = Array.isArray(p.operators) ? p.operators : [];
  syncTeamOperatorTargets(TEAM_OPERATOR_PERIOD_TOTALS);
  if(teamGoalRow){
    const tg = teamGoalRow;
    const from = parseIsoDate(String(tg.date_from || ""));
    const to = parseIsoDate(String(tg.date_to || ""));
    if(from) TEAM_GOAL_FROM = from;
    if(to) TEAM_GOAL_TO = to;
  }
  return true;
}

function buildStatsScreenVm(payload){
  if(!payload || !payload.ok || !payload.teams) return null;
  return {
    ok: true,
    screen: "stats",
    role: payload.role || (payload.teams && payload.teams.role) || "operator",
    teams: payload.teams,
    team_progress: payload.goals?.team_progress || null,
    team_goal: payload.goals?.team_goal || null,
    meta: payload.meta || {},
  };
}

function applyScreenPayload(route, payload){
  if(!payload || !payload.ok) return false;
  const page = String(route || "");
  if(page === "stats"){
    if(payload.teams){
      S.teamDashboard = payload.teams;
      S.teamDashboardLoaded = true;
      window.MiniAppStore?.bindDomains?.({ teams: payload.teams });
      window.MiniAppQueryClient?.setQueryData?.("teams", payload.teams);
    }
    if(payload.team_progress){
      applyTeamProgressPayload(payload.team_progress, payload.team_goal || null);
    }
    const statsEntries = payload.income_analytics?.entries_recent;
    if(!S.isAdmin && Array.isArray(statsEntries) && statsEntries.length){
      applyIncomeSummaryPayload({ ok: true, entries: statsEntries }, { skipRecalc: true });
    }
    if(!S.isAdmin && S.page === "stats" && !S.statsOp && !S.__opStatsRefreshPending && typeof renderOpGoalPage === "function"){
      requestAnimationFrame(()=>renderOpGoalPage({ soft: true, refreshed: true }));
    }
    return true;
  }
  if(page === "salary"){
    return applyPayrollSummaryPayload(payload);
  }
  if(page === "analytics"){
    if(Array.isArray(payload.entries) && payload.entries.length){
      applyIncomeSummaryPayload(payload);
    }
    return true;
  }
  if(page === "income"){
    if(payload.people && Array.isArray(payload.people.models)){
      replaceModelsFromApi(payload.people.models);
      if(typeof applyPlatformsFromApi === "function"){ applyPlatformsFromApi(payload.people.platforms); applyModelGroupsFromApi(payload.people.model_groups); }
      const currentPeople = window.MiniAppStore?.getState?.()?.domains?.people || {};
      const nextPeople = { ...currentPeople, ...payload.people };
      window.MiniAppStore?.bindDomains?.({ people: nextPeople });
      window.MiniAppQueryClient?.setQueryData?.("people", nextPeople);
    }
    if(payload.requisites){
      if(Array.isArray(payload.requisites.requisites) && typeof setPaymentRequisites === "function"){
        setPaymentRequisites(payload.requisites.requisites, payload.requisites.version || "");
      }
      if(payload.requisites.tree && typeof setPaymentRequisitesTree === "function"){
        setPaymentRequisitesTree(payload.requisites.tree);
      }else if(Array.isArray(payload.requisites.groups) && typeof buildRequisitesTreeClient === "function" && typeof setPaymentRequisitesTree === "function"){
        setPaymentRequisitesTree(buildRequisitesTreeClient(payload.requisites.groups || [], payload.requisites.requisites || []));
      }
      if(typeof syncIncomeVmRequisites === "function") syncIncomeVmRequisites();
    }
    if(Array.isArray(payload.kpi_subtypes)){
      KPI_SUBTYPES.splice(0, KPI_SUBTYPES.length, ...payload.kpi_subtypes.map(s=>({
        id: String(s.id||""),
        external_id: String(s.external_id||""),
        label: String(s.label||""),
        icon: String(s.icon||"🎯"),
        sort_order: parseInt(s.sort_order||100, 10)||100,
        is_active: s.is_active !== false,
      })));
    }
    if(payload.shift){
      applyIncomeShiftSession(payload.shift, { force: false });
    }
    if(Array.isArray(payload.entries)){
      applyIncomeSummaryPayload(payload, { skipRecalc: !S.isAdmin });
    }
    if(S.page === "income" && typeof renderIncome === "function"){
      requestAnimationFrame(()=>renderIncome());
    }
    return true;
  }
  if(page === "profile"){
    return applyProfileSummaryPayload(payload);
  }
  if(page === "project"){
    if(payload.people){
      _applyPeoplePayload(payload.people);
    }
    if(payload.shifts) S.projectShiftSummary = payload.shifts;
    return true;
  }
  if(page === "dashboard"){
    return true;
  }
  return false;
}

function getTeamProgressFromVm(){
  const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
  const p = statsVm?.team_progress;
  if(!p) return null;
  return {
    teamTotal: Number(p.team_total || 0),
    teamGoal: Number(p.team_goal || 0),
    teamPct: Number(p.team_pct || 0),
    expectedByNow: Number(p.expected_by_now || 0),
    tempoPct: Number(p.tempo_pct || 0),
    daily: Array.isArray(p.daily) ? p.daily : [],
    bestDay: p.best_day || null,
    worstDay: p.worst_day || null,
    operatorTotals: Array.isArray(p.operators) ? p.operators : [],
  };
}
window.getTeamProgressFromVm = getTeamProgressFromVm;

function getScreenVmOrNull(route){
  const entry = window.MiniAppStore?.getScreenData?.(route);
  if(entry && entry.status === "ready" && entry.vm && entry.vm.ok) return entry.vm;
  return null;
}

function normalizeShiftStartMs(raw){
  if(raw == null || raw === "") return null;
  if(typeof raw === "number" && !isNaN(raw)) return raw;
  const ts = new Date(raw).getTime();
  return isNaN(ts) ? null : ts;
}
window.normalizeShiftStartMs = normalizeShiftStartMs;

function applyIncomeShiftSession(shift, opts){
  if(!shift) return;
  const options = opts || {};
  const incomingSession = shift.session || null;
  const incomingStarted = normalizeShiftStartMs(incomingSession?.started_at);
  const localStarted = normalizeShiftStartMs(S.shiftSession?.started_at) ?? normalizeShiftStartMs(S.shiftStart);
  if(incomingStarted == null && localStarted != null && !options.force){
    S.shiftPendingClose = shift.pending_close || S.shiftPendingClose || null;
    S.shiftClosePending = shift.pending_close || S.shiftClosePending || null;
    return;
  }
  if(incomingStarted != null){
    S.shiftStart = incomingStarted;
    S.shiftSession = incomingSession;
  }else if(options.force || options.allowClear){
    S.shiftStart = null;
    S.shiftSession = null;
  }
  S.shiftPendingClose = shift.pending_close || null;
  S.shiftClosePending = shift.pending_close || null;
}
window.applyIncomeShiftSession = applyIncomeShiftSession;

function patchIncomeScreenShift(session, pendingClose, opts){
  const options = opts || {};
  const patchShift = {
    session: session || null,
    pending_close: pendingClose || null,
  };
  applyIncomeShiftSession(patchShift, {
    force: options.force === true || !!session?.started_at,
    allowClear: options.allowClear === true,
  });
  const vm = getIncomeScreenVmFull() || buildIncomeFallbackVm();
  if(!vm) return;
  const next = {
    ...vm,
    shift: patchShift,
  };
  window.MiniAppQueryClient?.setQueryData?.("screen:income", next);
  window.MiniAppStore?.setScreenData?.("income", next);
}
window.patchIncomeScreenShift = patchIncomeScreenShift;

function _bootstrapIncomeModels(){
  const people = window.MiniAppStore?.getState?.()?.domains?.people
    || window.MiniAppQueryClient?.getData?.("people");
  if(Array.isArray(people?.models) && people.models.length) return people.models;
  if(!Array.isArray(MODELS) || !MODELS.length) return [];
  return MODELS.map(m=>({
    id: m._uuid,
    name: m.name,
    is_active: m.active !== false,
    total_earned: m.alltime_earned,
    standard_earned: m.standard_earned,
    alt_earned: m.alt_earned,
    kpi_count: m.kpi_count,
  }));
}

// ═══════════════════════════════════════════════════════════════
// DATA ZONES (do not mix reads across zones)
//   A — Legacy income: INCOME_HISTORY / loadIncomeHistory (admin analytics, day sheets, realtime)
//   B — Operator VM: screen:income, screen:stats (operator income + goals UI)
//   C — Admin notifications: S.adminPaymentApprovals / screen:profile.notifications / NotificationApi
// ═══════════════════════════════════════════════════════════════

function readOperatorIncomeVm(field){
  const vm = getIncomeScreenVmFull();
  if(!vm) return [];
  let rows = Array.isArray(vm[field]) ? vm[field] : [];
  if(!rows.length && S.operatorId){
    const pool = Array.isArray(vm.entries) ? vm.entries : [];
    const opId = String(S.operatorId);
    const own = pool.filter(e => String(e.operator_id || e.operatorId || "") === opId);
    if(field === "entries_today"){
      const today = new Date().toISOString().slice(0, 10);
      rows = own.filter(e => String(e.occurred_at || e.created_at || e.occurredAt || "").slice(0, 10) === today);
    }else if(field === "entries_recent"){
      rows = own.slice(0, 40);
    }
  }
  return rows.map(e=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e);
}
window.readOperatorIncomeVm = readOperatorIncomeVm;

function readAdminIncomeLegacy(){
  return Array.isArray(INCOME_HISTORY) ? INCOME_HISTORY : [];
}
window.readAdminIncomeLegacy = readAdminIncomeLegacy;

async function refreshOperatorIncomeScreen(){
  if(typeof loadScreenData === "function"){
    await loadScreenData("income", { force: true, keepStale: true }).catch(()=>null);
  }
  if(S.page === "income" && typeof renderIncome === "function") renderIncome();
}
window.refreshOperatorIncomeScreen = refreshOperatorIncomeScreen;

async function refreshOperatorStatsScreen(){
  if(S.isAdmin) return;
  if(typeof loadScreenData === "function"){
    await loadScreenData("stats", { force: true, keepStale: true }).catch(()=>null);
  }
  if(S.page === "stats" && typeof renderStats === "function") renderStats();
}
window.refreshOperatorStatsScreen = refreshOperatorStatsScreen;

function buildIncomeFallbackVm(){
  const models = _bootstrapIncomeModels();
  if(!models.length) return null;
  return {
    ok: true,
    people: { models },
    shift: {
      session: S.shiftSession || null,
      pending_close: S.shiftPendingClose || S.shiftClosePending || null,
    },
    totals: { today: { approved_amount: 0 } },
    entries_recent: [],
    entries_today: [],
    kpi_subtypes: Array.isArray(KPI_SUBTYPES) ? KPI_SUBTYPES.slice() : [],
    meta: { fallback: true },
  };
}

function getIncomeScreenVmFull(){
  const vm = getScreenVmOrNull("income");
  if(vm) return vm;
  const cached = window.MiniAppQueryClient?.getData?.("screen:income");
  return cached && cached.ok ? cached : null;
}

function getIncomeScreenVm(){
  return getIncomeScreenVmFull() || buildIncomeFallbackVm();
}

function getIncomeRenderContext(){
  const vm = getIncomeScreenVm();
  if(vm) return vm;
  return {
    ok: true,
    people: { models: [] },
    shift: {
      session: S.shiftSession || null,
      pending_close: S.shiftPendingClose || S.shiftClosePending || null,
    },
    totals: { today: { approved_amount: 0 } },
    entries_recent: [],
    entries_today: [],
    kpi_subtypes: Array.isArray(KPI_SUBTYPES) ? KPI_SUBTYPES.slice() : [],
    meta: { shell: true },
  };
}
window.getIncomeScreenVm = getIncomeScreenVm;
window.getIncomeScreenVmFull = getIncomeScreenVmFull;
window.buildIncomeFallbackVm = buildIncomeFallbackVm;
window.getIncomeRenderContext = getIncomeRenderContext;

function getProfileScreenVm(){
  return getScreenVmOrNull("profile");
}
window.getProfileScreenVm = getProfileScreenVm;

function getSalaryScreenVm(){
  return getScreenVmOrNull("salary");
}
window.getSalaryScreenVm = getSalaryScreenVm;

function getProjectScreenVm(){
  return getScreenVmOrNull("project");
}
window.getProjectScreenVm = getProjectScreenVm;

function getAnalyticsScreenVm(){
  if(S.isAdmin && typeof buildLegacyAnalyticsVm === "function"){
    return buildLegacyAnalyticsVm();
  }
  const vm = getScreenVmOrNull("analytics");
  if(!vm || !analyticsVmMatchesPeriod(vm, S.analyticsPeriod || "month")) return null;
  return vm;
}
window.getAnalyticsScreenVm = getAnalyticsScreenVm;

function invalidateDashboardScreenCache(){
  window.MiniAppStore?.invalidateScreens?.(["dashboard"]);
  window.MiniAppQueryClient?.invalidate?.("screen:dashboard");
}
window.invalidateDashboardScreenCache = invalidateDashboardScreenCache;

function ensureOwnerDashboardPeriod(){
  if(!S.__ownerDashboardPeriodInitialized){
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Kyiv",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date()).reduce((out, part) => {
      if(part.type !== "literal") out[part.type] = part.value;
      return out;
    }, {});
    const day = Number(parts.day || 1);
    S.ownerDashboardPeriod = {
      kind: day <= 15 ? "first_half" : "second_half",
      month: `${parts.year}-${parts.month}`,
      from: "",
      to: "",
    };
    S.__ownerDashboardPeriodInitialized = true;
  }
  if(!S.ownerDashboardPeriod || !S.ownerDashboardPeriod.kind){
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Kyiv",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now).reduce((out, part) => {
      if(part.type !== "literal") out[part.type] = part.value;
      return out;
    }, {});
    S.ownerDashboardPeriod = {
      kind: Number(parts.day || 1) <= 15 ? "first_half" : "second_half",
      month: `${parts.year}-${parts.month}`,
      from: "",
      to: "",
    };
  }
  return S.ownerDashboardPeriod;
}
window.ensureOwnerDashboardPeriod = ensureOwnerDashboardPeriod;

let __dashboardFetchSeq = 0;

function dashboardVmMatchesPeriod(vm, period){
  if(!vm || !vm.ok) return false;
  const p = period || ensureOwnerDashboardPeriod();
  const kind = p.kind || "today";
  if(!vm.period || !vm.period.kind) return kind === "today";
  if(kind === "today") return vm.period.kind === "today";
  if(kind === "custom"){
    return vm.period.kind === "custom"
      && String(vm.period.from || "") === String(p.from || "")
      && String(vm.period.to || "") === String(p.to || "");
  }
  if(kind === "first_half" || kind === "second_half" || kind === "month"){
    const month = String(p.month || "").slice(0, 7);
    const vmMonth = String(vm.period.month || vm.period.from || "").slice(0, 7);
    if(vm.period.kind !== kind) return false;
    return !month || vmMonth === month;
  }
  return true;
}
window.dashboardVmMatchesPeriod = dashboardVmMatchesPeriod;

function _dashboardErrIsStaleForbidden(err){
  if(!err) return false;
  const status = Number(err.status || 0);
  const code = String(err.code || err.message || "");
  return status === 403 || code === "forbidden";
}

function getDashboardScreenVm(){
  ensureOwnerDashboardPeriod();
  return getScreenVmOrNull("dashboard");
}
window.getDashboardScreenVm = getDashboardScreenVm;

function _screenQueryKey(route){
  if(route === "stats") return "screen:stats";
  if(route === "salary") return "screen:salary";
  if(route === "analytics") return "screen:analytics:" + String(S.analyticsPeriod || "month");
  // Item 27: a teamlead-operator has both a teamlead and an operator "income"/"profile" screen.
  if(route === "income") return "screen:income" + (S.__opCtx ? ":op" : "");
  if(route === "profile") return "screen:profile" + (S.__opCtx ? ":op" : "");
  if(route === "project") return "screen:project";
  if(route === "dashboard"){
    const p = ensureOwnerDashboardPeriod();
    return "screen:dashboard:" + JSON.stringify([
      p.kind || "today", p.month || "", p.from || "", p.to || "",
    ]);
  }
  return "screen:" + String(route || "");
}
window._screenQueryKey = _screenQueryKey;

function _screenDomainName(route){
  if(route === "stats") return "screenStats";
  if(route === "salary") return "screenSalary";
  if(route === "analytics") return "screenAnalytics";
  if(route === "income") return "screenIncome";
  if(route === "profile") return "screenProfile";
  if(route === "project") return "screenProject";
  if(route === "dashboard") return "screenDashboard";
  return null;
}

function _analyticsVmPeriod(vm){
  const kind = vm?.period?.kind;
  if(kind) return String(kind);
  return String(S.analyticsPeriod || "month");
}

function analyticsVmMatchesPeriod(vm, period){
  if(!vm || !vm.ok) return false;
  return _analyticsVmPeriod(vm) === String(period || S.analyticsPeriod || "month");
}
window.analyticsVmMatchesPeriod = analyticsVmMatchesPeriod;

function analyticsScreenReady(payload){
  const vm = payload || {};
  if(!vm.ok || !vm.totals) return false;
  if(vm.meta && vm.meta.legacy) return true;
  if(!analyticsVmMatchesPeriod(vm, S.analyticsPeriod || "month")) return false;
  return true;
}
window.analyticsScreenReady = analyticsScreenReady;

function dashboardScreenReady(payload){
  const vm = payload || {};
  return !!(vm.ok && vm.radar && vm.snapshot && vm.waterfall);
}
window.dashboardScreenReady = dashboardScreenReady;

function salaryScreenReady(payload){
  const vm = payload || {};
  if(!vm.ok) return false;
  if(Array.isArray(vm.operators) || Array.isArray(vm.models)) return true;
  if(vm.meta && vm.meta.payroll_ready === true) return true;
  if(vm.payroll) return true;
  return false;
}
window.salaryScreenReady = salaryScreenReady;

function incomeScreenReady(payload){
  const vm = payload || {};
  if(!vm.ok) return false;
  if(S.isAdmin) return true;
  return !!(
    vm.people && Array.isArray(vm.people.models) &&
    vm.shift && typeof vm.shift === "object"
  );
}
window.incomeScreenReady = incomeScreenReady;

function profileScreenReady(payload){
  const vm = payload || {};
  if(!vm.ok) return false;
  if(S.isAdmin) return true;
  return !!(vm.operator && vm.payroll && vm.notifications && vm.shift && vm.shift.calendar);
}
window.profileScreenReady = profileScreenReady;

function screenLoadError(route){
  const entry = window.MiniAppStore?.getScreenData?.(route);
  return entry && entry.status === "error" ? entry.error : null;
}
window.screenLoadError = screenLoadError;

function screenErrorHtml(route, title, err){
  const status = Number(err?.status || 0);
  const code = String(err?.code || err?.message || "");
  if(status === 401 || code === "unauthorized"){
    return `<div class="card" style="margin:12px;text-align:center"><div style="font-size:14px;font-weight:900;color:var(--red)">Сессия истекла</div><div style="font-size:12px;color:var(--hint);margin-top:6px">Откройте приложение заново или войдите через Telegram.</div><button class="btn" style="margin-top:10px" onclick="window.location.href=AuthApi.browserLoginUrl()">Войти</button></div>`;
  }
  if(status === 403 || code === "forbidden" || code.includes("_disabled")){
    return `<div class="card" style="margin:12px;text-align:center"><div style="font-size:14px;font-weight:900;color:var(--red)">Нет доступа</div><div style="font-size:12px;color:var(--hint);margin-top:6px">${title} недоступна для этого аккаунта.</div></div>`;
  }
  const safeCode = typeof escapeHtml === "function" ? escapeHtml(code || "Ошибка соединения") : String(code || "Ошибка соединения");
  return `<div class="card" style="margin:12px;text-align:center"><div style="font-size:14px;font-weight:900;color:var(--red)">Не удалось загрузить</div><div style="font-size:12px;color:var(--hint);margin-top:6px">${safeCode}</div><button class="btn" style="margin-top:10px" onclick="loadScreenData('${String(route).replace(/'/g,"")}', { force:true, keepStale:true }).then(()=>MiniAppPageController.renderCached('${String(route).replace(/'/g,"")}')).catch(()=>null)">Повторить</button></div>`;
}
window.screenErrorHtml = screenErrorHtml;

function bumpDashboardFetchSeq(){
  return ++__dashboardFetchSeq;
}
window.bumpDashboardFetchSeq = bumpDashboardFetchSeq;

function _storeScreenPayload(page, payload){
  if(!payload || !payload.ok) throw new Error(payload?.error || "screen_load_failed");
  if(page === "dashboard" && typeof dashboardVmMatchesPeriod === "function" && !dashboardVmMatchesPeriod(payload)){
    return payload;
  }
  applyScreenPayload(page, payload);
  window.MiniAppStore?.setScreenData?.(page, payload);
  return payload;
}

async function loadScreenData(route, opts){
  const options = opts || {};
  const page = String(route || "");
  if(typeof ScreenApi === "undefined") throw new Error("screen_api_missing");
  const qc = _queryClient();
  const key = _screenQueryKey(page);
  const spec = window.MiniAppDomainRegistry && window.MiniAppDomainRegistry.get(_screenDomainName(page));
  const ttl = spec ? spec.ttlMs : 30000;
  const effectiveForce = !!options.force;
  const effectiveServerRefresh = !!options.serverRefresh;

  if(effectiveForce && qc){
    qc.invalidate(key);
  }

  if(!effectiveForce && qc && qc.isFresh(key, ttl)){
    const cached = qc.getData(key);
    if(cached && cached.ok){
      return _storeScreenPayload(page, cached);
    }
  }

  const existingEntry = window.MiniAppStore?.getScreenData?.(page);
  if(!(existingEntry && existingEntry.status === "ready" && existingEntry.vm && options.keepStale !== false)){
    window.MiniAppStore?.markScreenLoading?.(page);
  }
  const loader = async () => {
    const fetchSeq = page === "dashboard" ? ++__dashboardFetchSeq : 0;
    const period = page === "analytics"
      ? (S.analyticsPeriod || "month")
      : (page === "dashboard" ? ensureOwnerDashboardPeriod().kind : "");
    const analyticsRange = page === "analytics" && Number(S.analyticsPeriodShift || 0) !== 0
      && typeof getAnalyticsRange === "function" ? getAnalyticsRange() : null;
    const dashboardPeriod = page === "dashboard" ? Object.assign({}, ensureOwnerDashboardPeriod()) : {};
    const r = await ScreenApi.load(page, {
      period,
      customFrom: analyticsRange?.from ? toIsoDate(analyticsRange.from) : "",
      customTo: analyticsRange?.to ? toIsoDate(analyticsRange.to) : "",
      periodMonth: dashboardPeriod.month,
      customFrom: dashboardPeriod.from,
      customTo: dashboardPeriod.to,
      refresh: effectiveServerRefresh,
      miniappPriority: options.priority || (page === "dashboard" && effectiveForce ? "critical" : "background"),
      miniappTimeoutMs: options.timeoutMs || (page === "dashboard" ? 20000 : undefined),
    });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      const err = new Error(d.error || "screen_load_failed");
      err.status = r.status;
      err.code = d.error || "";
      if(r.status === 401 && !String(window.Telegram?.WebApp?.initData || "").trim() && typeof AuthApi !== "undefined"){
        setTimeout(()=>{ window.location.href = AuthApi.browserLoginUrl(); }, 0);
      }
      throw err;
    }
    if(page === "dashboard" && fetchSeq !== __dashboardFetchSeq) return d;
    return _storeScreenPayload(page, d);
  };
  try{
    if(!qc) return loader();
    const data = await qc.loadQuery(key, loader, { force: effectiveForce, ttlMs: ttl });
    if(data && data.ok){
      if(page !== "dashboard" || dashboardVmMatchesPeriod(data)){
        _storeScreenPayload(page, data);
      }
    }
    return data;
  }catch(e){
    const entry = window.MiniAppStore?.getScreenData?.(page);
    if(!(entry && entry.status === "ready" && entry.vm && entry.vm.ok)){
      if(entry){
        entry.status = "error";
        entry.error = e;
      }
    }
    throw e;
  }
}
window.loadScreenData = loadScreenData;

function _screenPayloadRenderable(page, payload){
  if(!payload || !payload.ok) return false;
  if(page === "salary" && typeof salaryScreenReady === "function") return salaryScreenReady(payload);
  if(page === "analytics" && typeof analyticsScreenReady === "function") return analyticsScreenReady(payload);
  if(page === "income" && typeof incomeScreenReady === "function") return incomeScreenReady(payload);
  if(page === "profile" && typeof profileScreenReady === "function") return profileScreenReady(payload);
  if(page === "dashboard" && typeof dashboardScreenReady === "function") return dashboardScreenReady(payload);
  return true;
}

async function loadIncomeScreenFast(opts){
  const options = opts || {};
  return loadScreenData("income", {
    force: !!options.force,
    keepStale: options.keepStale !== false,
    serverRefresh: !!options.serverRefresh,
  });
}
window.loadIncomeScreenFast = loadIncomeScreenFast;

async function ensureScreenLoaded(route, opts){
  const options = opts || {};
  const page = String(route || "");
  const defaultTries = page === "income" ? 2 : 4;
  const defaultDelay = page === "income" ? 400 : 1200;
  const tries = Math.max(1, Number(options.tries != null ? options.tries : defaultTries));
  const delayMs = Number(options.delayMs != null ? options.delayMs : defaultDelay);
  let lastErr = null;
  for(let i = 0; i < tries; i++){
    try{
      const data = await loadScreenData(page, {
        force: !!options.force || i > 0,
        serverRefresh: !!options.serverRefresh && i === 0,
        keepStale: options.keepStale !== false,
        priority: options.priority,
        timeoutMs: options.timeoutMs,
      });
      if(data && _screenPayloadRenderable(page, data)) return data;
      if(data && data.ok && page === "income" && data.people?.models && data.shift){
        return data;
      }
      if(data && data.ok) lastErr = new Error(page + "_not_ready");
    }catch(e){
      lastErr = e;
    }
    if(i < tries - 1){
      await new Promise((resolve)=>setTimeout(resolve, delayMs));
    }
  }
  throw lastErr || new Error("screen_load_failed");
}
window.ensureScreenLoaded = ensureScreenLoaded;

function prefetchScreenRoutes(){
  const lightRoutes = ["profile"];
  if(!S.isAdmin) lightRoutes.push("income");
  if(S.isAdmin) lightRoutes.push("project");
  const heavyRoutes = [];
  if(S.isAdmin){
    if(canManagePayroll()) heavyRoutes.push("salary");
    if(canViewAnalytics()) heavyRoutes.push("analytics");
    if(typeof canAccessDashboard === "function" && canAccessDashboard()) heavyRoutes.push("dashboard");
  }
  const loadRoutes = (routes)=>Promise.all(
    routes.map((route) => Promise.resolve(loadScreenData(route)).catch(()=>null))
  );
  const lightPromise = loadRoutes(lightRoutes);
  const heavyPromise = heavyRoutes.length
    ? new Promise((resolve)=>{
        setTimeout(()=>{ loadRoutes(heavyRoutes).then(resolve).catch(()=>resolve(null)); }, 4000);
      })
    : Promise.resolve(null);
  return Promise.all([lightPromise, heavyPromise]).then(()=>null);
}
window.prefetchScreenRoutes = prefetchScreenRoutes;

async function refreshSalaryScreen(opts){
  const options = opts || {};
  return ensureScreenLoaded("salary", {
    tries: Number(options.tries || 4),
    delayMs: Number(options.delayMs || 1200),
    force: options.force !== false,
    serverRefresh: options.serverRefresh != null ? !!options.serverRefresh : !!S.isAdmin,
    keepStale: options.keepStale !== false,
  });
}
window.refreshSalaryScreen = refreshSalaryScreen;

function _applyPeoplePayload(people){
  if(!people || typeof people !== "object") return;
  if(Array.isArray(people.operators)){
    replaceOperatorsFromApi(people.operators);
  }
  if(Array.isArray(people.models)){
    replaceModelsFromApi(people.models);
  }
  if(typeof applyPlatformsFromApi === "function"){ applyPlatformsFromApi(people.platforms); applyModelGroupsFromApi(people.model_groups); }
  const nextPeople = {
    operators: DB_OPS.slice(),
    models: MODELS.slice(),
    admins: ADMINS.slice(),
  };
  window.MiniAppStore?.bindDomains?.({ people: nextPeople });
  window.MiniAppQueryClient?.setQueryData?.("people", nextPeople);
}

function applyBootstrapPayload(payload){
  if(!payload || !payload.ok) return false;
  if(payload.people){
    _applyPeoplePayload(payload.people);
  }
  if(payload.teams){
    S.teamDashboard = payload.teams;
    S.teamDashboardLoaded = true;
    window.MiniAppStore?.bindDomains?.({ teams: payload.teams });
    window.MiniAppQueryClient?.setQueryData?.("teams", payload.teams);
  }
  if(payload.goals && (payload.goals.agency_goal || payload.goals.agency_can_edit || payload.goals.can_edit)){
    applyAgencyGoalPayload(
      payload.goals.agency_goal || null,
      payload.goals.agency_can_edit === true
        || payload.goals.can_edit === true
        || payload.goals.agency_goal?.can_edit === true
    );
  }
  if(!AGENCY_GOAL_CAN_EDIT && payload.scope && payload.scope.is_owner === true){
    AGENCY_GOAL_CAN_EDIT = true;
  }
  if(payload.goals && (payload.goals.agency_goal || AGENCY_GOAL_CAN_EDIT)){
    window.MiniAppStore?.bindDomains?.({ goals: payload.goals });
  }
  if(payload.goals && payload.goals.team_progress){
    applyTeamProgressPayload(payload.goals.team_progress, payload.goals.team_goal || null);
  }
  const statsVm = buildStatsScreenVm(payload);
  if(statsVm){
    window.MiniAppStore?.setScreenData?.("stats", statsVm);
    window.MiniAppQueryClient?.setQueryData?.("screen:stats", statsVm);
  }
  if(payload.notifications){
    S.__bootstrapNotificationCounters = payload.notifications;
    window.MiniAppStore?.bindDomains?.({ notifications: payload.notifications });
    window.MiniAppQueryClient?.setQueryData?.("bootstrapNotifications", payload.notifications);
  }
  window.MiniAppStore?.bindDomains?.({ bootstrap: payload });
  window.MiniAppQueryClient?.setQueryData?.("bootstrap", payload);
  if(Array.isArray(INCOME_HISTORY) && INCOME_HISTORY.length){
    recalcAllData();
  }
  if(!(payload.goals && payload.goals.team_progress)){
    recalcTeamStats();
  }
  return true;
}

async function loadPeopleDomain(force=false){
  const qc = _queryClient();
  if(!force && S.__criticalBootstrapPromise && !window.MiniAppQueryClient?.isFresh?.("people", _domainTtl("people"))){
    await _withTimeout(S.__criticalBootstrapPromise.catch(()=>null), 1200);
    if(window.MiniAppQueryClient?.isFresh?.("people", _domainTtl("people"))) return window.MiniAppQueryClient.getData("people");
  }
  if(!qc) return loadRealData();
  return qc.loadQuery("people", () => loadRealData(), { force, ttlMs: _domainTtl("people") });
}

async function loadTeamsDomain(force=false){
  const qc = _queryClient();
  if(!force && S.__criticalBootstrapPromise && !window.MiniAppQueryClient?.isFresh?.("teams", _domainTtl("teams"))){
    await _withTimeout(S.__criticalBootstrapPromise.catch(()=>null), 1200);
    if(window.MiniAppQueryClient?.isFresh?.("teams", _domainTtl("teams"))) return window.MiniAppQueryClient.getData("teams");
  }
  const loader = async () => {
    const data = await loadTeamDashboard(!!force);
    window.MiniAppStore?.bindDomains?.({ teams: data || S.teamDashboard || null });
    return data || S.teamDashboard || null;
  };
  if(!qc) return loader();
  return qc.loadQuery("teams", loader, { force, ttlMs: _domainTtl("teams") });
}

async function loadIncomeHistoryDomain(force=false){
  const qc = _queryClient();
  if(!qc) return loadIncomeHistory();
  return qc.loadQuery("income", () => loadIncomeHistory(), { force, ttlMs: _domainTtl("income") });
}

async function loadNotificationsDomain(force=false){
  const qc = _queryClient();
  const loader = async () => {
    if(S.isAdmin) await loadAdminNotifications();
    else await loadOperatorNotifications();
    return {
      admin: S.adminPaymentApprovals || [],
      operator: S.operatorNotifications || [],
    };
  };
  if(!qc) return loader();
  return qc.loadQuery("notifications", loader, { force, ttlMs: _domainTtl("notifications") });
}

async function loadShiftsDomain(force=false){
  const qc = _queryClient();
  const loader = async () => {
    await loadShifts();
    if(!S.isAdmin) await loadShiftSession();
    return {
      submissions: SHIFT_SUBMISSIONS || [],
      shiftStart: S.shiftStart || null,
    };
  };
  if(!qc) return loader();
  return qc.loadQuery("shifts", loader, { force, ttlMs: _domainTtl("shifts") });
}

async function loadGoalsDomain(force=false){
  const qc = _queryClient();
  const needsTeamProgress = !(Number(TEAM_TOTAL) || Number(TEAM_DAILY));
  const effectiveForce = !!force || needsTeamProgress;
  const loader = async () => {
    await Promise.all([
      Promise.resolve(loadAgencyGoal()).catch(()=>null),
      Promise.resolve(loadTeamGoal()).catch(()=>null),
      Promise.resolve(loadTeamGoalProgress()).catch(()=>null),
    ]);
    return {
      agency: AGENCY_GOAL || null,
      teamGoal: TEAM_GOAL || 0,
    };
  };
  if(!qc) return loader();
  return qc.loadQuery("goals", loader, { force: effectiveForce, ttlMs: _domainTtl("goals") });
}

async function loadCriticalBootstrap(){
  if(S.__criticalBootstrapPromise) return S.__criticalBootstrapPromise;
  S.__criticalBootstrapPromise = (async ()=>{
  if(window.MiniAppPerf) MiniAppPerf.mark("bootstrap:request:start");
  if(typeof BootstrapApi !== "undefined"){
    try{
      const data = await BootstrapApi.load();
      if(applyBootstrapPayload(data)){
        if(window.MiniAppPerf) MiniAppPerf.measure("bootstrap:request", "bootstrap:request:start");
        return;
      }
    }catch(e){
      console.warn("bootstrap endpoint failed, fallback to legacy loaders", e);
    }
  }
  await loadPeopleDomain(true);
  await Promise.all([
    Promise.resolve(loadTeamsDomain(true)).catch(()=>null),
    Promise.resolve(loadGoalsDomain(true)).catch(()=>null),
  ]);
  recalcTeamStats();
  if(window.MiniAppPerf) MiniAppPerf.measure("bootstrap:request", "bootstrap:request:start");
  })().finally(()=>{
    S.__criticalBootstrapPromise = null;
  });
  return S.__criticalBootstrapPromise;
}

function hydrateNonCriticalDomains(){
  const jobs = [
    Promise.resolve(loadKpiGoals()).catch(()=>null),
    _hydrateIfFreshSkip("requisites", ()=>loadPaymentRequisites(S.isAdmin)),
    _hydrateIfFreshSkip("notifications", ()=>loadNotificationsDomain(false)),
  ];
  if(typeof loadKpiSubtypes === "function"){
    jobs.push(Promise.resolve(loadKpiSubtypes(S.isAdmin)).catch(()=>null));
  }
  if(S.isAdmin) jobs.push(Promise.resolve(loadExpenses()).catch(()=>null));
  if(S.isAdmin) jobs.push(Promise.resolve(loadShiftsDomain(false)).catch(()=>null));
  jobs.push(Promise.resolve(prefetchScreenRoutes()).catch(()=>null));
  S.__initialSecondaryLoads = Promise.all(jobs).then(()=>{
    if(window.MiniAppPerf){
      MiniAppPerf.mark("hydrate:done");
      MiniAppPerf.measure("secondary hydration", "hydrate:start");
    }
    if(__BOOTSTRAP_DONE && typeof buildNav === "function") buildNav();
    if(S.page && window.MiniAppPageController && window.MiniAppPageController.isCurrent(S.page, window.MiniAppPageController.version())){
      if(window.MiniAppPageController.hasRouteData(S.page)){
        window.MiniAppPageController.renderCached(S.page);
      }
    }
  }).catch(()=>null);
  return S.__initialSecondaryLoads;
}

async function loadStateFromBackend(){
  await loadCriticalBootstrap();
  hydrateNonCriticalDomains();
}

function toIncomeTypeLabel(t, subtype){
  if(t==="split") return "Разделение";
  // Spec item 2: a platform entry is labelled by its platform (entry_subtype; empty = OnlyFans).
  if(t==="standard" && String(subtype || "").trim()) return String(subtype).trim();
  if(typeof incomeEntryTypeLabel === "function" && ["standard","alt","kpi"].includes(String(t||""))) return incomeEntryTypeLabel(t);
  if(t==="standard") return "OnlyFans";
  if(t==="kpi") return "KPI";
  if(t==="alt") return "Crypto";
  return t || "OnlyFans";
}

// Operators by id, rebuilt only when the OPS list changes (was a linear search for every entry).
let __opsByIdSig = null, __opsById = new Map();
function _opByUuid(id){
  const sig = [OPS, OPS.length, OPS[0], OPS[OPS.length-1]];
  if(!__opsByIdSig || sig.some((x,i)=>x !== __opsByIdSig[i])){
    __opsById = new Map();
    OPS.forEach(o=>{ if(!__opsById.has(String(o._uuid))) __opsById.set(String(o._uuid), o); });
    __opsByIdSig = sig;
  }
  const k = String(id);
  if(__opsById.has(k)) return __opsById.get(k) || undefined;
  __opsById.set(k, null);
  return undefined;
}
let __entryTimeFormatter = null;
function mapIncomeEntryFromApi(e){
  const op = _opByUuid(e.operator_id);
  const created = e.created_at ? new Date(e.created_at) : null;
  if(!__entryTimeFormatter) __entryTimeFormatter = new Intl.DateTimeFormat("ru-RU", {hour:"2-digit", minute:"2-digit"});
  const time = created && !isNaN(created.getTime())
    ? __entryTimeFormatter.format(created)
    : "сейчас";
  const meta = e.meta_json || {};
  const splitMeta = meta.split || null;
  const proof = meta.proof || {};
  const metaLabel = meta.note || (meta.requisite?.title || meta.requisite?.network || "") || (proof.screen_token ? "есть скрин" : "");
  const entryTypeId = splitMeta ? "split" : (e.entry_type || "");
  return {
    _uuid: e.id,
    operatorId: e.operator_id || "",
    modelId: e.model_id || "",
    operatorName: op?.name || e.operator_name || "",
    model: (e.model_name && e.model_name !== "\u2014") ? e.model_name : "-",
    type: toIncomeTypeLabel(entryTypeId, e.entry_subtype || ""),
    platform: platformOfEntry(e.entry_type, e.entry_subtype),
    typeId: entryTypeId,
    rawTypeId: e.entry_type || "",
    splitWithName: splitMeta?.with_operator_name || "",
    splitTotalAmount: splitMeta?.total_amount != null ? Number(splitMeta.total_amount) : null,
    subtype: e.entry_type === "standard" ? "" : (e.entry_subtype || ""),
    subtypeId: e.entry_subtype || "",
    subtypeIcon: "",
    amt: parseFloat(e.amount || 0),
    metaLabel,
    note: meta.note || "",
    meta,
    screenToken: proof.screen_token || "",
    time,
    createdAt: e.created_at || "",
    updatedAt: e.updated_at || "",
    approvedAt: e.approved_at || "",
    occurredAt: e.occurred_at || e.created_at || "",
    dayIndex: created && !isNaN(created.getTime()) ? created.getDate()-1 : (DAY_OF_MONTH-1),
    tg: op?.tg || 0,
    status: e.status || "new",
  };
}

function applyIncomeSummaryPayload(payload, opts={}){
  if(!payload || !payload.ok) return false;
  const entries = Array.isArray(payload.entries) ? payload.entries.map(mapIncomeEntryFromApi) : [];
  const keepExisting = opts.keepExisting && Array.isArray(INCOME_HISTORY) && INCOME_HISTORY.length > entries.length;
  if(!keepExisting){
    INCOME_HISTORY.length = 0;
    entries.forEach(row=>INCOME_HISTORY.push(row));
  }
  if(S.isAdmin) rebuildAdminRealtimeFromIncome();
  if(!opts.skipRecalc){
    recalcAllData();
    recalcTeamStats();
  }
  return true;
}

function applyPayrollSummaryPayload(payload){
  if(!payload || !payload.ok) return false;
  if(Array.isArray(payload.operators)){
    OPERATOR_PAYROLL = payload.operators || [];
    OPERATOR_PAYROLL.forEach(p=>{
      const op=OPS.find(o=>String(o._uuid)===String(p.operator_id));
      if(!op) return;
      const visible = Number(p.base_amount ?? p.total_amount ?? 0);
      op.salary = visible;
      op.bonus = 0;
      op.owed = visible;
      op.payrollRevenue = Number(p.revenue_amount || 0);
      op.payrollGoal = Number(p.goal_amount || 0);
      op.payrollGoalReached = !!p.goal_reached;
      op.payrollPeriodLabel = p.period_label || "";
      op.pendingPayoutsTotal = Number(p.pending_payouts_total || 0);
      op.pendingPayoutsCount = Number(p.pending_payouts_count || 0);
    });
  }
  if(Array.isArray(payload.models)){
    MODEL_PAYROLL = payload.models || [];
  }
  if(payload.payroll){
    MY_PAYROLL = payload.payroll || null;
    MY_PAYOUTS = payload.payouts || [];
    const op=getCurrentOperator();
    if(op && MY_PAYROLL){
      const visible = Number(MY_PAYROLL.operator_visible_amount ?? MY_PAYROLL.display_amount ?? MY_PAYROLL.base_amount ?? MY_PAYROLL.total_amount ?? 0);
      op.salary = visible;
      op.owed = visible;
      op.payrollRevenue = Number(MY_PAYROLL.revenue_amount || 0);
      op.payrollGoal = Number(MY_PAYROLL.goal_amount || 0);
      op.payrollGoalReached = !!MY_PAYROLL.goal_reached;
    }
  }
  return true;
}

// Zone C — admin approve notifications (never use INCOME_HISTORY here).
function applyProfileSummaryPayload(payload){
  if(!payload || !payload.ok) return false;
  if(S.isAdmin && payload.notifications){
    const d = payload.notifications || {};
    const notifRows = d.notifications || [];
    const adminCanApprove = d.can_approve !== false;
    S.adminCanApprove = adminCanApprove;
    S.adminCanDeleteIncome = d.can_delete_income === true;
    S.adminPaymentApprovals = notifRows.map(n=>{
      const row = mapAdminNotificationRow(n);
      row.requireAction = (n.payload_json || {}).require_action !== false && adminCanApprove;
      row.canApprove = adminCanApprove;
      return row;
    });
    if(Array.isArray(payload.realtime)){
      S.adminRealtimeStream = payload.realtime.map(mapIncomeEntryFromApi).map(h=>({
        id: String(h._uuid || ""),
        time: h.approvedAt || h.updatedAt || h.createdAt || h.occurredAt || "",
        operator: h.operatorName || "Оператор",
        subtype: h.subtype || h.type || "Событие",
        amount: Number(h.amt || 0),
        isNegative: false,
        typeId: h.typeId || "",
      }));
    }
  }
  if(!S.isAdmin){
    if(payload.notifications && Array.isArray(payload.notifications.notifications)){
      const seenById = new Map((S.operatorNotifications||[]).map(n=>[String(n._uuid), !!n.seen]));
      S.operatorNotifications = payload.notifications.notifications.map(n=>{
        const p = n.payload_json || {};
        const kind = p.kind || "";
        const isShift = kind.startsWith("shift_") || n.related_entity_type === "shift_submission";
        return {
          _uuid: n.id,
          title: n.title || "Уведомление",
          body: n.body || "",
          status: n.status || "new",
          seen: seenById.get(String(n.id)) || false,
          createdAt: n.created_at || "",
          resolvedAt: n.resolved_at || "",
          kind,
          isShift,
          requireAction: !!p.require_action,
          model: p.model || "",
          amount: parseFloat(p.amount || 0),
          type: toIncomeTypeLabel(p.type || "", p.subtype || ""),
          platform: platformOfEntry(p.type, p.subtype),
          subtype: p.type === "standard" ? "" : (p.subtype || ""),
          comment: p.comment || "",
          note: p.note || "",
          screenToken: p.screen_token || "",
          requestedAt: p.requested_at || "",
          decisionAt: p.decision_at || "",
          operatorTgId: p.operator_tg_id || 0,
          shiftDates: Array.isArray(p.dates) ? p.dates : [],
          shiftPeriodStart: p.period_start || "",
          shiftPeriodEnd: p.period_end || "",
        };
      });
    }
    if(payload.payroll && payload.payroll.ok) applyPayrollSummaryPayload(payload.payroll);
    if(payload.shift){
      applyIncomeShiftSession(payload.shift, { force: false });
    }
    const profileEntries = payload.operator_stats?.entries_recent;
    if(Array.isArray(profileEntries) && profileEntries.length){
      applyIncomeSummaryPayload({ ok: true, entries: profileEntries }, { keepExisting: true, skipRecalc: true });
    }
  }
  buildNav();
  return true;
}
function toIncomeStatusLabel(s){
  if(s==="pending_admin") return "на подтверждении";
  if(s==="approved") return "подтверждено";
  if(s==="rejected") return "отклонено";
  if(s==="cancel_requested") return "запрос на отмену";
  if(s==="cancelled") return "отменено";
  return s || "-";
}

const INCOME_TYPE_META = {
  standard: { label:"OnlyFans", color:"#2563eb", icon:"💵" },
  split:    { label:"Разделение", color:(window.OfUiDesign?OfUiDesign.accent("#38bdf8"):"#38bdf8"), icon:"➗" },
  kpi:      { label:"KPI",      color:"#8b5cf6", icon:"🏆" },
  alt:      { label:"Crypto",   color:(window.OfUiDesign?OfUiDesign.accent("#f59e0b"):"#f59e0b"), icon:"💳" },
};
const MODEL_COLOR_POOL = ["#ec4899","#8b5cf6","#06b6d4","#f59e0b","#10b981","#2563eb","#fb7185","#22c55e","#0ea5e9","#a78bfa"];

function modelColorByName(name){
  const s = String(name || "");
  let h = 0;
  for(let i=0;i<s.length;i++) h = ((h<<5)-h) + s.charCodeAt(i);
  return MODEL_COLOR_POOL[Math.abs(h) % MODEL_COLOR_POOL.length];
}

function _startOfDay(d){
  const x = new Date(d);
  x.setHours(0,0,0,0);
  return x;
}
function _endOfDay(d){
  const x = new Date(d);
  x.setHours(23,59,59,999);
  return x;
}
function _dateFromDM(v){
  const iso = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(iso){
    const y=parseInt(iso[1],10), mon=parseInt(iso[2],10), day=parseInt(iso[3],10);
    return new Date(y, mon - 1, day);
  }
  const m = String(v || "").match(/^(\d{1,2})\.(\d{1,2})$/);
  if(!m) return null;
  const day = parseInt(m[1], 10);
  const mon = parseInt(m[2], 10);
  if(day < 1 || day > 31 || mon < 1 || mon > 12) return null;
  return new Date(NOW.getFullYear(), mon - 1, day);
}
let __businessDayFormatter = null;
function _businessDayFormatter(){
  if(!__businessDayFormatter){
    __businessDayFormatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Kyiv",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  return __businessDayFormatter;
}
// Called for every income entry on every recalculation: the result per timestamp is remembered
// (Intl formatting is slow and with thousands of entries it froze page switches for about a second).
const __businessDateKeyCache = new Map();
function _businessDateKeyFromTimestamp(value){
  const raw = value instanceof Date ? value.toISOString() : String(value || "");
  const hit = __businessDateKeyCache.get(raw);
  if(hit !== undefined) return hit;
  const d = new Date(raw);
  let key = "";
  if(!isNaN(d.getTime())){
    const parts = _businessDayFormatter().formatToParts(d);
    const year = parts.find((p)=>p.type === "year")?.value || "";
    const month = parts.find((p)=>p.type === "month")?.value || "";
    const day = parts.find((p)=>p.type === "day")?.value || "";
    key = year && month && day ? `${year}-${month}-${day}` : "";
  }
  if(__businessDateKeyCache.size > 50000) __businessDateKeyCache.clear();
  __businessDateKeyCache.set(raw, key);
  return key;
}
function getAnalyticsRange(){
  const p = S.analyticsPeriod;
  const now = _entryDate({ occurredAt: new Date().toISOString() }) || new Date();
  const shift = Number(S.analyticsPeriodShift || 0);
  if(p==="alltime") return { from: null, to: _endOfDay(now) };
  if(p==="today"){
    const day = new Date(now);
    day.setDate(day.getDate() + shift);
    return { from: _startOfDay(day), to: _endOfDay(day) };
  }
  if(p==="yesterday"){
    const y = new Date(now);
    y.setDate(y.getDate() - 1 + shift);
    return { from: _startOfDay(y), to: _endOfDay(y) };
  }
  if(p==="week"){
    const from = new Date(now);
    from.setDate(from.getDate() - 6 + shift * 7);
    const to = new Date(now);
    to.setDate(to.getDate() + shift * 7);
    return { from: _startOfDay(from), to: _endOfDay(to) };
  }
  if(p==="month"){
    const month = new Date(now.getFullYear(), now.getMonth() + shift, 1);
    const from = new Date(month.getFullYear(), month.getMonth(), 1);
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    return { from: _startOfDay(from), to: _endOfDay(to) };
  }
  if(p==="prevmonth"){
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: _startOfDay(from), to: _endOfDay(to) };
  }
  if(p==="custom"){
    const a = _dateFromDM(S.analyticsCustomFrom);
    const b = _dateFromDM(S.analyticsCustomTo || S.analyticsCustomFrom);
    if(!a || !b) return { from: null, to: _endOfDay(now) };
    const from = a <= b ? a : b;
    const to = a <= b ? b : a;
    return { from: _startOfDay(from), to: _endOfDay(to) };
  }
  return { from: null, to: _endOfDay(now) };
}
function _entryDate(h){
  const raw = h?.occurredAt || h?.createdAt || "";
  const key = _businessDateKeyFromTimestamp(raw);
  return key ? new Date(`${key}T00:00:00`) : null;
}
function _operatorEntryFilterOpts(op, extra={}){
  return {
    opTg: op?.tg,
    opId: op?._uuid || op?.operator_id || "",
    ...extra,
  };
}

function _filterApprovedEntries(entries, from, to, opts={}){
  const onlyOpTg = opts.opTg != null && opts.opTg !== "" ? String(opts.opTg) : null;
  const onlyOpId = opts.opId != null && opts.opId !== "" ? String(opts.opId) : null;
  const fromKey = from ? dateKey(_startOfDay(from)) : "";
  const toKey = to ? dateKey(_startOfDay(to)) : "";
  return (entries || []).filter(h=>{
    if((h.status || "") !== "approved") return false;
    if(onlyOpTg || onlyOpId){
      const tgMatch = !!(onlyOpTg && String(h.tg || "") === onlyOpTg);
      const idMatch = !!(onlyOpId && String(h.operatorId || "") === onlyOpId);
      if(!tgMatch && !idMatch) return false;
    }
    const key = _businessDateKeyFromTimestamp(h?.occurredAt || h?.createdAt || "");
    if(!key) return false;
    if(fromKey && key < fromKey) return false;
    if(toKey && key > toKey) return false;
    return true;
  });
}

function getApprovedEntries(opts={}){
  const { from, to } = getAnalyticsRange();
  if(!S.isAdmin){
    const vmEntries = getOperatorVmApprovedEntries();
    return _filterApprovedEntries(vmEntries || [], from, to, opts);
  }
  return _filterApprovedEntries(readAdminIncomeLegacy(), from, to, opts);
}

function getApprovedEntriesForMonth(monthDate, opts={}){
  if(!monthDate || isNaN(monthDate.getTime())) return [];
  const y = monthDate.getFullYear();
  const m = monthDate.getMonth();
  const from = _startOfDay(new Date(y, m, 1));
  const to = _endOfDay(new Date(y, m + 1, 0));
  return getApprovedEntriesByExplicitRange(from, to, opts);
}
window.getApprovedEntriesForMonth = getApprovedEntriesForMonth;

function sumEntriesAmount(entries){
  return (entries || []).reduce((s,e)=>s+Math.max(0, Number(e.amt || 0)),0);
}

function dateKey(d){
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

// Days of the period that have already started (today included): the divisor of "average per day".
function elapsedDaysInRange(from, to){
  const now = new Date();
  const last = to < now ? to : now;
  return Math.max(1, Math.round((_startOfDay(last) - _startOfDay(from)) / 86400000) + 1);
}
function buildDailyRowsFromEntries(entries, from=null, to=null){
  const map = new Map();
  (entries || []).forEach(e=>{
    const d = _entryDate(e);
    if(!d) return;
    const k = dateKey(d);
    map.set(k, (map.get(k) || 0) + Math.max(0, Number(e.amt || 0)));
  });
  if(from && to){
    const rows = [];
    const periodEnd = _endOfDay(to);
    for(let d = _startOfDay(from); d <= periodEnd; d.setDate(d.getDate()+1)){
      const k = dateKey(d);
      rows.push({ key:k, date:new Date(d), value:map.get(k) || 0 });
    }
    return rows;
  }
  return Array.from(map.entries())
    .map(([key,value])=>({ key, value, date:new Date(`${key}T00:00:00`) }))
    .sort((a,b)=>a.date-b.date);
}

function getPreviousRange(from, to){
  if(!from || !to) return { from:null, to:null };
  const days = Math.max(1, Math.floor((_endOfDay(to).getTime() - _startOfDay(from).getTime()) / 86400000) + 1);
  const prevTo = new Date(_startOfDay(from));
  prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo);
  prevFrom.setDate(prevFrom.getDate() - days + 1);
  return { from:_startOfDay(prevFrom), to:_endOfDay(prevTo) };
}

// Owner's comparison rule (2026-12-22): the same dates one month earlier. A running range counts up to today:
// on the 7th 1-7 is compared with 1-7, on the 22nd 16-22 with 16-22. A finished half or month is compared
// with the whole half or month (16-31 Dec -> 16-30 Nov).
function samePeriodLastMonth(from, to){
  if(!from || !to) return null;
  const today = _startOfDay(new Date());
  const end = _startOfDay(to) > today ? today : _startOfDay(to);
  const start = _startOfDay(from);
  if(end < start) return null;
  const back = (d, isTo)=>{
    const last = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
    const monthEnd = d.getDate() === new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return new Date(d.getFullYear(), d.getMonth() - 1, isTo && monthEnd ? last : Math.min(d.getDate(), last));
  };
  return { from: _startOfDay(back(start, false)), to: _endOfDay(back(end, true)), curFrom: start, curTo: _endOfDay(end) };
}
function samePeriodLabel(r){
  if(!r) return "";
  const m = (d)=>d.toLocaleString("ru", { month: "short" });
  if(r.from.getMonth() === r.to.getMonth() && r.from.getFullYear() === r.to.getFullYear()){
    return r.from.getDate() === r.to.getDate() ? `${r.from.getDate()} ${m(r.from)}` : `${r.from.getDate()}-${r.to.getDate()} ${m(r.from)}`;
  }
  return `${r.from.getDate()} ${m(r.from)} - ${r.to.getDate()} ${m(r.to)}`;
}
window.samePeriodLastMonth = samePeriodLastMonth;
window.samePeriodLabel = samePeriodLabel;

// The chatter's own entries from the start of the previous month (or earlier for a custom range). The screens
// carry only the current half, so a month or a comparison must not be counted from them.
const _ownEntries = { from: "", at: 0, rows: null, loading: false };
function getOwnApprovedEntries(from, to){
  if(S.isAdmin || !from || !to || typeof IncomeApi === "undefined") return null;
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const need = toIsoDate(_startOfDay(from) < base ? _startOfDay(from) : base);
  const op = getCurrentOperator();
  const owner = String(op?._uuid || S.operatorId || "");
  if(_ownEntries.owner !== owner){ _ownEntries.rows = null; _ownEntries.at = 0; _ownEntries.owner = owner; _ownEntries.from = ""; }
  const covers = !!_ownEntries.rows && _ownEntries.from <= need;
  if((!covers || Date.now() - _ownEntries.at > 45000) && !_ownEntries.loading){
    _ownEntries.loading = true;
    IncomeApi.list({ from: need })
      .then(r=>r.json().then(d=>{
        if(!r.ok || !Array.isArray(d.entries) || _ownEntries.owner !== owner) return;
        _ownEntries.rows = d.entries.map(e=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e);
        _ownEntries.from = need;
      }))
      .catch(()=>null)
      .finally(()=>{
        _ownEntries.loading = false;
        _ownEntries.at = Date.now();
        if(S.page === "stats" && typeof renderStats === "function") renderStats();
        else if(S.page === "profile" && typeof renderProfile === "function") renderProfile();
      });
  }
  return covers ? _filterApprovedEntries(_ownEntries.rows, _startOfDay(from), _endOfDay(to)) : null;
}
window.getOwnApprovedEntries = getOwnApprovedEntries;
// Change of the chatter's income against the same dates of the previous month; null while loading / no data.
function ownChange(from, to){
  const r = samePeriodLastMonth(from, to);
  if(!r) return null;
  const cur = getOwnApprovedEntries(r.curFrom, r.curTo), prev = getOwnApprovedEntries(r.from, r.to);
  if(!cur || !prev) return null;
  return { pct: changePct(sumEntriesAmount(cur), sumEntriesAmount(prev)), label: samePeriodLabel(r) };
}
window.ownChange = ownChange;

function getApprovedEntriesByExplicitRange(from, to, opts={}){
  if(!S.isAdmin){
    const vmEntries = getOperatorVmApprovedEntries();
    return _filterApprovedEntries(vmEntries || [], from, to, opts);
  }
  return _filterApprovedEntries(readAdminIncomeLegacy(), from, to, opts);
}

// Spec items 12, 15, 16, 22: Crypto is shown per requisite kind ("Crypto · USDT TRC 20", "Crypto · TG Wallet").
// The kind is the requisite group saved on the entry (entry_subtype), falling back to the requisite itself.
function incomeCryptoKind(e){
  const req = e?.meta?.requisite || e?.requisite || null;
  const raw = String(e?.subtype || e?.subtypeId || req?.network || req?.title || "").trim();
  return raw;
}
function incomeKindOf(e){
  const base = String(e?.typeId || "").trim() || "standard";
  if(base === "alt"){
    const kind = incomeCryptoKind(e);
    const altLabel = (INCOME_TYPE_META.alt && INCOME_TYPE_META.alt.label) || "Crypto";
    return { key: kind ? `alt:${kind.toLocaleLowerCase("ru")}` : "alt", base, label: kind ? `${altLabel} · ${kind}` : altLabel };
  }
  if(base === "standard"){
    // Spec item 2: each platform is its own kind (OnlyFans keeps key "standard"). The platform is saved on
    // the entry (entry_subtype), so it never changes afterwards.
    const platform = String(e?.platform || e?.subtypeId || "").trim() || "OnlyFans";
    if(platform !== "OnlyFans") return { key: `standard:${platform.toLocaleLowerCase("ru")}`, base, label: platform, platform };
    const meta = INCOME_TYPE_META.standard;
    return { key: base, base, label: meta ? meta.label : "OnlyFans", platform: "OnlyFans" };
  }
  const meta = INCOME_TYPE_META[base];
  return { key: base, base, label: meta ? meta.label : (e?.type || base) };
}
window.incomeKindOf = incomeKindOf;

// "OnlyFans  $1 210 · 34%" rows under a model (spec item 16).
function incomeKindRowsHtml(kinds){
  const rows = (kinds || []).filter(k=>Number(k.amount||0) > 0);
  if(!rows.length) return "";
  return `<div style="margin-top:6px">${rows.map(k=>`<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid var(--wa-40);font-size:11px">
    <span style="color:var(--text);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(k.label)}</span>
    <span style="white-space:nowrap;font-weight:700">${fmtA(Math.round(k.amount))} <span style="color:var(--hint);font-weight:400">· ${k.pct}%</span></span>
  </div>`).join("")}</div>`;
}
window.incomeKindRowsHtml = incomeKindRowsHtml;

function buildTypeBreakdown(entries, totalFallback=0){
  const map = new Map();
  (entries || []).forEach(e=>{
    const kind = incomeKindOf(e);
    const id = kind.base;
    const meta = INCOME_TYPE_META[id] || { label: (e.type || id), color:(window.OfUiDesign?OfUiDesign.accent("#60a5fa"):"#60a5fa"), icon:"•" };
    // Other platforms (Fansly, ...) get their own colour next to OnlyFans.
    const color = (id === "standard" && kind.key !== "standard") ? (window.OfUiDesign?OfUiDesign.accent("#38bdf8"):"#38bdf8") : meta.color;
    const prev = map.get(kind.key) || { id, key: kind.key, name: kind.label, color, icon: meta.icon, amount:0, count:0 };
    prev.amount += Math.max(0, Number(e.amt || 0));
    prev.count += 1;
    map.set(kind.key, prev);
  });
  let out = Array.from(map.values()).sort((a,b)=>b.amount-a.amount);
  const total = out.reduce((s,x)=>s+x.amount,0) || Math.max(0, Number(totalFallback || 0));
  out = out.map(x=>({
    ...x,
    pct: total > 0 ? Math.round((x.amount / total) * 100) : 0,
  }));
  if(!out.length && totalFallback > 0){
    out = [{ id:"standard", key:"standard", name:"OnlyFans", color:"#2563eb", icon:"💵", amount:totalFallback, count:0, pct:100 }];
  }
  return out;
}

function operatorPeriodBreakdown(pay, op){
  const p = pay || {};
  const o = op || {};
  let periodStandard = Number(p.period_standard_earned ?? 0);
  let periodAlt = Number(p.period_alt_earned ?? 0);
  let periodKpi = Number(p.period_kpi_count ?? 0);
  const revenue = Number(p.revenue_amount ?? 0);
  if(revenue > 0 && periodStandard + periodAlt === 0 && periodKpi === 0){
    const fb = payoutPeriodIncomeBreakdown(
      o._uuid || p.operator_id,
      p.period_from,
      p.period_to
    );
    periodStandard = fb.standard;
    periodAlt = fb.alt;
    periodKpi = fb.kpi;
  }
  return { periodStandard, periodAlt, periodKpi };
}

function payrollPeriodBreakdownLabel(pay, op){
  const { periodStandard, periodAlt, periodKpi } = operatorPeriodBreakdown(pay, op);
  return `За период: станд. ${fmtA(periodStandard)} · рекв. ${fmtA(periodAlt)} · KPI ${periodKpi}`;
}

function payrollPeriodBreakdownMetricHtml(pay, op){
  return `<span class="salary-metric-breakdown" title="Внесено за текущий payroll-период по типам">${payrollPeriodBreakdownLabel(pay, op)}</span>`;
}

function syncOperatorAlltimeFromHistory(op){
  if(!op || !Array.isArray(INCOME_HISTORY)) return;
  const uuid = String(op._uuid || "");
  if(!uuid) return;
  let standard = 0, alt = 0, kpi = 0;
  INCOME_HISTORY.forEach(h=>{
    if(String(h.operatorId || "") !== uuid) return;
    if((h.status || "") !== "approved") return;
    const t = (h.typeId || "").trim();
    if(t === "kpi"){ kpi += 1; return; }
    const amt = Math.max(0, Number(h.amt || 0));
    if(t === "alt") alt += amt;
    else standard += amt;
  });
  const fromHistory = standard + alt;
  const apiTotal = Number(op.alltime_earned || 0);
  if(fromHistory > 0){
    op.alltime_earned = Math.max(apiTotal, fromHistory);
    if(standard + alt > 0 || kpi > 0){
      op.standard_earned = standard;
      op.alt_earned = alt;
      op.kpi_count = kpi;
    }
  }
}

function operatorIncomeDetailHtml(op, opts={}){
  const alltime = Number(op.alltime_earned || 0);
  const standard = Number(op.standard_earned || 0);
  const alt = Number(op.alt_earned || 0);
  const kpi = Number(op.kpi_count || 0);
  const compact = !!opts.compact;
  if(compact){
    return `<div style="font-size:10px;color:var(--hint);line-height:1.45;margin-top:4px">
      Всего ${fmtA(alltime)} · станд. ${fmtA(standard)} · рекв. ${fmtA(alt)} · KPI ${kpi}
    </div>`;
  }
  return `<div style="margin-top:4px">
    <div style="font-size:22px;font-weight:800;color:var(--green);margin-bottom:8px">${fmtA(alltime)}</div>
    <div style="background:var(--wa-40);border-radius:10px;padding:10px;font-size:11px;line-height:1.5">
      <div>OnlyFans: <b style="color:var(--text)">${fmtA(standard)}</b></div>
      <div>Crypto: <b style="color:var(--text)">${fmtA(alt)}</b></div>
      <div>KPI: <b style="color:var(--text)">${kpi}</b></div>
    </div>
  </div>`;
}

function modelIncomeDetailHtml(m){
  return `<div style="margin-top:8px;background:var(--wa-40);border-radius:10px;padding:10px;font-size:11px;line-height:1.5">
    <div>Всего: <b style="color:var(--green)">${fmtA(m.alltime_earned||0)}</b></div>
    <div>OnlyFans: <b>${fmtA(m.standard_earned||0)}</b> · Crypto: <b>${fmtA(m.alt_earned||0)}</b> · KPI: <b>${m.kpi_count||0}</b></div>
  </div>`;
}

function payoutPeriodIncomeBreakdown(operatorUuid, periodFrom, periodTo){
  const from = periodFrom ? new Date(periodFrom) : null;
  const to = periodTo ? new Date(periodTo) : null;
  let standard = 0, alt = 0, kpi = 0;
  (INCOME_HISTORY||[]).forEach(h=>{
    if(String(h.operatorId||"")!==String(operatorUuid||"")) return;
    if((h.status||"")!=="approved") return;
    const d = _entryDate(h);
    if(from && d && d < from) return;
    if(to && d && d > to) return;
    const t = (h.typeId||"").trim();
    if(t==="kpi"){ kpi += 1; return; }
    const amt = Math.max(0, Number(h.amt||0));
    if(t==="alt") alt += amt; else standard += amt;
  });
  return { standard, alt, kpi };
}

function buildModelBreakdown(entries, totalFallback=0){
  const map = new Map();
  (entries || []).forEach(e=>{
    const name = (e.model || "-").trim() || "-";
    const modelId = String(e.modelId || e.model_id || "").trim();
    const deletedModel = (typeof DELETED_MODELS !== "undefined" ? DELETED_MODELS : [])
      .some(m => (modelId && String(m.id || m._uuid) === modelId) || (!modelId && String(m.name || "").trim() === name));
    const prev = map.get(name) || {
      name,
      modelId,
      deleted: false,
      color:modelColorByName(name),
      amount:0,
      standardAmount:0,
      altAmount:0,
      count:0,
      byType:new Map(),
      byKind:new Map()
    };
    prev.modelId = prev.modelId || modelId;
    prev.deleted = prev.deleted || deletedModel;
    const amt = Math.max(0, Number(e.amt || 0));
    const incomeType = (e.rawTypeId || e.typeId || "").trim();
    prev.amount += amt;
    if(incomeType === "alt") prev.altAmount += amt;
    else if(incomeType !== "kpi") prev.standardAmount += amt;
    prev.count += 1;
    const typeLabel = (e.subtype ? `${e.type} · ${e.subtype}` : (e.type || "-"));
    prev.byType.set(typeLabel, (prev.byType.get(typeLabel) || 0) + amt);
    const kind = incomeKindOf(e);
    if(kind.base !== "kpi"){
      const k = prev.byKind.get(kind.key) || { key: kind.key, base: kind.base, label: kind.label, amount: 0, count: 0 };
      k.amount += amt;
      k.count += 1;
      prev.byKind.set(kind.key, k);
    }
    map.set(name, prev);
  });
  let out = Array.from(map.values()).sort((a,b)=>b.amount-a.amount);
  const total = out.reduce((s,x)=>s+x.amount,0) || Math.max(0, Number(totalFallback || 0));
  out = out.map(x=>{
    const types = Array.from(x.byType.entries())
      .sort((a,b)=>b[1]-a[1])
      .slice(0,3)
      .map(([label, val])=>[label, total>0?Math.round((val/x.amount)*100):0]);
    return {
      name: x.name,
      modelId: x.modelId,
      deleted: !!x.deleted,
      color: x.color,
      amount: x.amount,
      count: x.count,
      pct: total > 0 ? x.amount / total : 0,
      types,
      // Full list for display "OnlyFans · $635 · 26%": amount and share of this model, KPI (no money) left out.
      kinds: Array.from(x.byKind.values())
        .filter(k=>k.amount > 0)
        .sort((a,b)=>b.amount-a.amount)
        .map(k=>({ ...k, pct: x.amount > 0 ? Math.round((k.amount / x.amount) * 100) : 0 })),
    };
  });
  return out;
}

function rebuildAdminRealtimeFromIncome(){
  if(!S.isAdmin) return;
  const liveTs = (h)=>{
    const dt = new Date(h.approvedAt || h.updatedAt || h.createdAt || h.occurredAt || "");
    const ts = dt.getTime();
    return Number.isFinite(ts) ? ts : 0;
  };
  const stream = (INCOME_HISTORY || [])
    .filter(h=>{
      const t = (h.typeId || "").trim();
      const st = (h.status || "").trim();
      if(st !== "approved") return false;
      if(t === "standard" || t === "alt" || t === "split") return true;
      return false;
    })
    .slice()
    .sort((a,b)=>{
      return liveTs(b) - liveTs(a);
    })
    .slice(0,10)
    .map(h=>({
      id: String(h._uuid || ""),
      time: h.approvedAt || h.updatedAt || h.createdAt || h.occurredAt || "",
      operator: h.operatorName || "Оператор",
      subtype: h.subtype || h.type || "Событие",
      amount: Number(h.amt || 0),
      isNegative: false,
      typeId: h.typeId || "",
    }));
  S.adminRealtimeStream = stream;
}

async function loadIncomeHistory(){
  try{
    const beforeSig = JSON.stringify((INCOME_HISTORY||[]).map(h=>[
      h._uuid || "",
      h.status || "",
      Number(h.amt || 0),
      h.createdAt || "",
      h.updatedAt || "",
      h.approvedAt || "",
      h.operatorId || "",
    ]));
    const ts = Date.now();
    let r = await IncomeApi.list(ts);
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await IncomeApi.list();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    INCOME_HISTORY.length = 0;
    (d.entries || []).forEach(e=>{
      INCOME_HISTORY.push(mapIncomeEntryFromApi(e));
    });
    if(S.isAdmin){
      rebuildAdminRealtimeFromIncome();
    }
    recalcAllData();
    recalcTeamStats();
    const afterSig = JSON.stringify((INCOME_HISTORY||[]).map(h=>[
      h._uuid || "",
      h.status || "",
      Number(h.amt || 0),
      h.createdAt || "",
      h.updatedAt || "",
      h.approvedAt || "",
      h.operatorId || "",
    ]));
    return beforeSig !== afterSig;
  }catch(e){
    console.warn("loadIncomeHistory failed", e);
  }
  return false;
}

async function loadTeamGoal(){
  try{
    let r = await GoalApi.getTeamGoal();
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await GoalApi.getTeamGoal();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok || !d.team_goal) return;
    const g = d.team_goal;
    const from = parseIsoDate(String(g.date_from || ""));
    const to = parseIsoDate(String(g.date_to || ""));
    const amt = parseFloat(g.goal_amount || 0);
    if(from) TEAM_GOAL_FROM = from;
    if(to) TEAM_GOAL_TO = to;
    // not_set означает что цель сброшена/не задана: показываем нули.
    if(g.not_set){
      TEAM_GOAL = 0;
    } else if(amt > 0){
      TEAM_GOAL = amt;
    }
    syncTeamOperatorTargets(d.operator_targets || []);
  }catch(e){
    console.warn("loadTeamGoal failed", e);
  }
}

async function loadAgencyGoal(period){
  try{
    const requestedPeriod = period || S.agencyGoalSelectedPeriod || "";
    let r = await GoalApi.getAgencyGoal(requestedPeriod);
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await GoalApi.getAgencyGoal(requestedPeriod);
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    applyAgencyGoalPayload(d.agency_goal || null, d.can_edit === true);
    return d.agency_goal || null;
  }catch(e){
    console.warn("loadAgencyGoal failed", e);
  }
}

async function loadTeamGoalProgress(){
  try{
    let r = await GoalApi.getTeamProgress();
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await GoalApi.getTeamProgress();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok || !d.progress) return;
    const p = d.progress || {};
    TEAM_TOTAL = Number(p.team_total || 0);
    // Если backend вернул team_goal=0 — это явный пустой state (цель не задана / зафиксирована).
    // Иначе используем backend-значение, fallback на ранее загруженный TEAM_GOAL.
    if(d.team_goal === null || Number(p.team_goal) === 0){
      TEAM_GOAL = Number(p.team_goal || 0);
    } else {
      TEAM_GOAL = Number(p.team_goal || TEAM_GOAL || 0);
    }
    TEAM_PCT = Number(p.team_pct || 0);
    EXPECTED_BY_NOW = Number(p.expected_by_now || 0);
    TEMPO_PCT = Number(p.tempo_pct || 0);
    TEAM_DAILY = Array.isArray(p.daily) ? p.daily : [];
    TEAM_BEST_DAY = p.best_day || null;
    TEAM_WORST_DAY = p.worst_day || null;
    TEAM_OPERATOR_PERIOD_TOTALS = Array.isArray(p.operators) ? p.operators : [];
    syncTeamOperatorTargets(TEAM_OPERATOR_PERIOD_TOTALS);
    if(d.team_goal){
      const tg = d.team_goal;
      const from = parseIsoDate(String(tg.date_from || ""));
      const to = parseIsoDate(String(tg.date_to || ""));
      if(from) TEAM_GOAL_FROM = from;
      if(to) TEAM_GOAL_TO = to;
    }
  }catch(e){
    console.warn("loadTeamGoalProgress failed", e);
  }
}

async function loadKpiGoals(){
  try{
    let r = await GoalApi.getKpiGoals();
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await GoalApi.getKpiGoals();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    KPI_GOALS = {};
    KPI_PROGRESS = {};
    (d.goals || []).forEach(g=>{
      const opId = String(g.operator_id || "");
      const subtype = String(g.subtype || "").trim();
      if(!opId || !subtype) return;
      if(!KPI_GOALS[opId]) KPI_GOALS[opId] = {};
      if(!KPI_PROGRESS[opId]) KPI_PROGRESS[opId] = {};
      KPI_GOALS[opId][subtype] = parseInt(g.target_count || 0, 10) || 0;
      KPI_PROGRESS[opId][subtype] = parseInt(g.done_count || 0, 10) || 0;
    });
  }catch(e){
    console.warn("loadKpiGoals failed", e);
  }
}

async function saveOperatorKpiGoals(operatorId, goals){
  const r = await GoalApi.saveKpiGoals({ operator_id: operatorId, goals });
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) throw new Error(d.error || "kpi_goal_save_failed");
  await loadKpiGoals();
  return d;
}

function getOperatorVmApprovedEntries(){
  if(S.isAdmin) return null;
  const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
  const profileVm = window.MiniAppStore?.getScreenVm?.("profile");
  const incomeVm = typeof getIncomeScreenVmFull === "function" ? getIncomeScreenVmFull() : null;
  const raw = statsVm?.income_analytics?.entries_recent
    || profileVm?.operator_stats?.entries_recent
    || incomeVm?.entries_recent
    || [];
  if(!Array.isArray(raw) || !raw.length) return null;
  return raw.map(e => typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e)
    .filter(e => (e.status || "") === "approved");
}
window.getOperatorVmApprovedEntries = getOperatorVmApprovedEntries;

function applyShiftsPayload(d){
  if(!d) return false;
  const hasShiftData = !!(d.submissions || d.assignments || d.active_sessions || d.worked_dates || d.session);
  if(!d.ok && !hasShiftData) return false;
  SHIFT_SUBMISSIONS = d.submissions || [];
  SHIFT_ASSIGNMENTS = d.assignments || [];
  SHIFT_ACTIVE_SESSIONS = d.active_sessions || [];
  SHIFT_WORKED_DATES = d.worked_dates || [];
  rebuildShiftIndex();
  const activeTgs = new Set((SHIFT_ACTIVE_SESSIONS||[]).map(x=>parseInt(x.telegram_id||0)).filter(Boolean));
  OPS.forEach(o=>{ o.online = activeTgs.has(o.tg); });
  const meSession = SHIFT_ACTIVE_SESSIONS.find(x=>String(x.operator_id||"")===String(S.operatorId||""));
  const localShiftStart = normalizeShiftStartMs(S.shiftSession?.started_at) ?? normalizeShiftStartMs(S.shiftStart);
  if(meSession?.started_at) S.shiftStart = new Date(meSession.started_at).getTime();
  else if(d.session?.started_at) S.shiftStart = new Date(d.session.started_at).getTime();
  else if(!S.isAdmin && !d.session && !meSession?.started_at && localShiftStart == null) S.shiftStart = null;
  if(!S.isAdmin && S.operatorId){
    const mine = (SHIFT_SUBMISSIONS||[]).filter(s=>String(s.operator_id||"")===String(S.operatorId||""));
    const last = mine[0];
    const lastStatus = last?.status || "";
    const lastDates = Array.isArray(last?.payload_json?.dates) ? last.payload_json.dates : [];
    const lastId = String(last?.id || "");
    S.shiftsSubmitted = lastStatus === "submitted";
    S.shiftsEditing = false;
    if(lastStatus === "submitted"){
      const sourceChanged = lastId && lastId !== S.shiftDraftSourceId;
      if(sourceChanged || !S.myShifts) S.myShifts = new Set(lastDates);
      S.shiftDraftSourceId = lastId;
    }
  }
  return true;
}

async function loadShifts(){
  try{
    const range = getShiftRange();
    let r = await ShiftApi.list(range);
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await ShiftApi.list(range);
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    applyShiftsPayload(d);
    const meSession = SHIFT_ACTIVE_SESSIONS.find(x=>String(x.operator_id||"")===String(S.operatorId||""));
    if(!S.isAdmin && S.operatorId){
      const mine = (SHIFT_SUBMISSIONS||[]).filter(s=>String(s.operator_id||"")===String(S.operatorId||""));
      const last = mine[0];
      const lastStatus = last?.status || "";
      const lastDates = Array.isArray(last?.payload_json?.dates) ? last.payload_json.dates : [];
      const wasSubmitted = !!S.shiftsSubmitted;
      const lastId = String(last?.id || "");
      S.shiftsSubmitted = lastStatus === "submitted";
      S.shiftsEditing = false;
      if(lastStatus === "submitted"){
        const sourceChanged = lastId && lastId !== S.shiftDraftSourceId;
        if(sourceChanged || !S.shiftDraftDirty || !S.myShifts){
          S.myShifts = new Set(lastDates);
          S.shiftDraftDirty = false;
          S.shiftDraftSourceId = lastId;
          S.shiftPickerOpen = true;
          S.shiftEditApproved = false;
          if(lastDates.length){
            const minOffset = Math.min(...lastDates.map(getShiftWeekOffsetFromKey));
            S.shiftCalDraftOffset = Number.isFinite(minOffset) ? minOffset : (S.shiftCalDraftOffset || 0);
          }
        }
      }else if(lastStatus === "rework"){
        S.shiftsSubmitted = false;
        S.shiftsEditing = false;
        S.shiftPickerOpen = false;
        S.shiftEditApproved = false;
        S.myShifts = new Set();
        S.shiftDraftDirty = false;
        S.shiftDraftSourceId = lastId;
      }else if(lastStatus === "approved" && wasSubmitted){
        S.myShifts = new Set();
        S.shiftDraftDirty = false;
        S.shiftDraftSourceId = lastId;
        S.shiftPickerOpen = false;
        S.shiftEditApproved = false;
      }else if(lastStatus === "approved" && !S.shiftDraftDirty){
        S.shiftPickerOpen = false;
        S.shiftEditApproved = false;
      }
    }
  }catch(e){
    console.warn("loadShifts failed", e);
  }
}

async function loadShiftSession(){
  if(S.isAdmin) return loadShifts();
  try{
    let r = await ShiftApi.getSession();
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await ShiftApi.getSession();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    if(typeof patchIncomeScreenShift === "function"){
      patchIncomeScreenShift(d.session || null, d.pending_close || null, { force: true, allowClear: true });
    }else{
      applyIncomeShiftSession({
        session: d.session || null,
        pending_close: d.pending_close || null,
      }, { force: true, allowClear: true });
    }
  }catch(e){
    console.warn("loadShiftSession failed", e);
  }
}

function _mapApiExpense(e){
  const dt = e.occurred_at ? new Date(e.occurred_at) : null;
  const date = dt && !isNaN(dt.getTime())
    ? dt.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric"})
    : "-";
  return {
    id: e.id,
    amount: parseFloat(e.amount || 0) || 0,
    type: e.expense_type || "Прочее",
    social: e.social_source || "",
    model: e.model_name || "",
    modelGroupId: e.model_group_id || "",
    modelGroupName: e.model_group_name || "",
    comment: e.comment || "",
    date,
    occurredAt: e.occurred_at || "",
    createdAt: e.created_at || "",
  };
}

async function fetchExpenses(monthKey=""){
  if(!S.isAdmin) return;
  try{
    const q = monthKey ? `?month=${encodeURIComponent(monthKey)}&_ts=${Date.now()}` : `?_ts=${Date.now()}`;
    let r = await ExpenseApi.list(monthKey);
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await ExpenseApi.list(monthKey);
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    return (d.expenses || []).map(_mapApiExpense);
  }catch(e){
    console.warn("fetchExpenses failed", e);
  }
  return [];
}

async function loadExpenses(){
  EXPENSES = await fetchExpenses("");
}

function journalModelFilterKey(row){
  const id = String(row?.modelId || "").trim();
  if(id) return id;
  return String(row?.model || "").trim();
}

function buildJournalModelOptions(rows){
  const map = new Map();
  (rows || []).forEach(row=>{
    const id = String(row.modelId || "").trim();
    const name = String(row.model || "-").trim() || "-";
    if(id){
      map.set(id, name);
      return;
    }
    if(name && name !== "-" && name !== "\u2014") map.set(name, name);
  });
  return [...map.entries()]
    .map(([id, name])=>({ id, name }))
    .sort((a,b)=>a.name.localeCompare(b.name, "ru"));
}

function mapAdminNotificationRow(n){
  const p = n.payload_json || {};
  const isShift = p.kind === "shift_request" || n.related_entity_type === "shift_submission";
  const isKpiInfo = p.kind === "kpi_info" || (p.type === "kpi" && p.require_action === false);
  const isLateIncome = !!p.late_income || p.kind === "late_income_info";
  let kind;
  if(isShift) kind = "shift";
  else if(isKpiInfo) kind = "kpi_info";
  else if(p.cancel || p.kind === "cancel_history") kind = "cancel";
  else if(p.kind === "split_income_review" || p.kind === "split_income_record" || p.kind === "split_history") kind = "split";
  else if(isLateIncome) kind = "late_income";
  else kind = "payment";
  const splitAmt = kind === "split"
    ? parseFloat(p.half_amount || p.halfAmount || p.amount || 0)
    : parseFloat(p.amount || 0);
  return {
    _uuid: n.id,
    kind,
    operator: p.operator_display_name || n.operator_name || n.title || "Оператор",
    color: "#2563eb",
    model: (p.model && p.model !== "\u2014") ? p.model : "-",
    modelId: p.model_id || "",
    type: toIncomeTypeLabel(p.type || "standard", p.subtype || ""),
    platform: platformOfEntry(p.type || "standard", p.subtype),
    typeId: p.type || "",
    subtype: (p.type || "standard") === "standard" ? "" : (p.subtype || ""),
    amt: splitAmt,
    halfAmount: parseFloat(p.half_amount || p.halfAmount || 0) || null,
    hasScreen: !!p.screen_token,
    screenToken: p.screen_token || "",
    operatorTgId: p.operator_tg_id || 0,
    operatorId: n.operator_id || p.operator_id || "",
    tg: p.operator_tg_id || 0,
    operatorUsername: p.operator_username || "",
    createdAt: n.created_at || "",
    resolvedAt: n.resolved_at || "",
    resolvedByName: p.resolved_by_name || "",
    resolvedByUserId: p.resolved_by_user_id || "",
    comment: p.comment || "",
    rejectReason: (p.reject_reason && p.reject_reason.text) || "",
    note: p.note || "",
    requisite: p.requisite || null,
    isLateIncome,
    lateIncomeOccurredAt: p.late_income_occurred_at || "",
    occurredAt: n.entry_occurred_at || n.occurred_at || p.late_income_occurred_at || "",
    status: n.status || "new",
    entryStatus: n.entry_status || "",
    target: p.target || "admin",
    shiftDates: Array.isArray(p.dates) ? p.dates : [],
    shiftPeriodStart: p.period_start || "",
    shiftPeriodEnd: p.period_end || "",
    shiftSubmissionId: p.submission_id || n.related_entity_id || "",
    shiftSessionId: p.session_id || n.related_entity_id || "",
    reviewMatched: !!p.matched,
    reviewOcrOk: !!p.ocr_ok,
    reviewOcrError: p.ocr_error || "",
    reviewEnteredAmounts: Array.isArray(p.entered_amounts) ? p.entered_amounts : [],
    reviewDetectedAmounts: Array.isArray(p.detected_amounts) ? p.detected_amounts : [],
    reviewMissingAmounts: Array.isArray(p.missing_amounts) ? p.missing_amounts : [],
    reviewExtraAmounts: Array.isArray(p.extra_amounts) ? p.extra_amounts : [],
    reviewRows: Array.isArray(p.comparison_rows) ? p.comparison_rows : [],
    standardOcrReview: p.ocr_review || null,
    body: n.body || "",
    title: n.title || "",
    isShift,
    entryId: p.entry_id || (n.related_entity_type === "income_entry" ? n.related_entity_id : "") || "",
    kindRaw: p.kind || "",
    splitWithName: p.split_with_name || "",
  };
}

async function loadAdminNotifications(){
  try{
    let r = await NotificationApi.adminNew();
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await NotificationApi.adminNew();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    const notifRows = (d.notifications || []);
    const adminCanApprove = d.can_approve !== false;
    S.adminCanApprove = adminCanApprove;
    S.adminCanDeleteIncome = d.can_delete_income === true;
    S.adminPaymentApprovals = notifRows.map(n=>{
      const row = mapAdminNotificationRow(n);
      row.requireAction = (n.payload_json || {}).require_action !== false && adminCanApprove;
      row.canApprove = adminCanApprove;
      return row;
    });
  }catch(e){
    console.warn("loadAdminNotifications failed", e);
  }
}

async function loadOperatorNotifications(){
  try{
    const seenById = new Map((S.operatorNotifications||[]).map(n=>[String(n._uuid), !!n.seen]));
    let r = await NotificationApi.operatorAll();
    if(r.status===401){
      const ok = await initAuth();
      if(!ok) return;
      r = await NotificationApi.operatorAll();
    }
    if(!r.ok) return;
    const d = await r.json();
    if(!d.ok) return;
    S.operatorNotifications = (d.notifications || []).map(n=>{
      const p = n.payload_json || {};
      const kind = p.kind || "";
      const isShift = kind.startsWith("shift_") || n.related_entity_type === "shift_submission";
      return {
        _uuid: n.id,
        title: n.title || "Уведомление",
        body: n.body || "",
        status: n.status || "new",
        seen: seenById.get(String(n.id)) || false,
        createdAt: n.created_at || "",
        resolvedAt: n.resolved_at || "",
        kind,
        isShift,
        requireAction: !!p.require_action,
        model: p.model || "",
        amount: parseFloat(p.amount || 0),
        type: toIncomeTypeLabel(p.type || "", p.subtype || ""),
        platform: platformOfEntry(p.type, p.subtype),
        subtype: p.type === "standard" ? "" : (p.subtype || ""),
        comment: p.comment || "",
        note: p.note || "",
        screenToken: p.screen_token || "",
        requestedAt: p.requested_at || "",
        decisionAt: p.decision_at || "",
        operatorTgId: p.operator_tg_id || 0,
        shiftDates: Array.isArray(p.dates) ? p.dates : [],
        shiftPeriodStart: p.period_start || "",
        shiftPeriodEnd: p.period_end || "",
      };
    });
  }catch(e){
    console.warn("loadOperatorNotifications failed", e);
  }
}

function markOperatorNotificationsSeenOnOpen(){
  S.operatorNotifications = (S.operatorNotifications||[]).map(n=>{
    if(n.status==="new") return {...n, seen:true};
    return n;
  });
}

async function persistStateNow(){
  return;
}

function schedulePersist(delay=250){
  if(!__BOOTSTRAP_DONE) return;
  clearTimeout(__persistTimer);
  __persistTimer=setTimeout(()=>{ persistStateNow(); }, delay);
}
