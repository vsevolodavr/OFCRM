/* Stage 3 telegram service facade. */
(function initTelegramService(global) {
  if (global.MiniAppTelegram) return;
  global.MiniAppTelegram = {
    webApp: function webApp() { return global.Telegram && global.Telegram.WebApp ? global.Telegram.WebApp : null; },
    initData: function initData() {
      const tg = global.Telegram && global.Telegram.WebApp ? global.Telegram.WebApp : null;
      return String((tg && tg.initData) || "");
    },
    ready: function ready() {
      const tg = global.Telegram && global.Telegram.WebApp ? global.Telegram.WebApp : null;
      if (!tg) return;
      try { tg.ready(); tg.expand(); } catch (_e) {}
    },
  };
})(window);
