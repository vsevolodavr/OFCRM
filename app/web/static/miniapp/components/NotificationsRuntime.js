// ═══════════════════════════════════════════════════════════════
// IN-APP NOTIFICATIONS
// Zone C — admin approve queue: S.adminPaymentApprovals / profile VM / NotificationApi (not INCOME_HISTORY).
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
function invalidateIncomeDependents(){
  window.MiniAppQueryClient?.invalidate?.("income");
  window.MiniAppQueryClient?.invalidate?.("payroll");
  window.MiniAppQueryClient?.invalidate?.("teams");
  window.MiniAppQueryClient?.invalidate?.("goals");
  ["screen:stats", "screen:salary", "screen:income", "screen:profile", "screen:dashboard"].forEach((key) => {
    window.MiniAppQueryClient?.invalidate?.(key);
  });
  const analyticsPeriod = String(S?.analyticsPeriod || "month");
  window.MiniAppQueryClient?.invalidate?.("screen:analytics:" + analyticsPeriod);
  // Keep rendered screen VMs visible; incoming refreshes replace them when ready.
}

function refreshIncomeDependentViews(){
  buildNav();
  if(S.page==="income" && isIncomeDraftFocused()) return;
  if(S.page==="stats"){
    if(typeof refreshStatsPageSoft==="function") refreshStatsPageSoft();
    else if(typeof renderStats==="function") renderStats();
    return;
  }
  if(S.page==="analytics"){
    if(typeof refreshAnalyticsPageSoft === "function") refreshAnalyticsPageSoft();
    else if(typeof renderAnalytics==="function") renderAnalytics();
    return;
  }
  if(S.page==="dashboard"){
    if(window.__ownerDashApplying) return;
    if(typeof loadScreenData === "function"){
      loadScreenData("dashboard", { force: true, keepStale: true })
        .then(()=>{
          if(window.__ownerDashApplying) return;
          if(window.MiniAppPageController?.screenReady?.("dashboard") && typeof renderOwnerDashboard === "function") renderOwnerDashboard({ force: true });
        })
        .catch(()=>null);
    }
    return;
  }
  else if(S.page==="salary" && canManagePayroll()){
    if(typeof loadScreenData === "function"){
      loadScreenData("salary", { force: true, serverRefresh: true, keepStale: true })
        .then(()=>{
          if(window.MiniAppPageController?.screenReady?.("salary") && typeof renderSalary === "function") renderSalary();
        })
        .catch(()=>null);
    }
  }
  else if(S.page==="profile"){
    if(typeof loadScreenData === "function"){
      loadScreenData("profile", { force: true, keepStale: true })
        .then(()=>{ if(typeof renderProfile === "function") renderProfile(); })
        .catch(()=>null);
    }else if(typeof renderProfile==="function") renderProfile();
  }
  else if(S.page==="project"){
    if(typeof loadScreenData === "function"){
      loadScreenData("project", { force: true, keepStale: true })
        .then(()=>{ if(typeof renderProject === "function") renderProject(); })
        .catch(()=>null);
    }else if(typeof renderProject==="function") renderProject();
  }
  else if(S.page==="income"){
    if(typeof loadScreenData === "function"){
      loadScreenData("income", { force: true, keepStale: true })
        .then(()=>{ if(S.page==="income" && typeof renderIncome==="function") renderIncome(); })
        .catch(()=>null);
    }else if(typeof renderIncome==="function") renderIncome();
  }
}
function getAdminProfileNotifications(){
  // Zone C — admin payment/income approve cards (never read INCOME_HISTORY here).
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
  if(S.adminCanDeleteIncome) return true;
  return S.adminPermissions && S.adminPermissions.can_delete_income === true;
}

function incomeRowEntryStatus(row){
  const entryStatus = String(row?.entryStatus || row?.entry_status || "").trim().toLowerCase();
  if(entryStatus) return entryStatus;
  const notifStatus = String(row?.status || "").trim().toLowerCase();
  const isLateInfo = !!(row?.isLateIncome || row?.kind === "late_income" || row?.kindRaw === "late_income_info");
  // Informational late income: notification stays new/dismissed while entry is already approved.
  if(isLateInfo && ["new","dismissed"].includes(notifStatus)) return "approved";
  if(notifStatus === "approved") return "approved";
  return notifStatus;
}

function journalRowStatusLabel(row){
  const entryStatus = incomeRowEntryStatus(row);
  if(entryStatus === "approved") return "подтверждено";
  if(entryStatus === "rejected") return "отклонено";
  if(entryStatus === "dismissed") return "закрыто";
  if(entryStatus === "pending_admin") return "на подтверждении";
  if(entryStatus === "cancel_requested") return "отмена запрошена";
  if(entryStatus === "cancelled" || entryStatus === "canceled") return "отменено";
  return "новое";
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
  const entryStatus = incomeRowEntryStatus(row);
  if(["cancel_requested","cancelled","canceled","rejected"].includes(entryStatus)) return false;
  if(entryStatus !== "approved") return false;
  return true;
}

function incomeDeleteButtonHtml(entryId, label){
  if(!entryId || !canDeleteIncomeNow()) return "";
  const safeId = String(entryId).replace(/'/g,"&#39;");
  return `<button onclick="confirmDeleteIncomeEntry('${safeId}')" style="background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.28);color:var(--red);font-size:10px;font-weight:800;padding:5px 9px;border-radius:8px;cursor:pointer">${label||"Удалить"}</button>`;
}

async function refreshAfterIncomeDelete(){
  invalidateIncomeDependents();
  window.MiniAppQueryClient?.invalidate?.("notifications");
  await Promise.all([
    Promise.resolve(loadIncomeHistoryDomain?.(true)).catch(()=>null),
    Promise.resolve(loadPeopleDomain?.(true)).catch(()=>null),
    Promise.resolve(loadNotificationsDomain?.(true)).catch(()=>null),
    Promise.resolve(refreshSalaryScreen?.({ force: true })).catch(()=>null),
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
let __incomeScreenOverlayOpts = { allowReplace: false, screenRequired: false };

function revokeIncomeScreenBlob(){
  if(__incomeScreenBlobUrl){
    try { URL.revokeObjectURL(__incomeScreenBlobUrl); } catch(e) {}
    __incomeScreenBlobUrl = null;
  }
}

function closeIncomeScreenOverlay(){
  revokeIncomeScreenBlob();
  __incomeScreenOverlayOpts = { allowReplace: false, screenRequired: false };
  const el = document.getElementById("income-screen-overlay");
  if(el) el.classList.remove("open");
  document.body.classList.remove("income-screen-overlay-open");
}

function openIncomeScreenInBrowser(){
  if(!__incomeScreenBlobUrl) return;
  window.open(__incomeScreenBlobUrl, "_blank", "noopener,noreferrer");
}

function replaceIncomeScreenFromOverlay(){
  const required = !!__incomeScreenOverlayOpts.screenRequired;
  closeIncomeScreenOverlay();
  if(typeof attachIncomeScreen === "function") attachIncomeScreen(required);
}

function mountIncomeScreenOverlay(blobUrl){
  let el = document.getElementById("income-screen-overlay");
  if(!el){
    el = document.createElement("div");
    el.id = "income-screen-overlay";
    el.className = "income-screen-overlay";
    el.addEventListener("click", (e)=>{ if(e.target === el) closeIncomeScreenOverlay(); });
    document.body.appendChild(el);
  }
  const safeSrc = String(blobUrl || "").replace(/"/g, "&quot;");
  const replaceBtn = __incomeScreenOverlayOpts.allowReplace
    ? `<button type="button" class="income-screen-action-btn income-screen-action-btn--replace" onclick="replaceIncomeScreenFromOverlay()">Заменить</button>`
    : "";
  el.innerHTML = `<div class="income-screen-modal card" onclick="event.stopPropagation()">
    <button type="button" class="income-screen-modal-x" onclick="closeIncomeScreenOverlay()" aria-label="Закрыть">×</button>
    <div class="income-screen-modal-body">
      <img src="${safeSrc}" alt="Скрин платежа" class="income-screen-modal-img">
    </div>
    <div class="income-screen-modal-actions">
      <button type="button" class="income-screen-action-btn" onclick="openIncomeScreenInBrowser()">В браузере</button>
      ${replaceBtn}
    </div>
  </div>`;
  el.classList.add("open");
  document.body.classList.add("income-screen-overlay-open");
}

async function openIncomeScreen(token, opts){
  const options = opts && typeof opts === "object" ? opts : {};
  if(!token){ toast("Скрин не найден"); return; }
  closeIncomeScreenOverlay();
  __incomeScreenOverlayOpts = {
    allowReplace: !!options.allowReplace,
    screenRequired: !!options.screenRequired,
  };
  let blobUrl = "";
  try{
    blobUrl = await IncomeApi.fetchScreenObjectUrl(token);
    __incomeScreenBlobUrl = blobUrl;
  }catch(e){
    toast("Не удалось открыть скрин");
    return;
  }
  mountIncomeScreenOverlay(blobUrl);
}

window.openIncomeScreen = openIncomeScreen;
window.closeIncomeScreenOverlay = closeIncomeScreenOverlay;
window.openIncomeScreenInBrowser = openIncomeScreenInBrowser;
window.replaceIncomeScreenFromOverlay = replaceIncomeScreenFromOverlay;

async function markOperatorNotificationsReadAll(){
  try{
    await NotificationApi.operatorReadAll();
  }catch(e){}
  S.operatorNotifications = (S.operatorNotifications||[]).map(n=>({...n, status:"dismissed", seen:true}));
  if(!S.isAdmin && S.page==="profile") renderProfile();
  buildNav();
}

let __livePollInFlight = false;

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
    if(__livePollInFlight) return;
    __livePollInFlight = true;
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
        const requisitesFresh = window.MiniAppQueryClient?.isFresh?.("requisites", 60000);
        if(!requisitesFresh){
          window.MiniAppQueryClient?.invalidate?.("requisites");
        }
        const requisitesChanged = await loadPaymentRequisites(S.isAdmin);
        if(S.operatorRequisitesOpen && typeof repaintOperatorRequisitesOverlay === "function"){
          repaintOperatorRequisitesOverlay();
        }
        if(requisitesChanged && S.page==="income"){
          syncIncomeDraftMeta();
          if(typeof syncIncomeVmRequisites === "function") syncIncomeVmRequisites();
          if(window.MiniAppPageController) window.MiniAppPageController.renderCached("income");
          else renderIncome();
        }
      }
      if((S.page==="income" || S.page==="project" || S.page==="profile" || S.page==="stats") && (now - lastWorkDataRefreshAt) >= WORK_DATA_REFRESH_MS){
        lastWorkDataRefreshAt = now;
        const shiftsFresh = window.MiniAppQueryClient?.isFresh?.("shifts", 20000);
        if(!shiftsFresh){
          window.MiniAppQueryClient?.invalidate?.("shifts");
          await loadShiftsDomain(false);
        }
        await loadKpiGoals();
      }
      if((now - lastIncomeRefreshAt) >= INCOME_REFRESH_MS){
        lastIncomeRefreshAt = now;
        const incomeChanged = await loadIncomeHistoryDomain(false);
        if(incomeChanged){
          if(S.isAdmin){
            invalidateIncomeDependents();
            refreshIncomeDependentViews();
          }else{
            window.MiniAppQueryClient?.invalidate?.("screen:income");
            window.MiniAppQueryClient?.invalidate?.("screen:stats");
            if(S.page === "income" && typeof loadScreenData === "function"){
              loadScreenData("income", { force: true, keepStale: true })
                .then(()=>{ if(S.page==="income" && typeof renderIncome==="function") renderIncome(); })
                .catch(()=>null);
            }else if(S.page === "stats" && typeof refreshStatsPageSoft === "function"){
              refreshStatsPageSoft();
            }
          }
        }
      }
      const prevNotifKey = JSON.stringify({
        admin: S.adminPaymentApprovals || [],
        operator: S.operatorNotifications || [],
      });
      await loadNotificationsDomain(false);
      const nextNotifKey = JSON.stringify({
        admin: S.adminPaymentApprovals || [],
        operator: S.operatorNotifications || [],
      });
      if(S.isAdmin){
        const nextCount=(S.adminPaymentApprovals||[]).filter(a=>a.requireAction && (a.status||"new")==="new").length;
        if(nextCount>lastAdminCount){
          pushNotif(`Новых запросов: ${nextCount-lastAdminCount}`, "success", "🔔");
        }
        if(nextCount !== lastAdminCount) shouldBuildNav = true;
        lastAdminCount=nextCount;
      } else {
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
      if(prevNotifKey !== nextNotifKey) shouldBuildNav = true;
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
    }finally{
      __livePollInFlight = false;
    }
  };
  await tick();
  __livePollTimer = setInterval(tick, 5000);
}
