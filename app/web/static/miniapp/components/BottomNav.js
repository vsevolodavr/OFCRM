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
  const items=leadIds.filter(id=>byId[id]).map(id=>({...byId[id], leadItem:true,
    go: S.isAdmin ? id : "lead:"+id, active: S.isAdmin && S.page===id}));
  items.push({...byId.income, leadItem:true, label:"Доход", go: S.isAdmin ? "op_income" : "income", active: !S.isAdmin && S.page==="income"});
  items.push({...byId.profile, leadItem:true, label:"Профиль", go: S.isAdmin ? "op_profile" : "profile", active: !S.isAdmin && S.page==="profile"});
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
  if(p==="lead"){ switchOperatorMode(false, "stats"); return; }
  if(String(p).startsWith("lead:")){ switchOperatorMode(false, String(p).slice(5)); return; }
  if(p==="op_income"){ switchOperatorMode(true, "income"); return; }
  if(p==="op_profile"){ switchOperatorMode(true, "profile"); return; }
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

// Item 27: a teamlead who is also an operator switches the whole app between his two roles.
async function switchOperatorMode(on, page){
  try{
    const r = await AuthApi.setOperatorMode(on);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(typeof humanizeApiError==="function" ? humanizeApiError(d.error, d.message) : (d.error||r.status))); return; }
    try{ localStorage.setItem("ofbot.operatorMode", on ? "1" : "0"); }catch(_e){}
    try{ sessionStorage.setItem("ofbot.startPage", page || "stats"); }catch(_e){}
    window.location.reload();
  }catch(_e){ toast("Нет связи"); }
}
window.switchOperatorMode = switchOperatorMode;
