(function initTelegramAggregator(global) {
  const tg = global.Telegram && global.Telegram.WebApp ? global.Telegram.WebApp : null;
  if (tg) {
    try { tg.ready(); tg.expand(); } catch (e) {}
  }

  const state = {
    accounts: [],
    users: [],
    dialogs: [],
    messages: [],
    filter: "all",
    accountId: "all",
    q: "",
    selectedDialogId: null,
    selectedDialog: null,
    login: { step: "phone", token: "", error: "", ok: "" },
    me: null,
    busy: false,
    liveTimer: null,
    liveBusy: false,
    messageBusy: false,
    lastInboxSyncAt: Date.now(),
    messagesRenderKey: "",
    settingsOpen: false,
  };

  const $ = (id) => document.getElementById(id);

  function initData() {
    return String(tg && tg.initData ? tg.initData : "");
  }

  function waitForInitData() {
    return new Promise((resolve) => {
      let tries = 0;
      const tick = () => {
        const value = initData();
        if (value || tries >= 20) return resolve(value);
        tries += 1;
        setTimeout(tick, 100);
      };
      tick();
    });
  }

  async function auth() {
    const telegramInitData = await waitForInitData();
    if (!telegramInitData) throw new Error("Откройте через inline-кнопку Telegram Aggregator в боте.");
    const res = await fetch("/api/miniapp/telegram-aggregator/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ init_data: telegramInitData }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "auth_failed");
    state.me = data;
  }

  async function api(path, options) {
    const headers = new Headers((options && options.headers) || {});
    if (options && options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const data = initData();
    if (data) headers.set("X-Telegram-Init-Data", data);
    const res = await fetch(path, Object.assign({ cache: "no-store" }, options || {}, { headers }));
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    return json;
  }

  const TelegramAggregatorApi = {
    getPluginStatus: () => api("/api/miniapp/telegram-aggregator/status"),
    listAccounts: () => api("/api/miniapp/telegram-aggregator/accounts"),
    listUsers: () => api("/api/miniapp/telegram-aggregator/users"),
    saveUser: (payload) => api("/api/miniapp/telegram-aggregator/users", { method: "POST", body: JSON.stringify(payload) }),
    disableUser: (telegramId) => api(`/api/miniapp/telegram-aggregator/users/${telegramId}`, { method: "DELETE", body: "{}" }),
    startAccountLogin: (payload) => api("/api/miniapp/telegram-aggregator/accounts/login/start", { method: "POST", body: JSON.stringify(payload) }),
    confirmAccountCode: (payload) => api("/api/miniapp/telegram-aggregator/accounts/login/code", { method: "POST", body: JSON.stringify(payload) }),
    confirmAccountPassword: (payload) => api("/api/miniapp/telegram-aggregator/accounts/login/password", { method: "POST", body: JSON.stringify(payload) }),
    disconnectAccount: (accountId) => api(`/api/miniapp/telegram-aggregator/accounts/${accountId}/disconnect`, { method: "POST", body: "{}" }),
    deleteAccount: (accountId, deleteDialogs) => api(`/api/miniapp/telegram-aggregator/accounts/${accountId}`, { method: "DELETE", body: JSON.stringify({ delete_dialogs: !!deleteDialogs }) }),
    sync: (accountId) => api("/api/miniapp/telegram-aggregator/sync", { method: "POST", body: JSON.stringify({ account_id: accountId && accountId !== "all" ? accountId : null }) }),
    listDialogs: (params) => api(`/api/miniapp/telegram-aggregator/dialogs?${new URLSearchParams(params || {})}`),
    getMessages: (dialogId) => api(`/api/miniapp/telegram-aggregator/dialogs/${dialogId}/messages`),
    sendMessage: (dialogId, text) => api(`/api/miniapp/telegram-aggregator/dialogs/${dialogId}/send`, { method: "POST", body: JSON.stringify({ text }) }),
    markDialogRead: (dialogId) => api(`/api/miniapp/telegram-aggregator/dialogs/${dialogId}/read`, { method: "POST", body: "{}" }),
    assignDialog: (dialogId) => api(`/api/miniapp/telegram-aggregator/dialogs/${dialogId}/assign`, { method: "POST", body: "{}" }),
    saveInternalNote: (dialogId, text) => api(`/api/miniapp/telegram-aggregator/dialogs/${dialogId}/note`, { method: "POST", body: JSON.stringify({ text }) }),
  };
  global.TelegramAggregatorApi = TelegramAggregatorApi;

  function esc(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }

  function formatTime(value) {
    if (!value) return "";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function isAdminish() {
    return state.me && state.me.role === "admin";
  }

  function accountById(id) {
    return state.accounts.find((a) => a.id === id);
  }

  function selectedAccountIdForApi() {
    return state.accountId && state.accountId !== "all" ? state.accountId : "";
  }

  function setStaticLabels() {
    $("searchInput").placeholder = "Поиск чатов";
    document.querySelector(".screen-title").textContent = "Входящие";
    $("markReadBtn").textContent = "Прочитано";
    $("assignBtn").textContent = "Назначить мне";
    document.querySelector(".note-title").textContent = "Внутренняя заметка";
    $("noteInput").placeholder = "Видно только команде OFBOT";
    $("saveNoteBtn").textContent = "Сохранить";
    document.querySelector(".note-panel").style.display = "none";
    document.querySelector(".send-as span").textContent = "Отправить от:";
    $("messageInput").placeholder = "Сообщение";
    $("sendBtn").setAttribute("aria-label", "Отправить");
    $("openSettingsBtn").textContent = "⚙️ Настройки";
    $("openAddAccountBtn").textContent = "➕ Добавить Telegram-аккаунт";
    $("openSettingsBtn").style.display = isAdminish() ? "flex" : "none";
    $("openAddAccountBtn").style.display = isAdminish() ? "flex" : "none";
    document.querySelector(".drawer-name").textContent = "OFBOT Telegram Aggregator";
    document.querySelector(".drawer-hint").textContent = "посидеть и попиздеть";
    document.querySelector(".empty-title").textContent = "Выберите диалог";
    document.querySelector(".empty-text").textContent = "Откройте чат из inbox. Ответы отправляются от подключенного Telegram-аккаунта модели.";
    document.querySelector(".empty-icon").textContent = "💬";
  }

  async function refreshAll() {
    const accounts = await TelegramAggregatorApi.listAccounts();
    state.accounts = accounts.data || [];
    if (isAdminish()) {
      const users = await TelegramAggregatorApi.listUsers();
      state.users = users.data || [];
    }
    await loadDialogs(false);
    renderAll();
  }

  async function loadDialogs(render = true) {
    const params = { filter: state.filter, q: state.q };
    const acc = selectedAccountIdForApi();
    if (acc) params.account_id = acc;
    const dialogs = await TelegramAggregatorApi.listDialogs(params);
    state.dialogs = dialogs.data || [];
    if (state.selectedDialogId) {
      state.selectedDialog = state.dialogs.find((d) => d.id === state.selectedDialogId) || state.selectedDialog;
    }
    if (render) renderAll();
  }

  function renderAll() {
    setStaticLabels();
    renderFilters();
    renderAccountChips();
    renderDialogs();
    renderSettings();
    renderQuickReplies();
    if (state.selectedDialogId) renderChat(false, true);
  }

  function renderFilters() {
    const items = [["all", "Все"], ["unread", "Непрочитанные"]];
    $("filterTabs").innerHTML = items.map(([id, label]) => `<button class="tab ${state.filter === id ? "active" : ""}" data-filter="${id}">${label}</button>`).join("");
    $("filterTabs").querySelectorAll("[data-filter]").forEach((btn) => btn.onclick = () => {
      state.filter = btn.dataset.filter || "all";
      loadDialogs();
    });
  }

  function renderAccountChips() {
    const totalUnread = state.accounts.reduce((sum, a) => sum + Number(a.unread_count || 0), 0);
    $("accountChips").innerHTML = `<button class="chip ${state.accountId === "all" ? "active" : ""}" data-account="all"><span class="dot"></span>Все модели ${totalUnread ? `<span class="badge">${totalUnread}</span>` : ""}</button>` +
      state.accounts.map((a) => `<button class="chip ${state.accountId === a.id ? "active" : ""}" data-account="${esc(a.id)}"><span class="dot"></span>${esc(a.label)}${a.unread_count ? ` <span class="badge">${a.unread_count}</span>` : ""}</button>`).join("");
    $("accountChips").querySelectorAll("[data-account]").forEach((btn) => btn.onclick = () => {
      state.accountId = btn.dataset.account || "all";
      loadDialogs();
    });
  }

  function renderDialogs() {
    if (!state.dialogs.length) {
      $("dialogList").innerHTML = '<div style="padding:20px;color:#707579;text-align:center">Диалогов пока нет. Новые чаты появятся здесь после входящего сообщения.</div>';
      return;
    }
    $("dialogList").innerHTML = state.dialogs.map((d) => {
      const active = state.selectedDialogId === d.id ? "active" : "";
      const avatar = d.avatar_url ? `<img src="${esc(d.avatar_url)}" alt="">` : esc(d.avatar_initials || "TG");
      return `<button class="dialog-card ${active}" data-dialog="${esc(d.id)}" style="--card-gradient:linear-gradient(135deg,#38bdf8,#2563eb)">
        <div class="avatar">${avatar}</div>
        <div class="dialog-main">
          <div class="dialog-title">${esc(d.title)}</div>
          <div class="dialog-username">${d.username ? "@" + esc(d.username) : ""}</div>
          <div class="dialog-preview">${esc(d.last_message || "")}</div>
          <div class="account-label"><span class="dot"></span>${esc(d.account_label || "")}</div>
        </div>
        <div class="dialog-meta"><span>${formatTime(d.last_message_at)}</span>${d.unread_count ? `<span class="badge">${d.unread_count}</span>` : ""}</div>
      </button>`;
    }).join("");
    $("dialogList").querySelectorAll("[data-dialog]").forEach((btn) => btn.onclick = () => openDialog(btn.dataset.dialog));
  }

  function renderSettings() {
    const panel = $("settingsPanel");
    if (!state.settingsOpen) {
      panel.innerHTML = "";
      return;
    }
    if (!isAdminish()) {
      panel.innerHTML = "";
      return;
    }
    panel.innerHTML = `
      <div class="settings-card">
        <div class="settings-title" style="margin-bottom:8px">Доступы</div>
        <div class="user-form">
          <input id="userTelegramId" inputmode="numeric" placeholder="Telegram ID">
          <select id="userRole"><option value="operator">operator</option><option value="admin">admin</option></select>
          <input id="userDisplayName" placeholder="Имя">
          <button class="btn" id="saveTgaggUser">Добавить</button>
        </div>
        <div class="user-list" id="tgaggUserList">${renderUserRows()}</div>
      </div>
      <div class="settings-card">
        <div class="settings-title" style="margin-bottom:8px">Подключенные аккаунты</div>
        ${state.accounts.length ? state.accounts.map((a) => `<div class="account-row">
          <div class="account-name-line">
            <div>
              <div class="account-name"><span class="dot"></span> ${esc(a.label)}</div>
              <div class="account-phone">${a.username ? "@" + esc(a.username) + " · " : ""}${esc(a.phone_mask || "")} · синхр. ${formatTime(a.last_sync_at)}</div>
            </div>
            <span class="status ${esc(a.status)}">${statusLabel(a.status)}</span>
          </div>
          <div class="account-actions">
            ${isAdminish() ? `<button class="btn danger" data-delete="${esc(a.id)}">Удалить</button>` : ""}
          </div>
        </div>`).join("") : '<div class="helper">Нет подключенных аккаунтов.</div>'}
      </div>`;
    $("saveTgaggUser").onclick = saveTgaggUser;
    panel.querySelectorAll("[data-delete]").forEach((btn) => btn.onclick = () => openDeleteAccountFlow(btn.dataset.delete));
    panel.querySelectorAll("[data-disable-user]").forEach((btn) => btn.onclick = () => disableTgaggUser(btn.dataset.disableUser));
  }

  function renderUserRows() {
    if (!state.users.length) return '<div class="helper">Пока нет пользователей.</div>';
    return state.users.map((u) => `<div class="user-row">
      <div class="user-avatar">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc(userInitials(u))}</div>
      <div class="user-main">
        <div class="user-name-line"><b>${esc(userDisplayName(u))}</b><span class="role-badge ${esc(u.role)}">${esc(roleLabel(u.role))}</span></div>
        <div class="helper">${esc(u.telegram_id)}</div>
      </div>
      ${u.status === "active" ? `<button class="btn danger" data-disable-user="${esc(u.telegram_id)}">Отключить</button>` : ""}
    </div>`).join("");
  }

  function userDisplayName(user) {
    return user.display_name || (user.username ? `@${user.username}` : String(user.telegram_id || ""));
  }

  function userInitials(user) {
    const name = userDisplayName(user);
    return name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "TG";
  }

  function roleLabel(role) {
    return role === "admin" ? "админ" : "оператор";
  }

  function renderQuickReplies() {
    const templates = ["Здравствуйте! Да, я помогу.", "Спасибо за сообщение 💙", "Одну минуту, пожалуйста."];
    $("quickReplies").innerHTML = templates.map((text) => `<button class="reply-template" data-template="${esc(text)}">${esc(text)}</button>`).join("");
    $("quickReplies").querySelectorAll("[data-template]").forEach((btn) => btn.onclick = () => {
      $("messageInput").value = btn.dataset.template || "";
      $("messageInput").focus();
    });
  }

  function isMessagesNearBottom() {
    const el = $("messages");
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  }

  function messageRenderKey(messages) {
    return (messages || []).map((m) => `${m.id}:${m.status || ""}:${m.text || ""}:${m.media?.url || ""}:${m.media?.type || ""}`).join("|");
  }

  function renderChat(forceScroll = false, forceRender = false) {
    const dialog = state.selectedDialog;
    if (!dialog) return;
    const messagesEl = $("messages");
    const shouldScroll = forceScroll || isMessagesNearBottom();
    const nextKey = messageRenderKey(state.messages);
    const acc = accountById(dialog.account_id);
    $("chatPane").classList.remove("empty");
    $("app").classList.add("chat-open");
    $("headerAvatar").textContent = dialog.avatar_initials || "TG";
    $("headerTitle").textContent = dialog.title || "Telegram chat";
    $("headerSubtitle").textContent = `${dialog.username ? "@" + dialog.username + " · " : ""}${dialog.account_label || acc?.label || ""}`;
    $("noteInput").value = dialog.internal_note || "";
    const activeAccounts = state.accounts.filter((a) => a.status === "active");
    $("sendAsSelect").disabled = true;
    $("sendAsSelect").innerHTML = activeAccounts.map((a) => `<option value="${esc(a.id)}" ${a.id === dialog.account_id ? "selected" : ""}>${esc(a.label)}</option>`).join("");
    if (forceRender || nextKey !== state.messagesRenderKey) {
      messagesEl.innerHTML = '<div class="date-chip">Сегодня</div>' + state.messages.map(renderMessage).join("");
      state.messagesRenderKey = nextKey;
      if (shouldScroll) messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  function renderMessage(m) {
    const cls = m.direction === "out" ? "out" : "in";
    const mediaCls = messageMediaClass(m);
    const head = m.direction === "out" ? "Вы" : (m.sender_name || state.selectedDialog?.title || "Клиент");
    const time = `<span class="message-time">${formatTime(m.created_at)}</span>`;
    return `<div class="message ${cls} ${mediaCls}"><div class="message-head">${esc(head)}</div>${renderMedia(m)}${m.text ? `<div>${esc(m.text)}</div>` : ""}${mediaCls ? `<div class="media-time-row">${time}</div>` : time}</div>`;
  }

  function messageMediaClass(m) {
    const type = m.media && m.media.type;
    if (!type || m.text) return "";
    if (type === "photo" || type === "video" || type === "video_note" || type === "gif") return "message-media";
    return "";
  }

  function renderMedia(m) {
    const media = m.media || {};
    if (!media.type) return "";
    const url = media.url || "";
    const label = mediaLabel(media);
    if (!url) return `<div class="media-note">${esc(label)}${media.meta && media.meta.skipped_reason ? " не загружено" : ""}</div>`;
    if (media.type === "photo") {
      return `<a class="media-block" href="${esc(url)}" target="_blank" rel="noopener"><img class="media-photo" src="${esc(url)}" alt="${esc(label)}"></a>`;
    }
    if (media.type === "sticker") {
      if (media.meta && media.meta.emoji) return `<div class="media-sticker-emoji">${esc(media.meta.emoji)}</div>`;
      return `<a class="media-block" href="${esc(url)}" target="_blank" rel="noopener"><img class="media-sticker" src="${esc(url)}" alt="${esc(label)}"></a>`;
    }
    if (media.type === "gif") {
      return `<video class="media-gif" src="${esc(url)}" autoplay loop muted playsinline></video>`;
    }
    if (media.type === "voice" || media.type === "audio") {
      return `<div class="media-block media-audio-block"><div class="media-note">${esc(label)}</div><audio class="media-audio" src="${esc(url)}" controls preload="metadata"></audio></div>`;
    }
    if (media.type === "video_note") {
      return `<video class="media-video-note" src="${esc(url)}" controls preload="metadata" playsinline></video>`;
    }
    if (media.type === "video") {
      return `<video class="media-video" src="${esc(url)}" controls preload="metadata" playsinline></video>`;
    }
    return `<a class="media-file" href="${esc(url)}" target="_blank" rel="noopener"><span class="media-file-icon">file</span><span class="media-file-name">${esc(media.name || label)}</span></a>`;
  }

  function mediaLabel(media) {
    return {
      photo: "Фото",
      voice: "Голосовое",
      video_note: "Кружок",
      video: "Видео",
      sticker: "Стикер",
      gif: "gif",
      audio: "Аудио",
      document: "Файл",
    }[media.type] || "Медиа";
  }

  function openAddAccountFlow() {
    state.login = { step: "phone", token: "", error: "", ok: "" };
    renderLoginFlow();
    $("addAccountModal").classList.add("open");
    $("modalBackdrop").classList.add("show");
  }

  function closeModal() {
    $("addAccountModal").classList.remove("open");
    $("modalBackdrop").classList.remove("show");
  }

  function openDeleteAccountFlow(accountId) {
    const account = accountById(accountId);
    $("loginModalTitle").textContent = "Удалить аккаунт?";
    $("loginFlowBody").innerHTML = `<div class="helper">Будет выполнен полный выход из Telegram user session на сервере. Аккаунт: <b>${esc(account?.label || accountId)}</b>.</div>
      <label class="delete-option"><input id="deleteDialogsFlag" type="checkbox"> Удалить также диалоги и сообщения этого аккаунта</label>
      <div class="modal-actions"><button class="btn secondary" id="cancelDeleteAccount">Отмена</button><button class="btn danger" id="confirmDeleteAccount">Удалить</button></div>`;
    $("cancelDeleteAccount").onclick = closeModal;
    $("confirmDeleteAccount").onclick = () => deleteAccount(accountId, $("deleteDialogsFlag").checked);
    $("addAccountModal").classList.add("open");
    $("modalBackdrop").classList.add("show");
  }

  function renderLoginFlow() {
    const body = $("loginFlowBody");
    $("loginModalTitle").textContent = state.login.step === "success" ? "Аккаунт подключен" : "Добавить Telegram-аккаунт";
    if (!isAdminish()) {
      body.innerHTML = '<div class="helper">Подключать аккаунты может только админ агрегатора.</div>';
      return;
    }
    if (state.login.step === "phone") {
      body.innerHTML = `<div class="helper">Телефон нужен только для входа в Telegram user session. Пароль не сохраняется.</div>
        <div class="field"><label>Название</label><input id="loginLabel" placeholder="Model A" autocomplete="off"></div>
        <div class="field"><label>Телефон</label><input id="loginPhone" placeholder="+7 999 000 12 34" inputmode="tel" autocomplete="tel"></div>
        <button class="btn full" id="sendCodeBtn">Отправить код</button>${loginMessage()}`;
      $("sendCodeBtn").onclick = startLogin;
    } else if (state.login.step === "code") {
      body.innerHTML = `<div class="helper">Код отправлен в Telegram. Введите его здесь.</div>
        <div class="field"><label>Код</label><input id="loginCode" placeholder="12345" inputmode="numeric" autocomplete="one-time-code"></div>
        <button class="btn full" id="confirmCodeBtn">Подтвердить код</button>${loginMessage()}`;
      $("confirmCodeBtn").onclick = confirmCode;
    } else if (state.login.step === "password") {
      body.innerHTML = `<div class="helper">Telegram запросил Cloud Password. Он не сохраняется.</div>
        <div class="field"><label>Cloud Password</label><input id="loginPassword" type="password" autocomplete="current-password"></div>
        <button class="btn full" id="confirmPasswordBtn">Подтвердить пароль</button>${loginMessage()}`;
      $("confirmPasswordBtn").onclick = confirmPassword;
    } else {
      body.innerHTML = `<div class="success-box"><div class="success-icon">✓</div><div class="modal-title">Telegram-аккаунт активен</div><p class="helper">Теперь нажмите «Обновить Telegram».</p><button class="btn full" id="doneLoginBtn">Готово</button></div>`;
      $("doneLoginBtn").onclick = closeModal;
    }
  }

  function loginMessage() {
    if (state.login.error) return `<div class="error-text show">${esc(state.login.error)}</div>`;
    if (state.login.ok) return `<div class="success-box" style="padding:8px 0 0"><div class="helper">${esc(state.login.ok)}</div></div>`;
    return "";
  }

  async function startLogin() {
    await run(async () => {
      const res = await TelegramAggregatorApi.startAccountLogin({ phone: $("loginPhone").value, label: $("loginLabel").value });
      state.login = { step: "code", token: res.data.login_token, error: "", ok: "Код отправлен." };
      renderLoginFlow();
      await refreshAll();
    }, (e) => {
      state.login.error = e.message || "Не удалось отправить код";
      renderLoginFlow();
    });
  }

  async function confirmCode() {
    await run(async () => {
      const res = await TelegramAggregatorApi.confirmAccountCode({ login_token: state.login.token, code: $("loginCode").value });
      if (res.data.password_required) {
        state.login = { step: "password", token: res.data.login_token, error: "", ok: "" };
      } else {
        state.login = { step: "success", token: "", error: "", ok: "" };
      }
      renderLoginFlow();
      await refreshAll();
    }, (e) => {
      state.login.error = e.message || "Не удалось подтвердить код";
      renderLoginFlow();
    });
  }

  async function confirmPassword() {
    await run(async () => {
      await TelegramAggregatorApi.confirmAccountPassword({ login_token: state.login.token, password: $("loginPassword").value });
      state.login = { step: "success", token: "", error: "", ok: "" };
      renderLoginFlow();
      await refreshAll();
    }, (e) => {
      state.login.error = e.message || "Не удалось подтвердить пароль";
      renderLoginFlow();
    });
  }

  async function openDialog(dialogId) {
    await run(async () => {
      state.selectedDialogId = dialogId;
      state.selectedDialog = state.dialogs.find((d) => d.id === dialogId) || null;
      const res = await TelegramAggregatorApi.getMessages(dialogId);
      state.messages = res.data || [];
      state.messagesRenderKey = "";
      await loadDialogs(false);
      state.selectedDialog = state.dialogs.find((d) => d.id === dialogId) || state.selectedDialog;
      renderDialogs();
      renderChat(true, true);
    });
  }

  async function liveTick() {
    if (state.liveBusy || state.busy) return;
    state.liveBusy = true;
    try {
      if (state.selectedDialogId) {
        await refreshOpenChat(false);
      }
      const now = Date.now();
      if (now - state.lastInboxSyncAt > 300000 && state.accounts.some((a) => a.status === "active")) {
        state.lastInboxSyncAt = now;
        await TelegramAggregatorApi.sync(selectedAccountIdForApi() || null).catch(() => null);
      }
      await loadDialogs(false);
      renderFilters();
      renderAccountChips();
      renderDialogs();
      renderSettings();
    } finally {
      state.liveBusy = false;
    }
  }

  function startLivePolling() {
    if (state.liveTimer) clearInterval(state.liveTimer);
    state.liveTimer = setInterval(liveTick, 1200);
  }

  async function refreshOpenChat(renderDialogsAfter = true) {
    if (!state.selectedDialogId || state.messageBusy) return;
    state.messageBusy = true;
    try {
      const oldLast = state.messages[state.messages.length - 1]?.id || "";
      const res = await TelegramAggregatorApi.getMessages(state.selectedDialogId);
      state.messages = res.data || [];
      if (renderDialogsAfter) await loadDialogs(false);
      state.selectedDialog = state.dialogs.find((d) => d.id === state.selectedDialogId) || state.selectedDialog;
      const newLast = state.messages[state.messages.length - 1]?.id || "";
      renderChat(newLast && newLast !== oldLast);
    } finally {
      state.messageBusy = false;
    }
  }

  async function sendCurrentMessage() {
    const text = $("messageInput").value.trim();
    if (!state.selectedDialogId || !text) return;
    const optimistic = {
      id: `tmp_${Date.now()}`,
      direction: "out",
      text,
      created_at: new Date().toISOString(),
      sender_name: "Me",
      status: "sending",
    };
    state.messages = state.messages.concat([optimistic]);
    $("messageInput").value = "";
    renderChat(true);
    await run(async () => {
      await TelegramAggregatorApi.sendMessage(state.selectedDialogId, text);
      await refreshOpenChat(true);
      await loadDialogs(false);
    }, (e) => addServiceMessage(e.message || "send_failed"));
  }

  function addServiceMessage(text) {
    const el = document.createElement("div");
    el.className = "message-service";
    el.textContent = text;
    $("messages").appendChild(el);
    $("messages").scrollTop = $("messages").scrollHeight;
  }

  async function sync(accountId) {
    await run(async () => {
      await TelegramAggregatorApi.sync(accountId || selectedAccountIdForApi() || null);
      await refreshAll();
    }, (e) => alert(e.message || "Ошибка синхронизации"));
  }

  async function deleteAccount(accountId, deleteDialogs) {
    await run(async () => {
      await TelegramAggregatorApi.deleteAccount(accountId, deleteDialogs);
      if (state.selectedDialog && state.selectedDialog.account_id === accountId) {
        state.selectedDialogId = null;
        state.selectedDialog = null;
        state.messages = [];
        $("app").classList.remove("chat-open");
        $("chatPane").classList.add("empty");
      }
      closeModal();
      await refreshAll();
    });
  }

  async function saveTgaggUser() {
    await run(async () => {
      await TelegramAggregatorApi.saveUser({
        telegram_id: $("userTelegramId").value,
        role: $("userRole").value,
        display_name: $("userDisplayName").value,
        status: "active",
      });
      const users = await TelegramAggregatorApi.listUsers();
      state.users = users.data || [];
      renderSettings();
    });
  }

  async function disableTgaggUser(telegramId) {
    if (!confirm("Отключить доступ этому пользователю?")) return;
    await run(async () => {
      await TelegramAggregatorApi.disableUser(telegramId);
      const users = await TelegramAggregatorApi.listUsers();
      state.users = users.data || [];
      renderSettings();
    });
  }

  async function markRead() {
    if (!state.selectedDialogId) return;
    await run(async () => {
      await TelegramAggregatorApi.markDialogRead(state.selectedDialogId);
      await refreshAll();
    });
  }

  async function assign() {
    if (!state.selectedDialogId) return;
    await run(async () => {
      await TelegramAggregatorApi.assignDialog(state.selectedDialogId);
      await loadDialogs();
    });
  }

  async function saveNote() {
    if (!state.selectedDialogId) return;
    await run(async () => {
      await TelegramAggregatorApi.saveInternalNote(state.selectedDialogId, $("noteInput").value);
      addServiceMessage("Внутренняя заметка сохранена");
    });
  }

  async function run(fn, onError) {
    if (state.busy) return;
    state.busy = true;
    try {
      await fn();
    } catch (e) {
      if (onError) onError(e);
      else alert(e.message || "Ошибка");
    } finally {
      state.busy = false;
    }
  }

  function statusLabel(status) {
    return { active: "активен", needs_login: "требуется вход", disconnected: "отключен", error: "ошибка" }[status] || status || "";
  }

  function bindShell() {
    $("openDrawer").onclick = () => {
      $("drawer").classList.add("open");
      $("drawerBackdrop").classList.add("show");
    };
    $("drawerBackdrop").onclick = () => {
      $("drawer").classList.remove("open");
      $("drawerBackdrop").classList.remove("show");
    };
    $("openSettingsBtn").onclick = () => {
      state.settingsOpen = !state.settingsOpen;
      renderSettings();
    };
    $("openAddAccountBtn").onclick = () => {
      state.settingsOpen = false;
      renderSettings();
      openAddAccountFlow();
    };
    $("closeModalBtn").onclick = closeModal;
    $("modalBackdrop").onclick = closeModal;
    $("backToList").onclick = () => {
      $("app").classList.remove("chat-open");
      $("chatPane").classList.add("empty");
      state.selectedDialogId = null;
      state.selectedDialog = null;
      renderDialogs();
    };
    $("searchInput").oninput = (e) => {
      state.q = e.target.value;
      loadDialogs();
    };
    $("sendBtn").onclick = sendCurrentMessage;
    $("messageInput").onkeydown = (e) => { if (e.key === "Enter") sendCurrentMessage(); };
    $("replyBtn").onclick = () => $("messageInput").focus();
    $("attachBtn").onclick = () => addServiceMessage("Вложения будут добавлены следующим этапом.");
    $("markReadBtn").onclick = markRead;
    $("assignBtn").onclick = assign;
    $("saveNoteBtn").onclick = saveNote;
  }

  auth()
    .then(() => {
      bindShell();
      startLivePolling();
      return refreshAll();
    })
    .catch((e) => {
      document.getElementById("tgagg").innerHTML = `<div class="empty-state" style="display:flex;background:#111827;color:white"><div class="empty-card"><div class="empty-title">Ошибка авторизации</div><div class="empty-text">${esc(e.message || "Нет доступа")}</div></div></div>`;
    });
})(window);
