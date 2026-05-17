// ═══════════════════════════════════════════════════════════════
// IN-APP NOTIFICATIONS
// ═══════════════════════════════════════════════════════════════
function pushNotif(text, type="success", icon="✅"){
  const b=document.getElementById("notif-banner");
  const el=document.createElement("div");
  el.className=`notif ${type}`;
  el.innerHTML=`<span style="font-size:18px">${icon}</span><span style="flex:1;font-size:13px;font-weight:600">${text}</span><button class="notif-close" onclick="this.parentElement.remove()">✕</button>`;
  b.prepend(el);
  setTimeout(()=>el.remove(),5000);
}
function isIncomeDraftFocused(){
  if(S.page!=="income") return false;
  const a=document.activeElement;
  if(!a) return false;
  return ["INPUT","TEXTAREA","SELECT"].includes(a.tagName) && !!a.closest("#page-income");
}
function syncAdminNotifUI(){
  buildNav();
  if(S.isAdmin) renderProfile();
}
function refreshIncomeDependentViews(){
  buildNav();
  if(S.isAdmin && canManagePayroll()) loadPayroll().then(()=>{ if(S.page==="salary") renderSalary(); });
  else loadMyPayroll().then(()=>{ if(S.page==="profile") renderProfile(); });
  if(S.page==="stats") renderStats();
  else if(S.page==="analytics") renderAnalytics();
  else if(S.page==="salary" && canManagePayroll()) renderSalary();
  else if(S.page==="profile") renderProfile();
  else if(S.page==="project") renderProject();
  else if(S.page==="income" && !isIncomeDraftFocused()) renderIncome();
}
function getAdminProfileNotifications(){
  return (S.adminPaymentApprovals||[])
    .map((a,idx)=>({a,idx}))
    .filter(x=>x.a.kind!=="shift");
}
function getAdminShiftNotifications(){
  return (S.adminPaymentApprovals||[])
    .map((a,idx)=>({a,idx}))
    .filter(x=>x.a.kind==="shift");
}
async function dismissAdminPayment(idx){
  if(idx<0 || idx>=S.adminPaymentApprovals.length) return;
  const item=S.adminPaymentApprovals[idx];
  if(item?.requireAction){ return; }
  if(item?._uuid){
    try{
      await NotificationApi.adminDismiss(item._uuid);
    }catch(e){}
  }
  S.adminPaymentApprovals.splice(idx,1);
  syncAdminNotifUI();
}
async function clearAdminPayments(){
  const ids=(S.adminPaymentApprovals||[]).filter(x=>x.kind!=="shift" && !x.requireAction).map(x=>x._uuid).filter(Boolean);
  await Promise.all(ids.map(id=>NotificationApi.adminDismiss(id).catch(()=>null)));
  S.adminPaymentApprovals = (S.adminPaymentApprovals||[]).filter(x=>x.kind==="shift" || x.requireAction);
  syncAdminNotifUI();
}

function openTelegramChat(tgId, username){
  const uname=(username||"").replace(/^@/,"").trim();
  const openLink = (url)=>{
    if(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.openTelegramLink){
      window.Telegram.WebApp.openTelegramLink(url);
    } else {
      window.open(url, "_blank");
    }
  };
  if(uname){
    openLink(`https://t.me/${uname}`);
    return;
  }
  const idNum=parseInt(tgId||0,10);
  if(idNum>0){
    openLink(`tg://user?id=${idNum}`);
  }else{
    toast("Не удалось открыть чат");
  }
}

function openIncomeScreen(token){
  if(!token){ toast("Скрин не найден"); return; }
  const src = IncomeApi.screenUrl(token);
  showSheet(`<h3>Скрин платежа</h3>
    <div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:8px;margin-bottom:10px">
      <img src="${src}" style="width:100%;height:auto;max-height:70vh;object-fit:contain;border-radius:10px" onerror="this.style.display='none';document.getElementById('screen-open-fallback').style.display='block'">
      <div id="screen-open-fallback" style="display:none;font-size:12px;color:var(--hint);padding:8px 4px">Не удалось открыть скрин в этом окне.</div>
    </div>
    <button class="sheetbtn" onclick="window.open('${src}','_blank')">Открыть в браузере</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

async function markOperatorNotificationsReadAll(){
  try{
    await NotificationApi.operatorReadAll();
  }catch(e){}
  S.operatorNotifications = (S.operatorNotifications||[]).map(n=>({...n, status:"dismissed", seen:true}));
  if(!S.isAdmin && S.page==="profile") renderProfile();
  buildNav();
}

async function startLivePolling(){
  if(__livePollTimer) clearInterval(__livePollTimer);
  let lastAdminCount = (S.adminPaymentApprovals||[]).filter(a=>a.requireAction && (a.status||"new")==="new").length;
  let lastOpCount = (S.operatorNotifications||[]).filter(n=>n.status==="new" && !n.seen && n.requireAction).length;
  const tick = async ()=>{
    try{
      if(S.page==="income" || S.page==="project"){
        await loadModelsOnly();
      }
      const requisitesChanged = await loadPaymentRequisites(S.isAdmin);
      if(requisitesChanged && S.page==="income"){
        syncIncomeDraftMeta();
        renderIncome();
      }
      if(S.page==="income" || S.page==="project" || S.page==="profile" || S.page==="stats"){
        await loadShifts();
        await loadKpiGoals();
      }
      const incomeChanged = await loadIncomeHistory();
      if(incomeChanged) refreshIncomeDependentViews();
      if(S.isAdmin){
        await loadAdminNotifications();
        const nextCount=(S.adminPaymentApprovals||[]).filter(a=>a.requireAction && (a.status||"new")==="new").length;
        if(nextCount>lastAdminCount){
          pushNotif(`Новых запросов: ${nextCount-lastAdminCount}`, "success", "🔔");
        }
        lastAdminCount=nextCount;
      } else {
        await loadOperatorNotifications();
        if(S.page==="profile"){
          markOperatorNotificationsSeenOnOpen();
        }
        const nextOpCount=(S.operatorNotifications||[]).filter(n=>n.status==="new" && !n.seen && n.requireAction).length;
        if(nextOpCount>lastOpCount){
          pushNotif(`Есть обновления от администратора`, "success", "🔔");
        }
        lastOpCount=nextOpCount;
      }
      if(S.page==="income" && !isIncomeDraftFocused()) renderIncome();
      if(S.page==="profile") renderProfile();
      buildNav();
    }catch(e){
      console.warn("live polling failed", e);
    }
  };
  await tick();
  __livePollTimer = setInterval(tick, 2000);
}

// ═══════════════════════════════════════════════════════════════
// PULL TO REFRESH
// ═══════════════════════════════════════════════════════════════
let ptrY=0, ptrActive=false;
document.addEventListener("touchstart",e=>{ ptrY=e.touches[0].clientY; ptrActive=(window.scrollY===0); });
document.addEventListener("touchmove",e=>{
  if(!ptrActive) return;
  const dy=e.touches[0].clientY-ptrY;
  if(dy>60){ document.getElementById("ptr").classList.add("show"); }
},{ passive:true });
document.addEventListener("touchend",()=>{
  const ptr=document.getElementById("ptr");
  if(ptr.classList.contains("show")){
    ptr.classList.remove("show");
    toast("Обновлено ✓");
    goPage(S.page);
  }
});
