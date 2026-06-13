# Remaining Legacy VM Migration

## Scope

Stage 2 starts after the operator VM flow is stable. The operator screens now have a self-contained first render path, so the remaining work should avoid touching that hot path unless a shared helper is being generalized.

## Migration Order

1. Admin/owner analytics:
   - Move operator/model analytics from `INCOME_HISTORY` scans to `/screens/analytics` aggregates.
   - Keep large entry lists behind explicit detail endpoints, not first paint.

2. Day detail sheets:
   - Replace client filtering over `INCOME_HISTORY` with backend day/team/operator detail endpoints.
   - Return normalized entries already grouped by model/type/subtype.

3. Project people cards:
   - Expand `/screens/project` with all operator/model card metrics currently read through `OPS` and `MODELS`.
   - Keep project UI rendering from `projectVm.people`.

4. Expenses:
   - Add an expenses/domain VM with period totals, list summaries, and filters.
   - Keep expense details paginated or route-specific, not part of global bootstrap.

5. Payroll names/avatars:
   - Include display identity in payroll VM rows.
   - Stop requiring `OPS` hydration just to render payroll sheets.

## Guardrails

- Do not reintroduce operator first-render dependencies on `OPS`, `MODELS`, `INCOME_HISTORY`, or `S.teamDashboardLoaded`.
- Screen readiness should validate the fields each screen actually renders.
- Legacy hydration may remain temporarily for old admin blocks, but migrated views should read their VM directly.
- Large historical datasets should move to detail endpoints or paginated queries instead of first paint payloads.
