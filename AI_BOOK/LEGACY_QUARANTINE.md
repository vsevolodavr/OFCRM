# Legacy Quarantine

This document records runtime legacy boundaries after the miniapp architecture refactor.

## Backend

### Allowed legacy touchpoints

Only these modules may import `app.web.api_miniapp_legacy` directly:

- `app/web/api_miniapp_legacy.py` — legacy implementation itself
- `app/services/income_legacy_bridge.py` — isolated bridge for income write flows
- `app/services/runtime_support_service.py` — runtime compatibility helpers

### Route policy

- New code under `app/web/routes/` must not import legacy.
- Income create/cancel/upload/screen/OCR still execute through `income_legacy_bridge` until fully migrated to dedicated services/repos.
- Architecture invariant: `tests/test_architecture_invariants.py`.

### Migration target

Move remaining income side effects from legacy handlers into:

- `app/services/income_service.py` (or dedicated write services)
- `app/repositories/income_repo.py`

After each move, shrink `income_legacy_bridge.py` and keep routes on service/repository APIs only.

## Frontend

### `S` is adapter-only

- `MiniAppStore` + `MiniAppQueryClient` own fetch/cache lifecycle.
- New data loading must go through domain loaders in `actions/dataActions.js`:
  - `loadPeopleDomain`
  - `loadIncomeHistoryDomain`
  - `loadNotificationsDomain`
  - `loadShiftsDomain`
  - `loadGoalsDomain`
  - `loadPayrollDomain`
  - `loadCriticalBootstrap` / `hydrateNonCriticalDomains`
- Legacy globals (`INCOME_HISTORY`, `SHIFT_SUBMISSIONS`, etc.) are populated by adapters inside existing loaders.
- Do not add new product fields directly to `S` except temporary compatibility shims.

### Navigation and refresh

- `MiniAppPageController` is the source of truth for route transitions and refresh.
- `goPage()` in `BottomNav.js` is a compatibility wrapper.
- Live polling and pull-to-refresh must call `MiniAppPageController.refreshCurrent()`.

## Owner dashboard

- `OwnerDashboardView.js` remains a connected mock.
- Route `dashboard` renders mock only; no new backend metrics dependencies in this refactor phase.
