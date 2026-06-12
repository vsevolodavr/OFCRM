// ═══════════════════════════════════════════════════════════════
// INIT

function renderAuthMessage(icon, title, message, actionHtml) {
  document.body.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;color:white;text-align:center;padding:24px;background:#09111f">
    <div style="font-size:48px;margin-bottom:16px">${icon}</div>
    <div style="font-size:20px;font-weight:700;margin-bottom:8px">${title}</div>
    <div style="color:rgba(255,255,255,.65);font-size:14px;max-width:320px;line-height:1.5">${message}</div>
    ${actionHtml ? `<div style="margin-top:20px">${actionHtml}</div>` : ""}
  </div>`;
}

async function initAuth() {
  if(window.MiniAppPerf) MiniAppPerf.mark("auth:start");
  if (window.MiniAppTelegram && typeof window.MiniAppTelegram.ready === "function") {
    window.MiniAppTelegram.ready();
  } else {
    const tg = window.Telegram?.WebApp;
    if (tg) { try { tg.ready(); tg.expand(); } catch(e) {} }
  }
  const initData = window.MiniAppTelegram && typeof window.MiniAppTelegram.initData === "function"
    ? window.MiniAppTelegram.initData()
    : String(window.Telegram?.WebApp?.initData || "");
  const urlParams = new URLSearchParams(window.location.search || "");
  const asToken = urlParams.get("as")
    || String(window.Telegram?.WebApp?.initDataUnsafe?.start_param || "").trim()
    || "";
  window.MiniAppViewAsToken = asToken;
  const isTelegramWebApp = !!String(initData || "").trim();
  try {
    const r = await AuthApi.login(initData, asToken);
    const data = await r.json().catch(()=>({}));
    if (!isTelegramWebApp && r.status === 401) {
      window.location.replace(AuthApi.browserLoginUrl());
      return false;
    }
    if (r.status === 401 || r.status === 403) {
      const actionHtml = !isTelegramWebApp
        ? `<a href="${AuthApi.browserLoginUrl()}" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:14px;background:#38bdf8;color:#08111f;text-decoration:none;font-weight:700">Войти через Telegram</a>`
        : "";
      renderAuthMessage("🚫", "Нет доступа", "Обратитесь к администратору, если этот аккаунт должен иметь доступ.", actionHtml);
      return false;
    }
    if (!r.ok) throw new Error('server error ' + r.status);
    if (!applyAuthPayload(data)) throw new Error('auth payload invalid');
    if(window.MiniAppPerf){
      MiniAppPerf.mark("auth:done");
      MiniAppPerf.measure("auth", "auth:start");
    }
    return true;
  } catch(e) {
    console.error('Auth error', e);
    renderAuthMessage("⚠️", "Ошибка соединения", "Попробуйте открыть приложение ещё раз. Если проблема повторяется, проверьте сервер и сеть.");
    return false;
  }
}

const BOOTSTRAP_TIMEOUT_MS = 8000;

function scheduleAppBackgroundInit(page){
  const run = ()=>{
    if(typeof AppBackground !== "undefined") AppBackground.init(page || "stats");
  };
  if(typeof requestAnimationFrame === "function"){
    requestAnimationFrame(()=>requestAnimationFrame(run));
  }else{
    setTimeout(run, 0);
  }
}

async function initApp(){
  if(window.MiniAppPerf) MiniAppPerf.mark("initApp:start");

  const bootstrapPromise = loadCriticalBootstrap();
  const bootstrapOutcome = await Promise.race([
    bootstrapPromise.then(()=>"ok").catch(()=>"error"),
    new Promise((resolve)=>setTimeout(()=>resolve("timeout"), BOOTSTRAP_TIMEOUT_MS)),
  ]);

  if(window.MiniAppPerf){
    MiniAppPerf.mark("bootstrap:" + bootstrapOutcome);
    MiniAppPerf.measure("bootstrap total", "initApp:start");
  }

  __BOOTSTRAP_DONE = true;
  document.getElementById("loader").style.display="none";
  document.getElementById("bnav").style.display="flex";
  buildNav();

  const startRoute = "stats";
  if(window.MiniAppPageController){
    if(window.MiniAppPerf) MiniAppPerf.mark("firstRoute:start");
    await window.MiniAppPageController.go(startRoute, { awaitLoad: true, skipIntermediateRerender: true });
    if(window.MiniAppPerf){
      MiniAppPerf.mark("firstRoute:done");
      MiniAppPerf.measure("first route critical", "firstRoute:start");
    }
    scheduleAppBackgroundInit(startRoute);
  }else{
    goPage(startRoute);
    scheduleAppBackgroundInit(startRoute);
  }

  S.__insightsIdleBypass = true;
  S.analyticsOpId = S.analyticsOpId || OPS[0]?.tg || 1;
  if(window.MiniAppPerf) MiniAppPerf.mark("hydrate:start");
  hydrateNonCriticalDomains();
  if(S.isAdmin && typeof canManagePayroll === "function" && canManagePayroll()){
    setTimeout(()=>{
      if(typeof loadScreenData === "function"){
        loadScreenData("salary").catch(()=>null);
      }
    }, 1500);
  }
  setTimeout(()=>{ if(typeof startLivePolling === "function") startLivePolling(); }, 3000);
}

function bootMiniapp(){
  initAuth().then(ok => { if(ok) initApp(); });
}
if(document.readyState === "loading"){
  document.addEventListener("DOMContentLoaded", bootMiniapp);
}else{
  bootMiniapp();
}
window.addEventListener("beforeunload", ()=>{
  if(__livePollTimer) clearInterval(__livePollTimer);
  persistStateNow();
});
