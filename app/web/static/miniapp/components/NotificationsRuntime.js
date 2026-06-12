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
  if(S.page==="stats"){ if(typeof refreshStatsPageSoft==="function") refreshStatsPageSoft(); else renderStats(); }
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

function canDeleteIncomeNow(){
  if(!S.isAdmin) return false;
  if(S.scope && S.scope.is_owner) return true;
  if(S.adminCanDeleteIncome) return true;
  return S.adminPermissions && S.adminPermissions.can_delete_income === true;
}

function canDeleteIncomeRow(row){
  if(!canDeleteIncomeNow()) return false;
  if(!row || row.kind==="shift" || row.isShift) return false;
  if(row.kind==="split") return false;
  if(row.kind==="cancel" || row.kind==="cancel_request") return false;
  const entryId = row.entryId || row.entry_id || "";
  if(!entryId) return false;
  const typeId = row.typeId || row.type_id || "";
  if(typeId && !["standard","alt","kpi"].includes(typeId)) return false;
  if((row.status||"")==="cancel_requested") return false;
  if((row.status||"")!=="approved") return false;
  return true;
}

function incomeDeleteButtonHtml(entryId, label){
  if(!entryId || !canDeleteIncomeNow()) return "";
  const safeId = String(entryId).replace(/'/g,"&#39;");
  return `<button onclick="confirmDeleteIncomeEntry('${safeId}')" style="background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:10px;font-weight:800;padding:5px 9px;border-radius:8px;cursor:pointer">${label||"Удалить"}</button>`;
}

async function refreshAfterIncomeDelete(){
  await Promise.all([
    Promise.resolve(loadIncomeHistory?.()).catch(()=>null),
    Promise.resolve(loadRealData?.()).catch(()=>null),
    Promise.resolve(loadAdminNotifications?.()).catch(()=>null),
    Promise.resolve(canManagePayroll?.() ? loadPayroll?.() : loadMyPayroll?.()).catch(()=>null),
    Promise.resolve(loadTeamDashboard?.(true)).catch(()=>null),
  ]);
  refreshIncomeDependentViews();
  if(typeof _repaintAdminJournalList === "function") _repaintAdminJournalList();
  if(typeof renderAdminJournalLoad === "function" && isSubpageStackActive()) void renderAdminJournalLoad();
}

function confirmDeleteIncomeEntry(entryId, details){
  const row = details || {};
  const line = `${row.model||"—"} · ${row.type||""}${row.subtype?` · ${row.subtype}`:""}${row.amt?` · ${fmtPay(row.amt)}`:""}`;
  if(!confirm(`Удалить доход/KPI?\n${line}`)) return;
  if(!confirm("Действие необратимо: будут удалены запись, уведомления, скрин и связанные данные.")) return;
  performDeleteIncomeEntry(entryId);
}

async function performDeleteIncomeEntry(entryId){
  try{
    const r = await IncomeApi.remove(entryId);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      toast("Ошибка: "+humanizeApiError(d.error, d.message));
      return;
    }
    toast("Запись удалена");
    await refreshAfterIncomeDelete();
  }catch(e){
    toast("Ошибка соединения");
  }
}

let __incomeScreenBlobUrl = null;

function revokeIncomeScreenBlob(){
  if(__incomeScreenBlobUrl){
    try { URL.revokeObjectURL(__incomeScreenBlobUrl); } catch(e) {}
    __incomeScreenBlobUrl = null;
  }
}

function _incomeScreenViewerHtml(blobUrl){
  const safeSrc = String(blobUrl || "").replace(/"/g, "&quot;");
  return `<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:8px;margin-bottom:10px">
      <img src="${safeSrc}" style="width:100%;height:auto;max-height:70vh;object-fit:contain;border-radius:10px">
    </div>
    <button class="sheetbtn" onclick="window.open('${safeSrc}','_blank')">Открыть в браузере</button>`;
}

async function openIncomeScreen(token){
  if(!token){ toast("Скрин не найден"); return; }
  revokeIncomeScreenBlob();
  let blobUrl = "";
  try{
    blobUrl = await IncomeApi.fetchScreenObjectUrl(token);
    __incomeScreenBlobUrl = blobUrl;
  }catch(e){
    toast("Не удалось открыть скрин");
    return;
  }
  const viewer = _incomeScreenViewerHtml(blobUrl);
  if(typeof isSubpageStackActive === "function" && isSubpageStackActive() && typeof pushSubpage === "function"){
    pushSubpage({
      key:`screen-${token}`,
      render:()=>`<div class="journal-shell" style="padding:12px 14px 24px">
        <div class="journal-header"><div style="font-size:14px;font-weight:900">Скрин платежа</div></div>
        ${viewer}
      </div>`,
      replace:false,
      onClose: revokeIncomeScreenBlob,
    });
    return;
  }
  showSheet(`<h3>Скрин платежа</h3>${viewer}<button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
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
  let lastInsightRefreshAt = 0;
  const startedAt = Date.now();
  let lastModelsRefreshAt = startedAt;
  let lastRequisitesRefreshAt = startedAt;
  let lastWorkDataRefreshAt = startedAt;
  let lastIncomeRefreshAt = startedAt;
  const INSIGHT_REFRESH_MS = 60000;
  const MODELS_REFRESH_MS = 60000;
  const REQUISITES_REFRESH_MS = 60000;
  const WORK_DATA_REFRESH_MS = 20000;
  const INCOME_REFRESH_MS = 15000;
  const tick = async ()=>{
    try{
      if(document.visibilityState === "hidden") return;
      const now = Date.now();
      let shouldBuildNav = false;
      if((S.page==="income" || S.page==="project") && (now - lastModelsRefreshAt) >= MODELS_REFRESH_MS){
        lastModelsRefreshAt = now;
        await loadModelsOnly();
      }
      if((now - lastRequisitesRefreshAt) >= REQUISITES_REFRESH_MS){
        lastRequisitesRefreshAt = now;
        const requisitesChanged = await loadPaymentRequisites(S.isAdmin);
        if(S.operatorRequisitesOpen && typeof repaintOperatorRequisitesOverlay === "function"){
          repaintOperatorRequisitesOverlay();
        }
        if(requisitesChanged && S.page==="income"){
          syncIncomeDraftMeta();
          renderIncome();
        }
      }
      if((S.page==="income" || S.page==="project" || S.page==="profile" || S.page==="stats") && (now - lastWorkDataRefreshAt) >= WORK_DATA_REFRESH_MS){
        lastWorkDataRefreshAt = now;
        await loadShifts();
        await loadKpiGoals();
      }
      if((now - lastIncomeRefreshAt) >= INCOME_REFRESH_MS){
        lastIncomeRefreshAt = now;
        const incomeChanged = await loadIncomeHistory();
        if(incomeChanged) refreshIncomeDependentViews();
      }
      if(S.isAdmin){
        await loadAdminNotifications();
        const nextCount=(S.adminPaymentApprovals||[]).filter(a=>a.requireAction && (a.status||"new")==="new").length;
        if(nextCount>lastAdminCount){
          pushNotif(`Новых запросов: ${nextCount-lastAdminCount}`, "success", "🔔");
        }
        if(nextCount !== lastAdminCount) shouldBuildNav = true;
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
        if(nextOpCount !== lastOpCount) shouldBuildNav = true;
        lastOpCount=nextOpCount;
      }
      if(typeof refreshInsightBannersSoft==="function"){
        if(document.visibilityState === "visible" && (now - lastInsightRefreshAt) >= INSIGHT_REFRESH_MS){
          lastInsightRefreshAt = now;
          const bannerIds = S.page==="income"
            ? ["insight-banners-income"]
            : ["insight-banners-agency","insight-banners-team","insight-banners-admin"];
          bannerIds.forEach((id)=>{
            const bannerEl=document.getElementById(id);
            if(!bannerEl || !bannerEl.querySelector(".insight-carousel")) return;
            const rect = bannerEl.getBoundingClientRect();
            const visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
            if(visible) refreshInsightBannersSoft(id);
          });
        }
      }
      if(S.page==="stats" && typeof refreshTeamOnlineCounts==="function"){
        refreshTeamOnlineCounts();
      }
      if(shouldBuildNav) buildNav();
    }catch(e){
      console.warn("live polling failed", e);
    }
  };
  await tick();
  __livePollTimer = setInterval(tick, 5000);
}

// ═══════════════════════════════════════════════════════════════
// PULL TO REFRESH
// ═══════════════════════════════════════════════════════════════
const PTR_STATE = {
  startY: 0,
  startX: 0,
  startAt: 0,
  active: false,
  armed: false,
  refreshing: false,
  lastRefreshAt: 0,
};

function ptrEl(){
  return document.getElementById("ptr");
}

function ptrHide(){
  const ptr = ptrEl();
  if(ptr) ptr.classList.remove("show");
}

function ptrShow(){
  const ptr = ptrEl();
  if(ptr) ptr.classList.add("show");
}

async function refreshCurrentPageFast(){
  const page = String(S.page || "stats");
  if(page === "stats"){
    const jobs = [loadTeamDashboard?.(true), loadAgencyGoal?.()];
    if(typeof isTeamOwnerView === "function" && isTeamOwnerView() && typeof loadTeamArchive === "function"){
      jobs.push(loadTeamArchive(true));
    }
    await Promise.all(jobs.map(p=>Promise.resolve(p).catch(()=>null)));
    renderStats();
    return;
  }
  if(page === "income"){
    await Promise.all([
      Promise.resolve(loadPaymentRequisites?.(S.isAdmin)).catch(()=>null),
      Promise.resolve(loadIncomeHistory?.()).catch(()=>null),
      Promise.resolve(loadShiftSession?.()).catch(()=>null),
    ]);
    renderIncome();
    return;
  }
  if(page === "project"){
    await Promise.all([
      Promise.resolve(loadRealData?.()).catch(()=>null),
      Promise.resolve(loadShifts?.()).catch(()=>null),
      Promise.resolve(loadKpiGoals?.()).catch(()=>null),
    ]);
    renderProject();
    return;
  }
  if(page === "salary"){
    if(canManagePayroll()){
      await Promise.resolve(loadPayroll?.()).catch(()=>null);
      renderSalary();
    }else{
      await Promise.resolve(loadMyPayroll?.()).catch(()=>null);
      renderProfile();
    }
    return;
  }
  if(page === "profile"){
    const jobs = [loadShiftSession?.()];
    if(S.isAdmin) jobs.push(loadIncomeHistory?.(), loadAdminNotifications?.());
    else jobs.push(loadMyPayroll?.(), loadOperatorNotifications?.());
    await Promise.all(jobs.map(p=>Promise.resolve(p).catch(()=>null)));
    renderProfile();
    return;
  }
  if(page === "analytics"){
    await Promise.resolve(loadIncomeHistory?.()).catch(()=>null);
    renderAnalytics();
    return;
  }
  // Fallback for future pages.
  goPage(page);
}

async function triggerPullRefresh(){
  const now = Date.now();
  if(PTR_STATE.refreshing) return;
  if(now - PTR_STATE.lastRefreshAt < 3000) return;
  PTR_STATE.refreshing = true;
  PTR_STATE.lastRefreshAt = now;
  ptrShow();
  try{
    await Promise.race([
      refreshCurrentPageFast(),
      new Promise((resolve)=>setTimeout(resolve, 8000)),
    ]);
    toast("Обновлено ✓");
  }catch(_e){
    toast("Не удалось обновить");
  }finally{
    ptrHide();
    PTR_STATE.refreshing = false;
  }
}

document.addEventListener("touchstart",(e)=>{
  const t = e.touches && e.touches[0];
  if(!t) return;
  PTR_STATE.startX = t.clientX;
  PTR_STATE.startY = t.clientY;
  PTR_STATE.startAt = Date.now();
  PTR_STATE.armed = false;
  // Do not trigger in modals/sheets and when page is not at top.
  const sheetOpen = document.getElementById("overlay")?.classList.contains("open");
  PTR_STATE.active = !sheetOpen && window.scrollY <= 2;
}, { passive: true });

document.addEventListener("touchmove",(e)=>{
  if(!PTR_STATE.active || PTR_STATE.refreshing) return;
  const t = e.touches && e.touches[0];
  if(!t) return;
  const dy = t.clientY - PTR_STATE.startY;
  const dx = Math.abs(t.clientX - PTR_STATE.startX);
  // Ignore mostly horizontal gestures.
  if(dx > 30 && dx > Math.abs(dy)){ PTR_STATE.active = false; ptrHide(); return; }
  // Require deliberate pull down, not tiny top scroll bump.
  const longEnough = (Date.now() - PTR_STATE.startAt) >= 120;
  PTR_STATE.armed = dy > 88 && longEnough;
  if(PTR_STATE.armed) ptrShow();
  else ptrHide();
}, { passive: true });

document.addEventListener("touchend",()=>{
  const shouldRefresh = PTR_STATE.active && PTR_STATE.armed && !PTR_STATE.refreshing;
  PTR_STATE.active = false;
  PTR_STATE.armed = false;
  if(shouldRefresh){
    triggerPullRefresh();
  }else if(!PTR_STATE.refreshing){
    ptrHide();
  }
}, { passive: true });
