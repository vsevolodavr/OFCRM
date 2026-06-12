// ═══════════════════════════════════════════════════════════════
// NAV
// ═══════════════════════════════════════════════════════════════
const NAV=[
  {id:"dashboard", ownerOnly:true, icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>', label:"Dashboard"},
  {id:"stats",     icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>', label:"Агентство", opLabel:"Цели", opIcon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>'},
  {id:"income",    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>', label:"Доход", opOnly:true},
  {id:"salary",    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"/><path d="M2 10h20"/></svg>', label:"Зарплаты", adminOnly:true},
  {id:"analytics", icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>', label:"Аналитика", adminOnly:true},
  {id:"project",   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>', label:"Проект", adminOnly:true},
  {id:"profile",   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>', label:"Профиль"},
];
function buildNav(){
  const visible=NAV.filter(n=>{
    if(n.ownerOnly && !isCurrentOwner()) return false;
    if(n.adminOnly && !S.isAdmin) return false;
    if(n.opOnly && S.isAdmin) return false;
    if(n.id==="salary" && !canManagePayroll()) return false;
    if(n.id==="analytics" && !canViewAnalytics()) return false;
    return true;
  });
  const adminProfileNotifCount=S.isAdmin
    ? getAdminProfileNotifications().filter(x=>x.a.requireAction && (x.a.status||"new")==="new").length
    : 0;
  const adminShiftNotifCount=S.isAdmin ? getAdminShiftNotifications().filter(x=>x.a.requireAction).length : 0;
  const opNotifCount=S.isAdmin ? 0 : (S.operatorNotifications||[]).filter(n=>n.status==="new" && !n.seen && n.requireAction).length;
  document.getElementById("bnav").innerHTML=visible.map(n=>{
    const label=(!S.isAdmin && n.opLabel) ? n.opLabel : n.label;
    const icon=(!S.isAdmin && n.opIcon) ? n.opIcon : n.icon;
    const notifCount = S.isAdmin
      ? (n.id==="profile" ? adminProfileNotifCount : (n.id==="project" ? adminShiftNotifCount : 0))
      : (n.id==="profile" ? opNotifCount : 0);
    const iconWrap=notifCount>0
      ?`<span style="position:relative;display:inline-flex;align-items:center;justify-content:center">
          ${icon}
          <span style="position:absolute;top:-9px;right:-16px;min-width:24px;height:24px;padding:0 6px;border-radius:999px;background:linear-gradient(180deg,#ff6b7a,#ef4444);color:#fff;font-size:11px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid rgba(10,16,30,.96);box-shadow:0 8px 18px rgba(239,68,68,.42),0 0 0 4px rgba(239,68,68,.16)">${notifCount>9?"9+":notifCount}</span>
        </span>`
      :icon;
    return `<button class="ni${S.page===n.id?" active":""}" id="ni-${n.id}" onclick="goPage('${n.id}')">${iconWrap}<span>${label}</span></button>`;
  }).join("");
}
async function goPage(p){
  if(p!=="income" && S.operatorRequisitesOpen && typeof closeOperatorCryptoRequisites==="function"){
    closeOperatorCryptoRequisites();
  }
  if(typeof clearSubpageStack==="function") clearSubpageStack();
  S.page=p;
  window.MiniAppUiStore?.bind(S);
  if(!S.isAdmin && p==="profile"){
    markOperatorNotificationsSeenOnOpen();
    buildNav();
  }
  document.querySelectorAll(".page").forEach(e=>e.classList.remove("active"));
  document.getElementById("page-"+p)?.classList.add("active");
  document.querySelectorAll(".ni").forEach(e=>e.classList.remove("active"));
  document.getElementById("ni-"+p)?.classList.add("active");
  if(p==="dashboard"){
    if(!isCurrentOwner()){
      S.page="stats";
      document.querySelectorAll(".page").forEach(e=>e.classList.remove("active"));
      document.getElementById("page-stats")?.classList.add("active");
      document.querySelectorAll(".ni").forEach(e=>e.classList.remove("active"));
      document.getElementById("ni-stats")?.classList.add("active");
      renderStats();
      if(typeof AppBackground !== "undefined") AppBackground.syncPage(S.page);
      return;
    }
    renderOwnerDashboard();
  }
  if(p==="stats")     renderStats();
  if(p==="income")    renderIncome();
  if(p==="salary"){
    if(!canManagePayroll()){
      S.page="stats";
      renderStats();
      return;
    }
    const hasPayrollCache = (OPERATOR_PAYROLL && OPERATOR_PAYROLL.length) || (MODEL_PAYROLL && MODEL_PAYROLL.length);
    if(hasPayrollCache){
      renderSalary();
      loadPayroll().then(()=>{
        if(S.page==="salary") renderSalary();
      }).catch(()=>null);
    } else {
      const el=document.getElementById("page-salary");
      if(el) el.innerHTML = `<div class="salary-page goal-cards-scope"><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка зарплат...</div></div></div>`;
      await loadPayroll();
      if(S.page==="salary") renderSalary();
    }
  }
  if(p==="project"){
    renderProject();
    Promise.all([
      Promise.resolve(loadRealData?.()).catch(()=>null),
      Promise.resolve(loadShifts?.()).catch(()=>null),
      Promise.resolve(loadKpiGoals?.()).catch(()=>null),
    ]).then(()=>{
      if(S.page==="project") renderProject();
    }).catch(()=>null);
  }
  if(p==="profile"){
    renderProfile();
    const jobs = S.isAdmin
      ? [Promise.resolve(loadIncomeHistory?.()).catch(()=>null), Promise.resolve(loadAdminNotifications?.()).catch(()=>null)]
      : [Promise.resolve(loadMyPayroll?.()).catch(()=>null), Promise.resolve(loadOperatorNotifications?.()).catch(()=>null)];
    Promise.all(jobs).then(()=>{
      if(S.page==="profile") {
        renderProfile();
        buildNav();
      }
    }).catch(()=>null);
  }
  if(p==="analytics") renderAnalytics();
  if(p==="wiki")      renderWiki();
  if(typeof AppBackground !== "undefined") AppBackground.syncPage(S.page);
}
