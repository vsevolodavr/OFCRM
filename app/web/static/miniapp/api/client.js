/* Stage 3 API client facade. */
(function initApiClient(global) {
  if (global.MiniAppApi) return;

  const nativeFetch = global.fetch.bind(global);

  function getUrl(input) {
    return typeof input === "string" ? input : (input && input.url) || "";
  }

  function withTelegramHeader(input, init) {
    const url = getUrl(input);
    const next = init || {};
    if (!String(url).startsWith("/api/miniapp/")) return next;

    const initData = global.MiniAppTelegram ? global.MiniAppTelegram.initData() : "";
    if (!initData) return next;

    const headers = new Headers(next.headers || (typeof input !== "string" && input.headers) || {});
    if (!headers.has("X-Telegram-Init-Data")) headers.set("X-Telegram-Init-Data", initData);
    const viewAsToken = String(global.MiniAppViewAsToken || "").trim();
    if (viewAsToken && !headers.has("X-MiniApp-View-As-Token")) {
      headers.set("X-MiniApp-View-As-Token", viewAsToken);
    }
    return Object.assign({}, next, { headers: headers });
  }

  function request(input, init) {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    const url = getUrl(input);
    const next = Object.assign({ credentials: "same-origin", cache: "no-store" }, withTelegramHeader(input, init || {}));
    return nativeFetch(input, next).then((response) => {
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
