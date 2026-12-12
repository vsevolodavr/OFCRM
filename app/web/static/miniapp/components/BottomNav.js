// ═══════════════════════════════════════════════════════════════
// NAV
// ═══════════════════════════════════════════════════════════════
const NAV=[
  {id:"dashboard", adminOnly:true, icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>', label:"Дашборд"},
  {id:"stats",     icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>', label:"Агентство", opLabel:"Цели", opIcon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>'},
  {id:"income",    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>', label:"Доход", opOnly:true},
  {id:"salary",    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"/><path d="M2 10h20"/></svg>', label:"Финансы", adminOnly:true},
  {id:"analytics", icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>', label:"Аналитика", adminOnly:true},
  {id:"project",   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>', label:"Управление", adminOnly:true},
  {id:"op_income", leadOpOnly:true, icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>', label:"Доход"},
  {id:"op_profile", leadOpOnly:true, icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>', label:"Профиль"},
  {id:"lead",      opModeOnly:true, icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>', label:"Тимлид"},
  {id:"profile",   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>', label:"Профиль"},
];
// Item 27: a teamlead who is also an operator gets ONE menu in both modes: his teamlead pages + "Доход" and
// "Профиль". A tap on a page of the other mode switches the mode; the menu itself never changes.
const LEAD_OP_NAV_KEY="ofbot.leadNavIds";
function leadOperatorNav(){
  const byId=Object.fromEntries(NAV.map(n=>[n.id,n]));
  let leadIds=[];
  if(S.isAdmin){
    leadIds=NAV.filter(n=>{
      if(!n.adminOnly && n.id!=="stats") return false;
      if(n.id==="dashboard" && !canAccessDashboard()) return false;
      if(n.id==="salary" && !canManagePayroll()) return false;
      if(n.id==="analytics" && !canViewAnalytics()) return false;
      return true;
    }).map(n=>n.id);
    try{ localStorage.setItem(LEAD_OP_NAV_KEY, JSON.stringify(leadIds)); }catch(_e){}
  }else{
    try{ leadIds=JSON.parse(localStorage.getItem(LEAD_OP_NAV_KEY)||"[]"); }catch(_e){ leadIds=[]; }
    if(!Array.isArray(leadIds) || !leadIds.length) leadIds=["stats","project"];
  }
  // Every button names its role ("lead:" / "op:"): the tap itself switches the role when needed, so a menu
  // built a moment before a role change can never send a teamlead page with the operator role.
  const opNow=!!S.__opCtx;
  const items=leadIds.filter(id=>byId[id]).map(id=>({...byId[id], leadItem:true,
    go: "lead:"+id, active: !opNow && S.page===id}));
  items.push({...byId.income, leadItem:true, label:"Доход", go: "op:income", active: opNow && S.page==="income"});
  items.push({...byId.profile, leadItem:true, label:"Профиль", go: "op:profile", active: opNow && S.page==="profile"});
  return items;
}
function buildNav(){
  const visible=S.canOperatorMode ? leadOperatorNav() : NAV.filter(n=>{
    if(n.opModeOnly || n.leadOpOnly) return false;
    if(n.id==="profile" && S.isAdmin) return false;
    if(n.adminOnly && !S.isAdmin) return false;
    if(n.opOnly && S.isAdmin) return false;
    if(n.id==="salary" && !canManagePayroll()) return false;
    if(n.id==="analytics" && !canViewAnalytics()) return false;
    return true;
  });
  const bootstrapNotifCount = Number(S.__bootstrapNotificationCounters?.require_action || S.__bootstrapNotificationCounters?.pending || 0);
  const adminProfileNotifCount=S.isAdmin
    ? (S.adminPaymentApprovals?.length
        ? getAdminProfileNotifications().filter(x=>x.a.requireAction && (x.a.status||"new")==="new").length
        : bootstrapNotifCount)
    : 0;
  const adminShiftNotifCount=S.isAdmin ? getAdminShiftNotifications().filter(x=>x.a.requireAction).length : 0;
  const opNotifCount=S.isAdmin ? 0 : ((S.operatorNotifications||[]).length
    ? (S.operatorNotifications||[]).filter(n=>n.status==="new" && !n.seen && n.requireAction).length
    : bootstrapNotifCount);
  document.getElementById("bnav").innerHTML=visible.map(n=>{
    const label=(!S.isAdmin && n.opLabel && !n.leadItem) ? n.opLabel : n.label;
    const icon=(!S.isAdmin && n.opIcon && !n.leadItem) ? n.opIcon : n.icon;
    const leadOpAdmin = S.isAdmin && S.canOperatorMode;  // admin notifications live in "Управление"
    const notifCount = S.isAdmin
      ? (n.id==="profile" ? (leadOpAdmin ? 0 : adminProfileNotifCount)
        : (n.id==="project" ? adminShiftNotifCount + (leadOpAdmin ? adminProfileNotifCount : 0) : 0))
      : (n.id==="profile" ? opNotifCount : 0);
    const iconWrap=notifCount>0
      ?`<span class="ni-icon-wrap">
          ${icon}
          <span class="ni-badge">${notifCount>9?"9+":notifCount}</span>
        </span>`
      :icon;
    const isActive=n.active!==undefined ? n.active : S.page===n.id;
    return `<button class="ni${isActive?" active":""}" id="ni-${n.id}" onclick="goPage('${n.go||n.id}')">${iconWrap}<span>${label}</span></button>`;
  }).join("");
}
async function goPage(p){
  if(p==="lead"){ return setLeadOpContext(false, "stats"); }
  if(String(p).startsWith("lead:")){ return setLeadOpContext(false, String(p).slice(5)); }
  if(String(p).startsWith("op:")){ return setLeadOpContext(true, String(p).slice(3)); }
  if(p==="op_income"){ return setLeadOpContext(true, "income"); }
  if(p==="op_profile"){ return setLeadOpContext(true, "profile"); }
  if(p==="salary"){
    // A link may ask for a tab (e.g. Управление → Модели → "Зарплата" opens the models tab).
    S.salaryTab=S.salaryTabRequested||"ops";
    S.salaryTabRequested="";
  }
  if(p==="profile" && S.isAdmin){
    S.managementTab="journal";
    S.managementSubtab="";
    p="project";
  }
  if(window.MiniAppPageController){
    return window.MiniAppPageController.go(p);
  }
  S.page=p;
  window.MiniAppUiStore?.bind(S);
  document.querySelectorAll(".page").forEach(e=>e.classList.remove("active"));
  document.getElementById("page-"+p)?.classList.add("active");
  if(p==="stats" && typeof renderStats === "function") renderStats();
  if(p==="income" && typeof renderIncome === "function") renderIncome();
  if(p==="profile" && typeof renderProfile === "function") renderProfile();
}

// Item 27: a teamlead who is also an operator. Operator pages ("Доход", "Профиль") run with the operator role
// (every request from them is sent as operator), teamlead pages with the teamlead role. No reload: data of
// both roles is kept, the role of the app is switched with the page.
// The "income" and "profile" screens exist for both roles (the teamlead journal is his "profile" screen):
// each role keeps its own copy, swapped with the role.
function _swapLeadOpScreens(fromOp, toOp){
  const st = window.MiniAppStore;
  if(!st || !st.getScreenData || fromOp === toOp) return;
  S.__ctxScreens = S.__ctxScreens || { lead:{}, op:{} };
  ["profile","income"].forEach(r=>{
    const e = st.getScreenData(r);
    if(!e) return;
    S.__ctxScreens[fromOp ? "op" : "lead"][r] = { vm:e.vm, status:e.status, error:e.error, updatedAt:e.updatedAt };
    const saved = S.__ctxScreens[toOp ? "op" : "lead"][r];
    Object.assign(e, saved || { vm:null, status:"idle", error:null, updatedAt:0 });
  });
}
async function setLeadOpContext(op, page){
  op = !!op;
  if(!S.canOperatorMode) return goPage(page);
  // Same role and the app really runs with it: just open the page.
  if(op === !!S.__opCtx && S.isAdmin === !op){ return goPage(page); }
  const fromOp = !!S.__opCtx;
  if(op && !S.__opAuth){
    S.__opCtx = true;
    try{
      const r = await AuthApi.login(window.MiniAppTelegram ? MiniAppTelegram.initData() : "");
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok || d.operator_mode !== true) throw new Error(d.error || "operator_mode");
      S.__opAuth = d;
    }catch(_e){
      S.__opCtx = false;
      toast("Не удалось открыть страницы оператора");
      return;
    }
  }
  if(fromOp !== op) _swapLeadOpScreens(fromOp, op);
  S.__opCtx = op;
  const auth = op ? S.__opAuth : S.__leadAuth;
  if(auth) applyAuthPayload(auth);
  S.__opCtx = op;
  // Lists whose content depends on the role (refresh quietly in the background).
  Promise.resolve(typeof loadPaymentRequisites === "function" ? loadPaymentRequisites(S.isAdmin) : null).catch(()=>null);
  if(op) Promise.resolve(typeof loadShiftSession === "function" ? loadShiftSession() : null).catch(()=>null);
  if(typeof buildNav === "function") buildNav();
  return goPage(page);
}
window.setLeadOpContext = setLeadOpContext;

async function switchOperatorMode(on, page){
  return setLeadOpContext(on, page);
}
async function _switchOperatorModeReload(on, page){
  try{
    const r = await AuthApi.setOperatorMode(on);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(typeof humanizeApiError==="function" ? humanizeApiError(d.error, d.message) : (d.error||r.status))); return; }
    try{ sessionStorage.setItem("ofbot.startPage", page || "stats"); }catch(_e){}
    window.location.reload();
  }catch(_e){ toast("Нет связи"); }
}
window.switchOperatorMode = switchOperatorMode;
