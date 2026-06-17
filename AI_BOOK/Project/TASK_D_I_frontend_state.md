# TASK D + I — Frontend & State Management

> Источник: reverse-engineering subagent `44d8784f-cfab-489e-95d2-eb797fe7ef65`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

# Miniapp Frontend Reverse Engineering Map

Project root: `/opt/of_bot_main/app/web/static/miniapp`  
Template: `/opt/of_bot_main/templates/miniapp.html`

---

## 1. Script load order (`templates/miniapp.html`)

**External / head**
1. `https://telegram.org/js/telegram-web-app.js`
2. CSS: `styles/app.css`, `app-background.css`, `owner-dashboard.css`

**Body DOM (before scripts)**
- `#app-backdrop`, `#loader`, `#notif-banner`
- Page containers: `#page-dashboard`, `#page-stats`, `#page-income`, `#page-salary`, `#page-project`, `#page-profile`, `#page-wiki`, `#page-analytics`
- `#subpage-layer`, `#nav-back-fab`, `#bnav`, `#overlay`/`#sheet`, `#toast`

**Scripts (strict order, lines 52–109)**

| # | File |
|---|------|
| 1–6 | `state/store.js`, `sessionStore.js`, `uiStore.js`, `domainStore.js`, `queryClient.js`, `domainRegistry.js` |
| 7–11 | `services/telegram.js`, `format.js`, `errors.js`, `perf.js`, `chartLoader.js` |
| 12–22 | `api/client.js`, `screenApi.js`, `authApi.js`, `bootstrapApi.js`, `teamApi.js`, `incomeApi.js`, `expenseApi.js`, `shiftApi.js`, `payrollApi.js`, `goalApi.js`, `notificationApi.js`, `requisiteApi.js`, `kpiSubtypeApi.js` |
| 23 | `router.js` |
| 24–26 | `core/appData.js`, `state/legacyState.js`, `actions/dataActions.js` |
| 27–30 | `backgrounds/AppBackground.js`, `config.js`, `presets/classic.js` (defer), `presets/starsWarp.js` (defer) |
| 31–35 | `components/NotificationsRuntime.js`, `BottomNav.js`, `SubpageNav.js`, `journalFilterSheets.js`, `InsightCarousel.js`, `TeamCardsReorder.js` |
| 36–42 | `insights/*` (7 files) |
| 43–51 | Views: `OwnerDashboardView.js`, `StatsView.js`, `OperatorIncomeView.js`, `AdminPayrollView.js`, `AdminProjectView.js`, `AdminAnalyticsView.js`, `RequisitesAdminView.js`, `ProfileView.js`, `OperatorProfileView.js`, `WikiView.js` |
| 52–53 | `bootstrap/init.js`, `main.js` (empty stub comment only) |

Boot entry: `bootstrap/init.js` → `bootMiniapp()` on `DOMContentLoaded`.

---

## 2. Pages / router / BottomNav

### HTML page IDs

```29:36:/opt/of_bot_main/templates/miniapp.html
<div class="page" id="page-dashboard"></div>
<div class="page" id="page-stats"></div>
<div class="page" id="page-income"></div>
<div class="page" id="page-salary"></div>
<div class="page" id="page-project"></div>
<div class="page" id="page-profile"></div>
<div class="page" id="page-wiki"></div>
<div class="page" id="page-analytics"></div>
```

### Router (`router.js`)

- Default route: `"stats"` (`current = "stats"`)
- **SCREEN_ROUTES** (screen VM + `loadScreenData`/`ensureScreenLoaded`): `stats`, `salary`, `analytics`, `income`, `profile`, `project`
- **Not in SCREEN_ROUTES**: `dashboard`, `wiki` — rendered via `renderCached` only; `dashboard` redirects non-owners to `stats`
- Public API: `MiniAppPageController.go`, `refreshCurrent`, `screenReady`, `loadRoute`
- `MiniAppRouter.go` only updates internal `current` string (legacy shim)
- Route timeouts: salary 90s, income 8s, other SCREEN_ROUTES 20s, default 8s

### BottomNav (`BottomNav.js`)

```4:12:/opt/of_bot_main/app/web/static/miniapp/components/BottomNav.js
const NAV=[
  {id:"dashboard", ownerOnly:true, ...},
  {id:"stats",     ...},
  {id:"income",    ..., opOnly:true},
  {id:"salary",    ..., adminOnly:true},
  {id:"analytics", ..., adminOnly:true},
  {id:"project",   ..., adminOnly:true},
  {id:"profile",   ...},
];
```

Visibility filters:
- `ownerOnly` → `isCurrentOwner()`
- `adminOnly` → `S.isAdmin`
- `opOnly` → hidden when `S.isAdmin`
- `salary` → `canManagePayroll()`
- `analytics` → `canViewAnalytics()`

Nav click → `goPage(p)` → `MiniAppPageController.go(p)`.

**Wiki** is not in `NAV`; reached from profile via `goPage('profile')` back-navigation pattern in `WikiView.js`.

---

## 11. SCREEN MAP

| Page ID | DOM | View file(s) | Render fn | Primary data sources |
|---------|-----|--------------|-----------|---------------------|
| **dashboard** | `#page-dashboard` | `views/owner/OwnerDashboardView.js` | `renderOwnerDashboard()` | Static HTML mock `OWNER_DASHBOARD_HTML`; no API/VM. Guard: `isCurrentOwner()` |
| **stats** | `#page-stats` | `views/shared/StatsView.js` (+ owner sub-views inline) | `renderStats()` → branches: `renderOpGoalPage`, `renderOwnerStatsPageV2`, `renderTeamleadStatsPage`, `renderAdminStats`, `renderOpStats` | **VM**: `MiniAppStore.getScreenVm("stats")` via `loadScreenData("stats")` / `ScreenApi.load("stats")`. Bootstrap seeds stats VM via `applyBootstrapPayload` → `buildStatsScreenVm`. **Legacy**: `S.teamDashboard`, `OPS`, `TEAM_*`, `INCOME_HISTORY` (admin journal/day sheets), `loadTeamDashboard`, `loadTeamRosterEvents`, `loadTeamArchive` |
| **income** | `#page-income` | `views/operator/OperatorIncomeView.js` (admin + operator) | `renderIncome()` → `renderIncomeForm()` | **VM (Zone B)**: `getIncomeRenderContext()` / `getIncomeScreenVm()` from `screen:income` (`loadScreenData("income")`). Operator lists: `entries_recent`, `entries_today`, `people.models`, `shift`, `kpi_subtypes`, `requisites`. **Legacy**: `INCOME_HISTORY` (admin post-submit), `PAYMENT_REQUISITES`, `KPI_SUBTYPES`, `MODELS`, `S.shiftSession`/`S.shiftStart`. Router also calls `loadShiftSession`, `loadPaymentRequisites`, `loadIncomeHistoryDomain` (admin) |
| **salary** | `#page-salary` | `views/admin/AdminPayrollView.js` | `renderSalary()` | **VM**: `getSalaryScreenVm()` from `loadScreenData("salary")`. Fields: `operators`, `models`, payroll totals. **Legacy side-effects**: `applyPayrollSummaryPayload` writes `OPERATOR_PAYROLL`, `MODEL_PAYROLL`, `MY_PAYROLL`, patches `OPS` |
| **project** | `#page-project` | `views/admin/AdminProjectView.js` | `renderProject()` | **VM**: `getProjectScreenVm()` from `loadScreenData("project")` (`people`, `shifts`). **Legacy**: `OPS`, `MODELS`, `SHIFT_SUBMISSIONS`, `SHIFT_ASSIGNMENTS`, `SHIFT_WORKED_DATES`, `SHIFTS`. Router lazy: `loadShiftsDomain`, `loadKpiGoals` |
| **profile** | `#page-profile` | `views/shared/ProfileView.js` (admin); `views/operator/OperatorProfileView.js` (`renderOpProfile`) | `renderProfile()` → admin inline HTML or `renderOpProfile()` | **VM**: `getProfileScreenVm()` from `loadScreenData("profile")`. Admin: `notifications`, `realtime`. Operator: `operator`, `payroll`, `notifications`, `shift`, `operator_stats`. **Legacy**: `S.adminPaymentApprovals`, `S.adminRealtimeStream`, `S.operatorNotifications`, `MY_PAYROLL`, `MY_PAYOUTS`, `SHIFTS`, `PAYMENT_REQUISITES*`. Sub-UI: `RequisitesAdminView.js` via `renderRequisitesAdmin()` |
| **analytics** | `#page-analytics` | `views/admin/AdminAnalyticsView.js` | `renderAnalytics()` → `_paintAnalyticsPage()` | **VM**: `getAnalyticsScreenVm()` from `loadScreenData("analytics")` with key `screen:analytics:{period}`. Uses `vm.totals`, `vm.daily`, `vm.finance`. **Legacy**: `INCOME_HISTORY` + `OPS` for operators/models tabs (`ensureAnalyticsIncomeEntries` → `loadIncomeHistoryDomain`) |
| **wiki** | `#page-wiki` | `views/shared/WikiView.js` | `renderWiki()` | Static `WIKI_TOPICS`, `ONBOARDING_STEPS`; no API |

### Render dispatch (`router.js` → `renderCached`)

```41:57:/opt/of_bot_main/app/web/static/miniapp/router.js
if (page === "dashboard") { ... renderOwnerDashboard(); }
if (page === "stats") global.renderStats();
if (page === "income") global.renderIncome();
if (page === "salary") global.renderSalary();
if (page === "project") global.renderProject();
if (page === "profile") global.renderProfile();
if (page === "analytics") global.renderAnalytics();
if (page === "wiki") global.renderWiki();
```

### Per-route `loadRoute` side loads (`router.js`)

| Route | Critical | Lazy |
|-------|----------|------|
| All SCREEN_ROUTES | `ensureScreenLoaded` / `loadScreenData` | — |
| income (operator) | `loadShiftSession` if shift unknown | — |
| income (admin) | `loadPaymentRequisites(true)` | `loadIncomeHistoryDomain` |
| project | — | `loadShiftsDomain`, `loadKpiGoals` |
| profile (admin) | — | `loadIncomeHistoryDomain`, `loadNotificationsDomain` |
| profile (operator) | — | `loadNotificationsDomain` |
| analytics (operators/models tab) | — | `loadIncomeHistoryDomain` |

---

## 9. STATE MAP

### Layer 1: `S` (legacy global UI/session object)

Defined in `state/legacyState.js`, exposed as `window.S`:

```6:96:/opt/of_bot_main/app/web/static/miniapp/state/legacyState.js
const S = (window.MiniAppStore?.createLegacyState || ((initial) => initial))({
  page:"stats", statsOp:null, statsMode:"month",
  incStep:0, incMod:null, ...
  isAdmin:false,
  analyticsTab:"finance", analyticsPeriod:"month", ...
  adminPaymentApprovals:[], operatorNotifications:[],
  shiftStart:null, shiftSession (via applyIncomeShiftSession), ...
});
window.S = S;
```

Bound into facades: `MiniAppSessionStore.bind(S)`, `MiniAppUiStore.bind(S)`, `MiniAppDomainStore.bind({...})`.

### Layer 2: `MiniAppStore`

```5:105:/opt/of_bot_main/app/web/static/miniapp/state/store.js
state = {
  legacy, session, ui, queries, screenData,
  domains: { income, shifts, payroll, goals, notifications, requisites, people, expenses, teams, bootstrap }
}
```

Screen cache per route: `{ status, vm, error, updatedAt }`.  
API: `setScreenData`, `getScreenVm`, `markScreenLoading`, `invalidateScreens`, `bindDomains`, `createLegacyState`.

### Layer 3: `MiniAppQueryClient`

- TTL default 15s; entries in `MiniAppStore.state.queries`
- `loadQuery(key, loader, { force, ttlMs })` — dedupe + freshness
- `invalidate(prefix)`, `setQueryData`, `getData`, `isFresh`

### Layer 4: `MiniAppDomainRegistry`

```5:22:/opt/of_bot_main/app/web/static/miniapp/state/domainRegistry.js
people (30s), income (15s), teams (20s), goals (30s), shifts (20s),
payroll (30s), insights (30s), notifications (10s), requisites (60s), bootstrap (15s),
screen:stats (30s), screen:salary (30s), screen:analytics (30s),
screen:income (30s), screen:profile (15s), screen:project (30s)
```

Analytics screen key is dynamic: `screen:analytics:{S.analyticsPeriod}` (`_screenQueryKey` in `dataActions.js`).

### Layer 5: Facade stores

| Module | Role |
|--------|------|
| `MiniAppSessionStore` | Mirrors auth fields from `S` → `MiniAppStore.patchSession` |
| `MiniAppUiStore` | Mirrors UI fields (`page`, tabs, filters) → `patchUi` |
| `MiniAppDomainStore` | `bind(domains)` → `MiniAppStore.bindDomains`; `get(name)` |

### Layer 6: `persistState` / hydration

- `buildPersistableState()` — serializes `OPS`, `DB_OPS`, `MODELS`, `EXPENSES`, `INCOME_HISTORY`, `SHIFTS`, subset of `S` UI fields
- `applyLoadedState(data)` — restores globals + UI (defined, not called from runtime boot path)
- `persistStateNow()` — **no-op** (`return;` at line 2881)
- `schedulePersist(delay)` — debounces call to `persistStateNow` after `__BOOTSTRAP_DONE`
- Called from render paths: `OperatorIncomeView`, `OperatorProfileView`, `ProfileView`, `AdminPayrollView`, `AdminProjectView`, `AdminAnalyticsView`
- `beforeunload` in `init.js`: clears `__livePollTimer`, calls `persistStateNow()`

### Boot data flow (`bootstrap/init.js`)

1. `initAuth()` → `applyAuthPayload` → sets `S.isAdmin`, scope, permissions
2. `initApp()` → `MiniAppPageController.go("stats")` immediately
3. `loadCriticalBootstrap()` — `BootstrapApi.load()` or fallback `loadPeopleDomain` + `loadTeamsDomain` + `loadGoalsDomain`
4. `__BOOTSTRAP_DONE = true`
5. `hydrateNonCriticalDomains()` — KPI goals, requisites, notifications, kpi subtypes, expenses (admin), `prefetchScreenRoutes`
6. After 3s: `startLivePolling()`

### Data zones (documented in `dataActions.js`)

- **Zone A**: `INCOME_HISTORY` / `loadIncomeHistoryDomain` — admin analytics, journals, realtime stream
- **Zone B**: screen VMs (`screen:income`, `screen:stats`) — operator income/goals UI
- **Zone C**: `S.adminPaymentApprovals`, profile VM notifications, `NotificationApi` — never reads `INCOME_HISTORY` for approve queue

---

## 5. Legacy globals — definition and primary reads

**Defined in `core/appData.js`:**

| Global | Definition | Written by | Read by |
|--------|------------|------------|---------|
| `OPS`, `DB_OPS`, `DELETED_OPS` | L10–12 | `loadRealData`, bootstrap, `applyScreenPayload("project")`, `applyBootstrapPayload` | Stats, analytics, payroll, project, income, profile, `mapIncomeEntryFromApi` |
| `ADMINS` | L13 const [] | `loadRealData` | People/admin lists |
| `MODELS` | L14 const [] | `replaceModelsFromApi`, screen payloads | Income model picker, project, analytics |
| `EXPENSES` | L15 | expense loaders | Salary expenses tab |
| `TEAM_TOTAL`, `TEAM_GOAL`, `TEAM_PCT`, `TEAM_DAILY`, etc. | L18–30 | `applyTeamProgressPayload`, `recalcTeamStats` | Admin stats, goals |
| `AGENCY_GOAL`, `AGENCY_GOAL_CAN_EDIT` | L31–32 | bootstrap/goals API | Owner stats UI |
| `TEAM_OPERATOR_TARGETS`, `KPI_GOALS`, `KPI_PROGRESS` | L33–35 | goals loaders | Stats goals, project KPI |
| `OPERATOR_PAYROLL`, `MODEL_PAYROLL`, `MY_PAYROLL`, `MY_PAYOUTS` | L36–39 | `applyPayrollSummaryPayload` | Salary (via VM primarily), operator profile fallbacks |
| `SHIFT_SUBMISSIONS`, `SHIFT_ASSIGNMENTS`, `SHIFT_ACTIVE_SESSIONS`, `SHIFT_WORKED_DATES` | L40–43 | `loadShifts` | Admin project shifts grid |
| `INCOME_HISTORY` | L816 `const []` | `loadIncomeHistory`, `applyIncomeSummaryPayload`, admin income submit | Analytics operators/models, admin stats journals, admin realtime (`rebuildAdminRealtimeFromIncome`) |
| `PAYMENT_REQUISITES`, `PAYMENT_REQUISITES_VERSION`, `PAYMENT_REQUISITES_TREE` | L817–819 | `setPaymentRequisites`, income/profile screen payloads | Income wizard, profile requisites admin, operator crypto overlay |
| `KPI_SUBTYPES` | L822 `const []` | `loadKpiSubtypes`, income screen payload | Income KPI steps |
| `SHIFTS` | L914 `{}` | shift loaders, `applyLoadedState` | Operator profile shift calendar template |

**Bound via `MiniAppDomainStore` in `legacyState.js` L100–128** to `MiniAppStore.domains.*`.

---

## 6. VM screens — readiness contracts

API endpoint: `ScreenApi.load(route)` → `GET /api/miniapp/screens/{route}` (+ `period` for analytics).

### stats

- **Ready (admin)**: `entry.vm.ok && entry.vm.teams` (`router.js` L81–83)
- **Ready (operator)**: `entry.vm.operator && entry.vm.operator_progress && entry.vm.income_analytics`
- Bootstrap VM shape (`buildStatsScreenVm`): `{ ok, screen, role, teams, team_progress, team_goal, meta }`
- Operator render uses additionally: `statsVm.operator`, `statsVm.operator_progress`, `statsVm.income_analytics`, `statsVm.team_progress`

### income

- **Ready (admin)**: `vm.ok` (`incomeScreenReady`)
- **Ready (operator)**: `vm.ok && vm.people.models[] && vm.shift`
- Fallback VM: `buildIncomeFallbackVm()` from people domain / `MODELS` + local shift state
- Accessors: `getIncomeScreenVmFull`, `getIncomeScreenVm`, `getIncomeRenderContext`, `readOperatorIncomeVm(field)`

### profile

- **Ready (admin)**: `vm.ok` (notifications sufficient)
- **Ready (operator)**: `vm.ok && vm.operator && vm.payroll && vm.notifications && vm.shift && vm.shift.calendar`
- `applyProfileSummaryPayload` hydrates `S.adminPaymentApprovals`, `S.operatorNotifications`, payroll, shift

### analytics

- **Ready**: `vm.ok && vm.totals && analyticsVmMatchesPeriod(vm, S.analyticsPeriod)`
- Query key includes period; reload via `reloadAnalyticsScreen(force)` invalidates `screen:analytics:{period}`
- Finance tab: `vm.totals`, `vm.daily`, `vm.finance`; operators/models tabs also use `INCOME_HISTORY` + `OPS`

### salary

- **Ready**: `vm.ok && (operators[] || models[] || vm.payroll || meta.payroll_ready)`
- Render reads `getSalaryScreenVm().operators`, `.models`

### project

- **Ready**: `entry.vm.people` (`router.js` L111)
- Render reads `getProjectScreenVm()` + legacy shift globals

### dashboard

- **Not a VM screen** — static mock in `OwnerDashboardView.js`; `hasRouteData("dashboard")` always `true`; no `loadScreenData`

---

## 7. Polling — `NotificationsRuntime.js` (`startLivePolling`)

- Started 3s after boot (`init.js` L167)
- Base interval: **`setInterval(tick, 5000)`** (5s)
- Skips when `document.visibilityState === "hidden"` or `__livePollInFlight`
- Per-tick thresholds (checked inside 5s loop):

| Interval constant | MS | Condition | Action |
|-------------------|-----|-----------|--------|
| (every tick) | 5000 | always (if visible) | `loadNotificationsDomain(false)`; nav badge updates; operator seen-on-open on profile |
| `MODELS_REFRESH_MS` | 60000 | page `income` or `project` | `loadModelsOnly()` |
| `REQUISITES_REFRESH_MS` | 60000 | always | invalidate `requisites` if stale → `loadPaymentRequisites(S.isAdmin)`; repaint income if changed |
| `WORK_DATA_REFRESH_MS` | 20000 | page `income`, `project`, `profile`, or `stats` | invalidate `shifts` if stale → `loadShiftsDomain(false)`; `loadKpiGoals()` |
| `INCOME_REFRESH_MS` | 15000 | always | `loadIncomeHistoryDomain(false)`; on change: admin → `invalidateIncomeDependents` + `refreshIncomeDependentViews`; operator → invalidate `screen:income`/`screen:stats`, reload income screen or `refreshStatsPageSoft` |
| `INSIGHT_REFRESH_MS` | 60000 | visible insight banners on page | `refreshInsightBannersSoft(id)` for income or agency/team/admin banner IDs |
| (every tick on stats) | — | `S.page==="stats"` | `refreshTeamOnlineCounts()` |

Notification diffing: compares JSON of `S.adminPaymentApprovals` / `S.operatorNotifications`; pushes `#notif-banner` on count increase.

---

## Quick reference: screen load pipeline

```1502:1559:/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js
async function loadScreenData(route, opts){
  const key = _screenQueryKey(page);
  // cache check via MiniAppQueryClient
  // ScreenApi.load(page, { period, refresh })
  // _storeScreenPayload → applyScreenPayload + MiniAppStore.setScreenData
}
```

Screen payload application (`applyScreenPayload`) mutates legacy globals per route (stats → teams/progress; income → models/requisites/shift/entries; salary → payroll arrays; profile → notifications; project → OPS/MODELS).

[REDACTED]
