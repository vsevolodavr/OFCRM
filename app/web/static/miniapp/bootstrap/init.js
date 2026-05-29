// ═══════════════════════════════════════════════════════════════
// INIT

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
  try {
    const r = await AuthApi.login(initData);
    const data = await r.json().catch(()=>({}));
    if (r.status === 401 || r.status === 403) {
      document.body.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;color:white;text-align:center;padding:24px;background:#09111f">
        <div style="font-size:48px;margin-bottom:16px">🚫</div>
        <div style="font-size:20px;font-weight:700;margin-bottom:8px">Нет доступа</div>
        <div style="color:rgba(255,255,255,.5);font-size:14px">Обратитесь к администратору.</div>
      </div>`;
      return false;
    }
    if (!r.ok) throw new Error('server error ' + r.status);
    S.isAdmin = (data.role === 'admin');
    S.scopeRole = data.scope_role || (data.scope && data.scope.role) || (S.isAdmin ? "teamlead" : "operator");
    S.scope = data.scope || null;
    S.meUserId = data.user_id || null;
    S.meTg = data.tg_id ? parseInt(data.tg_id) : null;
    S.operatorId = data.operator_id || null;
    S.adminPermissions = data.admin_permissions || {};
    S.adminCanApprove = data.can_approve !== false;
    S.adminCanDeleteIncome = data.can_delete_income === true;
    if (data.display_name) S.me = data.display_name;
    window.MiniAppSessionStore?.bind(S);
    return true;
  } catch(e) {
    console.error('Auth error', e);
    document.body.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;color:white;text-align:center;padding:24px;background:#09111f">
      <div style="font-size:48px;margin-bottom:16px">⚠️</div>
      <div style="font-size:20px;font-weight:700;margin-bottom:8px">Ошибка соединения</div>
      <div style="color:rgba(255,255,255,.5);font-size:14px">Попробуйте перезапустить приложение.</div>
    </div>`;
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════
async function initApp(){
  await loadStateFromBackend();
  S.analyticsOpId = S.analyticsOpId || OPS[0]?.tg || 1;
  __BOOTSTRAP_DONE = true;
  document.getElementById("loader").style.display="none";
  document.getElementById("bnav").style.display="flex";
  buildNav();
  goPage("stats");
  startLivePolling();
}

setTimeout(()=>{ initAuth().then(ok => { if(ok) initApp(); }); }, 300);
window.addEventListener("beforeunload", ()=>{
  if(__livePollTimer) clearInterval(__livePollTimer);
  persistStateNow();
});


