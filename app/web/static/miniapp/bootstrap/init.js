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
    return true;
  } catch(e) {
    console.error('Auth error', e);
    renderAuthMessage("⚠️", "Ошибка соединения", "Попробуйте открыть приложение ещё раз. Если проблема повторяется, проверьте сервер и сеть.");
    return false;
  }
}

async function initApp(){
  const criticalBootstrapPromise = loadCriticalBootstrap();
  __BOOTSTRAP_DONE = true;
  document.getElementById("loader").style.display="none";
  document.getElementById("bnav").style.display="flex";
  buildNav();
  if (typeof AppBackground !== "undefined") AppBackground.init("stats");
  if (window.MiniAppPageController) {
    window.MiniAppPageController.go("stats", { awaitLoad: false }).catch(()=>null);
  } else {
    goPage("stats");
  }
  criticalBootstrapPromise.then(()=>{
    S.analyticsOpId = S.analyticsOpId || OPS[0]?.tg || 1;
    hydrateNonCriticalDomains();
    startLivePolling();
    if(window.MiniAppPageController && window.MiniAppPageController.current() === "stats"){
      window.MiniAppPageController.refreshCurrent({ force: false }).catch(()=>null);
    }
  }).catch(()=>{
    hydrateNonCriticalDomains();
    startLivePolling();
  });
}

initAuth().then(ok => { if(ok) initApp(); });
window.addEventListener("beforeunload", ()=>{
  if(__livePollTimer) clearInterval(__livePollTimer);
  persistStateNow();
});
