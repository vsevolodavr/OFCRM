/* Query cache with TTL and in-flight dedupe for miniapp domains. */
(function initQueryClient(global) {
  if (global.MiniAppQueryClient) return;

  const DEFAULT_TTL_MS = 15000;

  function ensureEntry(key) {
    const store = global.MiniAppStore && global.MiniAppStore.getState();
    if (!store) return null;
    if (!store.queries) store.queries = {};
    if (!store.queries[key]) {
      store.queries[key] = {
        status: "idle",
        data: null,
        error: null,
        lastLoadedAt: 0,
        inFlight: null,
      };
    }
    return store.queries[key];
  }

  function isFresh(key, ttlMs) {
    const entry = ensureEntry(key);
    if (!entry || entry.status !== "ready") return false;
    const ttl = Number(ttlMs || DEFAULT_TTL_MS);
    return Date.now() - Number(entry.lastLoadedAt || 0) < ttl;
  }

  function getData(key) {
    const entry = ensureEntry(key);
    return entry ? entry.data : null;
  }

  function invalidate(keyOrPrefix) {
    const store = global.MiniAppStore && global.MiniAppStore.getState();
    if (!store || !store.queries) return;
    const needle = String(keyOrPrefix || "");
    Object.keys(store.queries).forEach((key) => {
      if (key === needle || key.startsWith(needle)) {
        store.queries[key] = {
          status: "idle",
          data: null,
          error: null,
          lastLoadedAt: 0,
          inFlight: null,
        };
      }
    });
  }

  function setQueryData(key, data) {
    const entry = ensureEntry(key);
    if (!entry) return data;
    entry.data = data;
    entry.status = "ready";
    entry.error = null;
    entry.lastLoadedAt = Date.now();
    entry.inFlight = null;
    return data;
  }

  async function loadQuery(key, loader, opts) {
    const options = opts || {};
    const entry = ensureEntry(key);
    if (!entry) return loader();

    if (!options.force && isFresh(key, options.ttlMs)) {
      return entry.data;
    }

    if (entry.inFlight && !options.force) {
      return entry.inFlight;
    }
    if (entry.inFlight && options.force) {
      entry.inFlight = null;
    }

    entry.status = "loading";
    entry.error = null;

    const promise = Promise.resolve()
      .then(() => loader())
      .then((data) => {
        entry.data = data;
        entry.status = "ready";
        entry.lastLoadedAt = Date.now();
        entry.inFlight = null;
        return data;
      })
      .catch((err) => {
        entry.status = "error";
        entry.error = err;
        entry.inFlight = null;
        throw err;
      });

    entry.inFlight = promise;
    return promise;
  }

  global.MiniAppQueryClient = {
    DEFAULT_TTL_MS,
    loadQuery,
    invalidate,
    setQueryData,
    getData,
    isFresh,
    ensureEntry,
  };
})(window);
