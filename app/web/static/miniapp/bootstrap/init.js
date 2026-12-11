// ═══════════════════════════════════════════════════════════════
// INIT

function renderAuthMessage(icon, title, message, actionHtml) {
  document.body.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;color:white;text-align:center;padding:24px;background:#09111f">
    <div style="font-size:48px;margin-bottom:16px">${icon}</div>
    <div style="font-size:20px;font-weight:700;margin-bottom:8px">${title}</div>
    <div style="color:var(--wa-650);font-size:14px;max-width:320px;line-height:1.5">${message}</div>
    ${actionHtml ? `<div style="margin-top:20px">${actionHtml}</div>` : ""}
  </div>`;
}

function readTelegramInitData(){
  if(window.MiniAppTelegram && typeof window.MiniAppTelegram.initData === "function"){
    return String(window.MiniAppTelegram.initData() || "");
  }
  return String(window.Telegram?.WebApp?.initData || "");
}

function isInsideTelegramWebApp(){
  const tg = window.Telegram?.WebApp;
  if (!tg) return false;
  const initData = String(tg.initData || "").trim();
  const ua = String(navigator.userAgent || "");
  return !!(initData || window.TelegramWebviewProxy || /Telegram/i.test(ua));
}

function isTelegramWebView(){
  if (isInsideTelegramWebApp()) return true;
  if (window.TelegramWebviewProxy) return true;
  const ua = String(navigator.userAgent || "");
  return /Telegram/i.test(ua);
}

async function resolveTelegramInitData(maxWaitMs){
  if (window.MiniAppTelegram && typeof window.MiniAppTelegram.ready === "function") {
    window.MiniAppTelegram.ready();
  } else {
    const tg = window.Telegram?.WebApp;
    if (tg) { try { tg.ready(); tg.expand(); } catch(e) {} }
  }
  let initData = readTelegramInitData();
  if (initData.trim() || !isInsideTelegramWebApp()) return initData;
  const deadline = Date.now() + Number(maxWaitMs || 2500);
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    initData = readTelegramInitData();
    if (initData.trim()) return initData;
  }
  return readTelegramInitData();
}

const AUTH_TIMEOUT_MS = 15000;

async function loginWithTimeout(initData, asToken){
  if (typeof AbortController === "undefined") {
    return AuthApi.login(initData, asToken);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  try {
    return await AuthApi.login(initData, asToken, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function showAppShell(){
  const loader = document.getElementById("loader");
  const bnav = document.getElementById("bnav");
  if (loader) loader.style.display = "none";
  if (bnav) bnav.style.display = "flex";
  if (typeof buildNav === "function") buildNav();
}

async function initAuth() {
  if(window.MiniAppPerf) MiniAppPerf.mark("auth:start");
  const initData = await resolveTelegramInitData(2500);
  const urlParams = new URLSearchParams(window.location.search || "");
  const asToken = urlParams.get("as")
    || String(window.Telegram?.WebApp?.initDataUnsafe?.start_param || "").trim()
    || "";
  window.MiniAppViewAsToken = asToken;
  const isTelegramWebApp = isInsideTelegramWebApp() || isTelegramWebView() || !!String(initData || "").trim();
  try {
    const r = await loginWithTimeout(initData, asToken);
    const data = await r.json().catch(()=>({}));
    if (!isTelegramWebApp && r.status === 401) {
      window.location.replace(AuthApi.browserLoginUrl());
      return false;
    }
    if (r.status === 401 || r.status === 403) {
      const missingInit = isTelegramWebApp && !String(initData || "").trim();
      const actionHtml = !isTelegramWebApp
        ? `<a href="${AuthApi.browserLoginUrl()}" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:14px;background:#38bdf8;color:#08111f;text-decoration:none;font-weight:700">Войти через Telegram</a>`
        : "";
      renderAuthMessage(
        "🚫",
        missingInit ? "Откройте из бота" : "Нет доступа",
        missingInit
          ? "Нажмите /start в боте и откройте приложение кнопкой из чата, не через меню."
          : "Обратитесь к администратору, если этот аккаунт должен иметь доступ.",
        actionHtml
      );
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
    const timedOut = String(e && e.name || "") === "AbortError";
    renderAuthMessage(
      "⚠️",
      timedOut ? "Сервер не отвечает" : "Ошибка соединения",
      timedOut
        ? "Авторизация заняла слишком долго. Закройте мини-приложение полностью и откройте снова из бота."
        : "Попробуйте открыть приложение ещё раз. Если проблема повторяется, проверьте сервер и сеть."
    );
    return false;
  }
}

const BOOTSTRAP_TIMEOUT_MS = 12000;

function resolveStartRoute(){
  // Item 27: after switching teamlead/operator mode the app reloads and opens the page asked for.
  try{
    const asked = sessionStorage.getItem("ofbot.startPage") || "";
    sessionStorage.removeItem("ofbot.startPage");
    if(asked && typeof NAV !== "undefined" && NAV.some(n=>n.id===asked)) return asked;
  }catch(_e){}
  if(typeof isCurrentOwner === "function" && isCurrentOwner()) return "dashboard";
  return "stats";
}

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

  const startRoute = resolveStartRoute();
  const bootstrapPromise = loadCriticalBootstrap();
  const bootstrapOutcome = await Promise.race([
    bootstrapPromise.then(()=>"ok").catch(()=>"error"),
    new Promise((resolve)=>setTimeout(()=>resolve("timeout"), BOOTSTRAP_TIMEOUT_MS)),
  ]);

  if(window.MiniAppPageController?.showRoute){
    window.MiniAppPageController.showRoute(startRoute);
  }
  showAppShell();

  if(window.MiniAppPageController){
    if(window.MiniAppPerf) MiniAppPerf.mark("firstRoute:start");
    await window.MiniAppPageController.go(startRoute, {
      awaitLoad: true,
      skipIntermediateRerender: true,
      priority: "critical",
      timeoutMs: 10000,
    }).catch(()=>null);
    scheduleAppBackgroundInit(startRoute);
  }else if(typeof goPage === "function"){
    goPage(startRoute);
    scheduleAppBackgroundInit(startRoute);
  }

  if(window.MiniAppPerf){
    MiniAppPerf.mark("bootstrap:" + bootstrapOutcome);
    MiniAppPerf.measure("bootstrap total", "initApp:start");
  }

  __BOOTSTRAP_DONE = true;

  if(window.MiniAppPageController){
    if(window.MiniAppPageController.current() === startRoute){
      window.MiniAppPageController.renderCached(startRoute);
    }
    if(window.MiniAppPerf){
      MiniAppPerf.mark("firstRoute:done");
      MiniAppPerf.measure("first route critical", "firstRoute:start");
    }
  }else if(typeof goPage === "function" && S.page === startRoute){
    goPage(startRoute);
  }

  S.__insightsIdleBypass = true;
  S.analyticsOpId = S.analyticsOpId || OPS[0]?.tg || 1;
  if(window.MiniAppPerf) MiniAppPerf.mark("hydrate:start");
  hydrateNonCriticalDomains();
  setTimeout(()=>{ if(typeof startLivePolling === "function") startLivePolling(); }, 3000);
}

function bootMiniapp(){
  initAuth()
    .then(async (ok) => {
      if (!ok) return null;
      // Design sync first: if the account's design differs, the page reloads now, not after all data loaded.
      try{
        if(window.OfUiDesign && typeof OfUiDesign.syncAccount === "function" && await OfUiDesign.syncAccount()) return null;
      }catch(_e){}
      return initApp().catch((e) => {
        console.error("initApp error", e);
        showAppShell();
        try {
          if(typeof renderStats === "function") renderStats();
        } catch (renderErr) {
          console.error("renderStats after initApp failed", renderErr);
          renderAuthMessage("⚠️", "Ошибка запуска", "Приложение открылось, но экран не собрался. Закройте Mini App и откройте кнопкой из чата с ботом.");
        }
      });
    })
    .catch((e) => {
      console.error("boot error", e);
      renderAuthMessage("⚠️", "Ошибка запуска", "Попробуйте открыть приложение ещё раз.");
    });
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
