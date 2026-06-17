# TASK J + K — Cache & Background Processes

> Источник: reverse-engineering subagent `ea3f527d-1a4b-4734-bf7c-d04be061e7e0`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

# Reverse Engineering: Cache Map, Background Processes, Races, Duplication

Project root: `/opt/of_bot_main`

---

## TASK J — Cache Map

### Layer 1: HTTP snapshot cache (`/opt/of_bot_main/app/web/snapshot_cache.py`)

| Setting | Default (env) |
|---------|----------------|
| `FRESH_SECONDS` | 30 (`MINIAPP_SNAPSHOT_FRESH_SECONDS`) |
| `STALE_SECONDS` | 300 (`MINIAPP_SNAPSHOT_STALE_SECONDS`) |
| `BACKGROUND_WARM_DEBOUNCE` | 2s |
| Dir | `/tmp/ofbot_miniapp_snapshots` |
| Payroll dir | `/tmp/ofbot_payroll_cache` (`PAYROLL_CACHE_DIR`) |

**Scope key** (session-based): `ma_user_id:ma_operator_id:admin\|operator:viewas\|normal:ma_view_as_owner_tg`

**Cache key**: SHA256 of `scope_key|GET|path|normalized_query` (strips `_ts`, skips `refresh=1`, `X-Refresh-Snapshot:1`).

**Cacheable GET prefixes** (lines 29–54): bootstrap, screens, operators, models, income, shifts, payroll, etc.

**Serve logic**:
- age ≤ `FRESH_SECONDS` → `X-Miniapp-Snapshot: hit`
- age ≤ `STALE_SECONDS` → serve stale + spawn warm thread for that path
- else → miss (no serve)

**Wired in** `/opt/of_bot_main/app/web/web.py`: `before_request(maybe_serve_snapshot)`, `after_request(store_snapshot)`.

**Startup warm**: `warm_snapshots_background(delay=3)` if `MINIAPP_SNAPSHOT_CACHE != "0"` and `MINIAPP_STARTUP_WARM_COOKIE` set; hits `WARM_ENDPOINTS` list.

---

### Layer 2: Screen view-model cache (`/opt/of_bot_main/app/services/screen_view_cache.py`)

In-memory, threaded, default TTL **30s** (`_DEFAULT_TTL`).

```18:38:/opt/of_bot_main/app/services/screen_view_cache.py
def make_scope_key(scope, route: str, *, period: str = "") -> str:
    bits = [
        str(getattr(scope, "user_id", "") or ""),
        str(getattr(scope, "operator_id", "") or ""),
        str(getattr(scope, "is_admin", False)),
        str(getattr(scope, "is_owner", False)),
        route,
        period or "",
    ]
    return ":".join(bits)

def get_cached(key: str) -> dict | None:
    ...
        if _now() - float(entry.get("created_at") or 0) > float(entry.get("ttl") or _DEFAULT_TTL):
            _entries.pop(key, None)
            return None
```

**Used in** `/opt/of_bot_main/app/services/miniapp_view_models.py` for routes: `stats`, `salary`, `analytics`, `income`, `profile`, `project` — TTLs **30s** (income/profile **15s**).

---

### Layer 3: Payroll cache (`/opt/of_bot_main/app/web/routes/payroll_routes.py`)

Dual tier:
1. **Process memory**: `_OPERATOR_PAYROLL_CACHE`, `_MODEL_PAYROLL_CACHE` (dict with `payload`, `status`, `ts`, `loading`)
2. **File**: `/tmp/ofbot_payroll_cache/operators.json`, `models.json`

TTL: **`PAYROLL_CACHE_TTL_SECONDS`** default **900** (15 min).

Flow: memory → file → build → write both. `warm_payroll_cache_background(delay=4)` on Flask import (`web.py`).

---

### Layer 4: Client `MiniAppQueryClient` + `domainRegistry.js`

**TTL registry** (`/opt/of_bot_main/app/web/static/miniapp/state/domainRegistry.js`):

| Domain | Key | ttlMs |
|--------|-----|-------|
| people | people | 30000 |
| income | income | 15000 |
| teams | teams | 20000 |
| goals | goals | 30000 |
| shifts | shifts | 20000 |
| payroll | payroll | 30000 |
| notifications | notifications | 10000 |
| requisites | requisites | 60000 |
| bootstrap | bootstrap | 15000 |
| screen:stats | screenStats | 30000 |
| screen:salary | screenSalary | 30000 |
| screen:analytics | screenAnalytics | 30000 |
| screen:income | screenIncome | 30000 |
| screen:profile | screenProfile | 15000 |
| screen:project | screenProject | 30000 |

**Query client** (`queryClient.js`): `isFresh(key, ttlMs)`, `loadQuery` with **in-flight dedupe** (returns same promise if loading), `invalidate(keyOrPrefix)` prefix-matches keys.

**Default fallback TTL**: 15000 ms (`DEFAULT_TTL_MS`).

Analytics screen key is period-scoped: `screen:analytics:{S.analyticsPeriod}` (`dataActions.js` `_screenQueryKey`).

---

### Layer 5: Insight cache (`insightData.js` + `insightConfig.js`)

In-memory on `S.insightCache`; `CACHE_MS` = **30000** (`InsightConfig.CACHE_MS`).

---

### Layer 6: `MiniAppStore.screenData` (parallel to QueryClient)

`/opt/of_bot_main/app/web/static/miniapp/state/store.js` — per-route `{ status, vm, error, updatedAt }`. Not TTL-based; invalidated via `invalidateScreens(routes)`.

---

### `localStorage` / `persistState`

**No active localStorage state persistence.**

```2881:2888:/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js
async function persistStateNow(){
  return;
}

function schedulePersist(delay=250){
  if(!__BOOTSTRAP_DONE) return;
  clearTimeout(__persistTimer);
  __persistTimer=setTimeout(()=>{ persistStateNow(); }, delay);
}
```

`buildPersistableState()` exists (line 919) but is **not called** by `persistStateNow`. Only `localStorage` use in repo: `miniapp_perf=1` flag in `services/perf.js`.

`beforeunload` in `init.js` calls `persistStateNow()` (no-op).

---

## Invalidation Paths (code-cited)

### Server — snapshot + screen VM (on successful miniapp writes)

```227:352:/opt/of_bot_main/app/web/snapshot_cache.py
def store_snapshot(response):
    ...
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.path.startswith("/api/miniapp/"):
        if response.status_code < 400:
            invalidate_snapshots_async(reason=f"write:{request.path}")
```

`invalidate_snapshots_async`:
1. `screen_view_cache.invalidate_for_write_path(path)` — route mapping in `screen_view_cache.py` lines 62–73
2. `invalidate_snapshots_by_prefixes(_prefixes_for_write_path(path), scope=scope)` — prefix map lines 251–295
3. If no files removed but cache non-empty → `clear_snapshots()` (full wipe)
4. If path contains `/payroll` → `clear_payroll_file_cache()`
5. `_spawn_warm(..., delay=0.25)` re-warm

**Write-path → snapshot prefix examples**:
- `/income` → income, bootstrap, screens/stats|analytics|salary, team-dashboard, goals, leaderboard
- `/payroll` → payroll/*, screens/salary|analytics
- `/team|/goal` → bootstrap, screens/stats, team-dashboard, kpi-goals

### Client — `MiniAppQueryClient.invalidate`

| Trigger | Keys invalidated |
|---------|------------------|
| `invalidateIncomeDependents()` (`NotificationsRuntime.js`) | income, payroll, teams, goals, screen:stats/salary/income/profile, screen:analytics:{period} |
| Income delete (`refreshAfterIncomeDelete`) | above + notifications domain reload |
| Live poll (requisites stale) | requisites |
| Live poll (shifts stale) | shifts |
| Live poll (income changed, operator) | screen:income, screen:stats |
| `loadScreenData(..., force:true)` | specific screen key |
| `scheduleScreenRetry` (router) | screen key + force reload |
| `AdminAnalyticsView` period change | screen:analytics:{period} |

### Client — `MiniAppStore.invalidateScreens`

`AdminAnalyticsView.js` lines 1296, 1309 — clears store VM for `analytics` (separate from QueryClient).

### Client — `invalidateInsightCache`

`insightData.js` — clears `S.insightCache` by section prefix.

---

## TASK K — Background Processes

**No cron jobs, APScheduler, Celery, or `.timer` units found in repo.**

### Long-running services (systemd)

| Unit | Command | Restart |
|------|---------|---------|
| `systemd/of_web.service` | `python main_web.py` | `RestartSec=5` |
| `systemd/of_bot.service` | `python main_bot.py` | `RestartSec=5` |

Flask: `threaded=True` (`main_web.py` line 20).

### Daemon threads (server)

| Thread | Trigger | Delay / interval |
|--------|---------|------------------|
| `snapshot-warm-{reason}` | stale hit, write invalidate, startup | debounce **2s**; invalidate warm **0.25s**; startup **3s** (env) |
| `payroll-cache-warm` | Flask import, `/payroll/summary` stale serve | **4s** default; **0.1s** on stale summary |

### Telegram bot (`/opt/of_bot_main/app/bot/app.py`)

- **`app.run_polling(drop_pending_updates=True)`** — continuous long-poll (no interval constant in code).
- Handlers: `/start`, `/myid`, `/app`, `/weblogin`, `/viewas`, broadcast `ConversationHandler`, browser-login button regex, view-as callback, `unknown_msg` for other text.

### Client polling — `NotificationsRuntime.startLivePolling`

Started **3s** after bootstrap (`init.js` line 167).

| Interval | Value | What |
|----------|-------|------|
| Base tick | **5000 ms** (`setInterval`) | all poll logic |
| `INSIGHT_REFRESH_MS` | **60000** | visible insight banners |
| `MODELS_REFRESH_MS` | **60000** | `loadModelsOnly` on income/project |
| `REQUISITES_REFRESH_MS` | **60000** | requisites + invalidate if stale |
| `WORK_DATA_REFRESH_MS` | **20000** | shifts + kpi goals |
| `INCOME_REFRESH_MS` | **15000** | `loadIncomeHistoryDomain` |
| Guard | `__livePollInFlight` | skip tick if prior still running |

Other client timers: bootstrap timeout **12000 ms**, auth **15000 ms**, `schedulePersist` debounce **250 ms** (no-op), router retry **500/1200/2500 ms**, route load timeout income **8000**, screens **20000**, salary **90000**.

### OCR sidecar (`scripts/ocr_wake_proxy.py`)

HTTP proxy on **5017**; wakes `of_ocr_paddle.service` via systemctl. `OCR_WAKE_SECONDS` default **1800** (30 min); backend health poll **1s** up to `OCR_START_TIMEOUT` **60s**. Not started by Flask — external script.

### Smoke / audit scripts (manual, not scheduled)

- `/opt/of_bot_main/AI_BOOK/scripts/staging_smoke.py`
- `/opt/of_bot_main/AI_BOOK/scripts/smoke_teams_payroll_goals.py`
- `/opt/of_bot_main/AI_BOOK/scripts/run_smoke_teams_payroll_goals.sh`

All set `TG_AGG_DISABLE_BACKGROUND_WORKER=1` (env referenced in tests/smoke only; **no worker implementation found in this repo**).

### Note: `AppBackground.js`

Visual scroll/gradient engine only — **not** a data/ job background worker.

---

## TASK 14 — Race Conditions (code-evidence only)

### 1. Parallel bootstrap + first route + prefetch

`initApp` (`init.js`):
- Fires `MiniAppPageController.go("stats", { awaitLoad: false })` **without awaiting**
- Awaits `loadCriticalBootstrap()` (12s race timeout)
- Then `hydrateNonCriticalDomains()` → `prefetchScreenRoutes()` → parallel `loadScreenData` for profile/income/salary/analytics/project

**Same routes can load concurrently** from router (stats screen) + prefetch + bootstrap seeding.

### 2. `__criticalBootstrapPromise` cleared while waiters exist

```1771:1795:/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js
async function loadCriticalBootstrap(){
  if(S.__criticalBootstrapPromise) return S.__criticalBootstrapPromise;
  S.__criticalBootstrapPromise = (async ()=>{
    ...
  })().finally(()=>{
    S.__criticalBootstrapPromise = null;
  });
```

`loadPeopleDomain` / `loadTeamsDomain` await this promise (1200 ms timeout) — after `finally`, concurrent callers may **re-enter full bootstrap** while prefetch/router loads are in flight.

### 3. Router critical + lazy parallel jobs

```262:273:/opt/of_bot_main/app/web/static/miniapp/router.js
const criticalPromise = Promise.all(normalizeJobs(jobs));
...
criticalPromise.then(() => {
  ...
  const lazyPromise = Promise.all(normalizeJobs(lazyJobs));
```

For admin on income/profile/analytics: `ensureScreenLoaded` (screen VM) runs in **critical**; `loadIncomeHistoryDomain` in **lazy** — two paths into income data (Zone B screen vs Zone A `INCOME_HISTORY`) concurrently.

### 4. Dual write legacy + VM on screen apply

```1109:1147:/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js
function applyScreenPayload(route, payload){
  ...
  if(page === "stats"){
    S.teamDashboard = payload.teams;
    window.MiniAppStore?.bindDomains?.({ teams: payload.teams });
    window.MiniAppQueryClient?.setQueryData?.("teams", payload.teams);
  ...
  if(page === "income"){
    ...
    window.MiniAppQueryClient?.setQueryData?.("people", nextPeople);
    ...
    applyIncomeSummaryPayload(payload, { skipRecalc: !S.isAdmin });
```

`_storeScreenPayload` also calls `MiniAppStore.setScreenData` — **three stores** updated: legacy `S`/`INCOME_HISTORY`, `MiniAppStore.screenData`, `MiniAppQueryClient`.

### 5. Admin income submit: optimistic legacy + async reload

```1107:1119:/opt/of_bot_main/app/web/static/miniapp/views/operator/OperatorIncomeView.js
    if(d.entry && typeof mapIncomeEntryFromApi === "function"){
      if(S.isAdmin){
        ...
        INCOME_HISTORY.unshift(row);
      }
    }
    ...
    Promise.resolve(typeof loadIncomeHistoryDomain === "function" ? loadIncomeHistoryDomain(true) : loadIncomeHistory()).catch(()=>null);
```

Optimistic `INCOME_HISTORY` mutation races with screen VM and polling refresh.

### 6. Live poll + forced screen reload overlap

Poll tick (every 5s) may call `loadIncomeHistoryDomain(false)` while router/`loadScreenData(..., force:true)` runs — both mutate `INCOME_HISTORY` / invalidate screen keys. Guard `__livePollInFlight` only serializes **ticks**, not cross-caller overlap with route loads.

### 7. `loadQuery` force breaks in-flight

```75:77:/opt/of_bot_main/app/web/static/miniapp/state/queryClient.js
    if(entry.inFlight && options.force) {
      entry.inFlight = null;
    }
```

Force invalidates dedupe; two loaders can complete out of order; last writer wins on `entry.data`.

### 8. Parallel refresh after income delete

```161:167:/opt/of_bot_main/app/web/static/miniapp/components/NotificationsRuntime.js
  await Promise.all([
    Promise.resolve(loadIncomeHistoryDomain?.(true)).catch(()=>null),
    Promise.resolve(loadPeopleDomain?.(true)).catch(()=>null),
    ...
    Promise.resolve(refreshSalaryScreen?.({ force: true })).catch(()=>null),
    Promise.resolve(loadTeamDashboard?.(true)).catch(()=>null),
  ]);
```

Multiple forced domain/screen loads with no ordering guarantee.

---

## TASK 16 — Duplicated Logic (partial, code-evidence)

### 1. Payroll period + calc — two Python implementations

**Canonical**: `/opt/of_bot_main/app/services/payroll_service.py` — `payroll_period_for`, `operator_period_calc`, `model_period_calc`

**Duplicate**: `/opt/of_bot_main/app/web/api_miniapp_legacy.py` — `_payroll_period_for`, `_operator_period_calc`, `_model_period_calc` (lines 210–355+)

Legacy calcs still wired in legacy route decorators (e.g. `list_operator_payroll` lines 1746–1756) and smoke tests import `api_miniapp_legacy`. **Live Flask blueprint** uses `payroll_routes.py` → `payroll_service.py`.

### 2. Team progress — server payload vs client recompute

**Server path**: `applyTeamProgressPayload` sets `TEAM_TOTAL`, `TEAM_DAILY`, etc. from API.

**Client fallback**: `recalcTeamStats()` recomputes from `INCOME_HISTORY` when no VM:

```196:197:/opt/of_bot_main/app/web/static/miniapp/core/appData.js
function recalcTeamStats() {
  if(window.MiniAppStore?.getScreenVm?.("stats")?.team_progress) return;
```

Both called after bootstrap/income loads — same metrics can be derived two ways.

### 3. Teams loading — wrapper vs direct

`loadTeamsDomain` wraps `loadTeamDashboard`; `StatsView.js` still calls `loadTeamDashboard` directly in several refresh paths (grep shows dual call sites with `typeof loadTeamsDomain === "function" ? ... : loadTeamDashboard(...)`).

### 4. Income data zones — parallel loaders by design

Documented zones A (legacy `INCOME_HISTORY`) vs B (screen VM) in `dataActions.js` lines 1294–1298. Operator views read VM; admin analytics reads legacy — **same API data, two client representations**, refreshed by different loaders.

### 5. Requisites VM sync — dual write on change

`syncIncomeVmRequisites` writes both `MiniAppStore.setScreenData("income")` and `MiniAppQueryClient.setQueryData("screen:income")` (`appData.js` 488–489) after `PAYMENT_REQUISITES` mutation.

### 6. `buildRequisitesTreeClient` (client)

Client tree builder in `appData.js` when server doesn't send `tree` — fallback path in `applyScreenPayload` income branch (lines 1152–1155).

---

## Quick Reference — Cache Stack Diagram

```
Browser
  MiniAppQueryClient (TTL, in-flight dedupe)
  MiniAppStore.screenData + domains
  S / INCOME_HISTORY / globals
  S.insightCache (30s)
       ↓ HTTP GET
Flask before_request → snapshot_cache (disk JSON, 30s fresh / 300s stale)
       ↓
Route handler → screen_view_cache (memory, 30s) in miniapp_view_models
              → payroll_routes memory+file (900s)
       ↓
PostgreSQL
```

---

## Files Index (absolute paths)

| Topic | Path |
|-------|------|
| Snapshot cache | `/opt/of_bot_main/app/web/snapshot_cache.py` |
| Screen VM cache | `/opt/of_bot_main/app/services/screen_view_cache.py` |
| VM builders | `/opt/of_bot_main/app/services/miniapp_view_models.py` |
| Payroll cache | `/opt/of_bot_main/app/web/routes/payroll_routes.py` |
| Domain TTL | `/opt/of_bot_main/app/web/static/miniapp/state/domainRegistry.js` |
| Query client | `/opt/of_bot_main/app/web/static/miniapp/state/queryClient.js` |
| Bootstrap/loaders | `/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js` |
| Live polling | `/opt/of_bot_main/app/web/static/miniapp/components/NotificationsRuntime.js` |
| Init/schedules | `/opt/of_bot_main/app/web/static/miniapp/bootstrap/init.js` |
| Router parallel loads | `/opt/of_bot_main/app/web/static/miniapp/router.js` |
| Flask wiring | `/opt/of_bot_main/app/web/web.py` |
| Bot | `/opt/of_bot_main/app/bot/app.py` |
| Legacy payroll dup | `/opt/of_bot_main/app/web/api_miniapp_legacy.py` |
| Canonical payroll | `/opt/of_bot_main/app/services/payroll_service.py` |

[REDACTED]
