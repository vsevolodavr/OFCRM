/* Stage 3 API client facade. */
(function initApiClient(global) {
  if (global.MiniAppApi) return;

  const nativeFetch = global.fetch.bind(global);
  const MAX_BACKGROUND_REQUESTS = 3;
  const DEFAULT_BACKGROUND_TIMEOUT_MS = 20000;
  const backgroundQueue = [];
  let activeBackgroundRequests = 0;

  function getUrl(input) {
    return typeof input === "string" ? input : (input && input.url) || "";
  }

  function withTelegramHeader(input, init) {
    const url = getUrl(input);
    const next = init || {};
    if (!String(url).startsWith("/api/miniapp/")) return next;

    const initData = global.MiniAppTelegram ? global.MiniAppTelegram.initData() : "";
    const headers = new Headers(next.headers || (typeof input !== "string" && input.headers) || {});
    // Item 27: a teamlead who is also an operator. The role is chosen per request by the page he is on
    // (S.__opCtx = an operator page), so both sets of pages live in one app without a reload.
    if (!headers.has("X-MiniApp-Operator-Mode")) {
      let op = !!(global.S && global.S.__opCtx);
      const screen = String(url).match(/\/api\/miniapp\/screens\/([a-z_]+)/);
      // Teamlead-only screens (prefetched in the background) always go with the teamlead role.
      if (screen && global.S && global.S.canOperatorMode && !["income", "profile"].includes(screen[1])) op = false;
      headers.set("X-MiniApp-Operator-Mode", op ? "1" : "0");
    }
    if (!initData) return Object.assign({}, next, { headers: headers });
    if (!headers.has("X-Telegram-Init-Data")) headers.set("X-Telegram-Init-Data", initData);
    const viewAsToken = String(global.MiniAppViewAsToken || "").trim();
    if (viewAsToken && !headers.has("X-MiniApp-View-As-Token")) {
      headers.set("X-MiniApp-View-As-Token", viewAsToken);
    }
    return Object.assign({}, next, { headers: headers });
  }

  function requestPriority(init) {
    const explicit = (init || {}).miniappPriority;
    if (explicit) return String(explicit).toLowerCase();
    const method = String((init || {}).method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
      return "critical";
    }
    return "background";
  }

  function requestTimeout(init, priority) {
    const explicit = Number((init || {}).miniappTimeoutMs || 0);
    if (explicit > 0) return explicit;
    return priority === "critical" ? 15000 : DEFAULT_BACKGROUND_TIMEOUT_MS;
  }

  function fetchWithTimeout(input, init, priority) {
    if (typeof AbortController === "undefined") return nativeFetch(input, init);
    const controller = new AbortController();
    const callerSignal = init && init.signal;
    let timer = null;
    let onCallerAbort = null;
    if (callerSignal) {
      onCallerAbort = () => controller.abort();
      if (callerSignal.aborted) controller.abort();
      else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
    timer = setTimeout(() => controller.abort(), requestTimeout(init, priority));
    const fetchInit = Object.assign({}, init, { signal: controller.signal });
    delete fetchInit.miniappPriority;
    delete fetchInit.miniappTimeoutMs;
    return nativeFetch(input, fetchInit).finally(() => {
      clearTimeout(timer);
      if (callerSignal && onCallerAbort) callerSignal.removeEventListener("abort", onCallerAbort);
    });
  }

  function pumpBackgroundQueue() {
    while (activeBackgroundRequests < MAX_BACKGROUND_REQUESTS && backgroundQueue.length) {
      // Newest first: the page the user has just opened is served before the pages he tapped through.
      const job = backgroundQueue.pop();
      activeBackgroundRequests += 1;
      Promise.resolve()
        .then(job.run)
        .then(job.resolve, job.reject)
        .finally(() => {
          activeBackgroundRequests -= 1;
          pumpBackgroundQueue();
        });
    }
  }

  // Identical GET requests that are already running share one network request (re-renders used to fire
  // the same heavy request many times and filled the background queue, so the open page waited behind them).
  const inflightGets = new Map();
  function inflightKey(url, next) {
    const method = String((next && next.method) || "GET").toUpperCase();
    if (method !== "GET") return "";
    const clean = String(url).replace(/([?&])_?ts=[^&]*(&|$)/, (m, a, b) => (b ? a : "")).replace(/[?&]$/, "");
    let op = "";
    try { op = new Headers(next.headers || {}).get("X-MiniApp-Operator-Mode") || ""; } catch (_e) {}
    return clean + "|" + op;
  }

  function request(input, init) {
    const url = getUrl(input);
    const next0 = Object.assign(
      { credentials: "same-origin", cache: "no-store" },
      withTelegramHeader(input, init || {})
    );
    const key = typeof input === "string" && !(init && init.signal) ? inflightKey(url, next0) : "";
    if (key && inflightGets.has(key)) return inflightGets.get(key).then((r) => r.clone());
    const p = requestNow(input, init, next0);
    if (key) {
      inflightGets.set(key, p);
      p.then(() => inflightGets.delete(key), () => inflightGets.delete(key));
      return p.then((r) => r.clone());
    }
    return p;
  }

  function requestNow(input, init, next) {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    const url = getUrl(input);
    const priority = requestPriority(next);
    const run = () => fetchWithTimeout(input, next, priority).then((response) => {
      if (global.MiniAppPerf && String(url).startsWith("/api/miniapp/")) {
        const ms = (typeof performance !== "undefined" ? performance.now() : Date.now()) - started;
        global.MiniAppPerf.trackApi(
          String(url).split("?")[0],
          ms,
          response.headers.get("X-Miniapp-Snapshot") || "",
          response.headers.get("Server-Timing") || ""
        );
      }
      return response;
    });
    if (priority === "critical") return run();
    return new Promise((resolve, reject) => {
      backgroundQueue.push({ run, resolve, reject });
      pumpBackgroundQueue();
    });
  }

  async function json(input, init) {
    const response = await request(input, init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || data.message || `HTTP ${response.status}`);
      err.response = response;
      err.data = data;
      throw err;
    }
    return data;
  }

  function jsonBody(method, body, init) {
    const headers = new Headers((init && init.headers) || {});
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return Object.assign({}, init || {}, {
      method: method,
      headers: headers,
      body: JSON.stringify(body || {}),
    });
  }

  global.MiniAppApi = {
    request: request,
    json: json,
    get: (url, init) => json(url, Object.assign({ cache: "no-store" }, init || {})),
    post: (url, body, init) => json(url, jsonBody("POST", body, init)),
    put: (url, body, init) => json(url, jsonBody("PUT", body, init)),
    delete: (url, init) => json(url, Object.assign({}, init || {}, { method: "DELETE" })),
  };
})(window);
