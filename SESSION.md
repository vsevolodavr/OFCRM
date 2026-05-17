# SESSION LOG

## Current Scope
- Active workstream: `team refactor`, staging/main divergence management, owner/teamlead/team/operator model, and safe migration path from old main to refactored copy.
- This file intentionally keeps only the latest relevant context. Older unrelated records were removed.

## Server Topology
- Production main: `/opt/of_bot_main`
  - old architecture
  - live users
  - cannot be freely reworked
- Staging/refactor: `/opt/OFBOT`
  - new architecture
  - safe area for structural changes and feature work

## Access
- SSH alias configured locally: `ofbot-root`
- Private key: `C:\Users\urdal\.ssh\codex_ofbot_ed25519`
- Public key added to: `/root/.ssh/authorized_keys`
- Preferred connect command:
  - `ssh ofbot-root`

## Architecture State

### `/opt/of_bot_main` and old production line
- Backend mostly old monolith:
  - `app/web/api_miniapp.py`
  - frontend still largely `templates/miniapp.html`
- Limited service extraction exists, but main runtime is still old-flow oriented.
- Used for real operators and current business flow.

### `/opt/OFBOT` and refactor line
- Backend split by layers:
  - `app/web/routes/*`
  - `app/services/*`
  - `app/repositories/*`
  - compatibility layer in `app/web/api_miniapp_legacy.py`
- Frontend split into:
  - `app/web/static/miniapp/api/*`
  - `state/*`
  - `views/*`
  - `services/*`
- This is the source line for future structural evolution.

## Local Workspace Meaning
- Local workspace should be treated as `C:\Users\urdal\Documents\OFBOT` after rename.
- Current physical path may still temporarily be `C:\Users\urdal\Documents\of_bot_main`, but this is only a naming mismatch during transition.
- It contains the newer refactor-style architecture and should be treated as the local refactor working copy.
- Do not assume local folder name equals server production architecture.

## Team Refactor Progress

### Done
1. Staging copy strategy decided and used:
   - production continues serving users
   - refactor evolves separately in staging
2. Core architecture refactor completed on refactor line:
   - route split
   - service layer
   - repository layer
   - frontend split
3. Owner/team/teamlead/operator direction introduced in refactor line.
4. Deleted/deactivated operators archive added in staging:
   - archive list
   - payouts entrypoint
   - operator journal access
   - `УВОЛЕН` markers in team-related payload/UI
5. Team-goal zero/fallback bug fixed:
   - production old frontend fix in `/opt/of_bot_main/templates/miniapp.html`
   - same logical fix mirrored to refactor frontend
6. Team-goal progress backend logic fixed:
   - removed wrong `created_at >= goal_created_at` restriction
   - applied in production main backend
   - mirrored to local refactor backend/service/repository layers
7. Owner/teamlead/operator team domain stabilized on staging `/opt/OFBOT`:
   - backend scope is the source of truth for owner/teamlead/operator role
   - owner allow-list is backend-only: `8325953717`, `8308807528`
   - `1918341417` is no longer owner and resolves to `teamlead`
   - teamlead assignment moved from operator membership to `miniapp_teams.payload_json.teamlead_user_id`
   - operators can no longer become active teamleaders inside `miniapp_team_members`
   - old active `role='teamlead'` member rows were cleaned on staging DB
   - agency-goal fix now stores history snapshot with standard/alt/KPI fields
   - active agency-goal card no longer keeps stale totals after goal finish
   - operator self-view can reuse team dashboard goal target as fallback
   - Telegram Aggregator button is visible only to `8325953717`
8. Technical validation after the latest team-domain batch completed on staging:
   - targeted `unittest` passed on local and server
   - `compileall` passed on local and server
   - staging smoke `scripts/staging_smoke.py` passed `7/7`
   - `ofbot_web` restarted successfully and is active

### Partially Done
1. Manual visual/Telegram validation of the finalized team domain on staging:
   - owner must assign real teamleads to the current teams through the updated UI
   - real Telegram WebView/cache behavior still needs confirmation
   - remaining small UI/text regressions should be fixed from manual feedback
2. Wider audit of non-team Mini App domains against the new scope/architecture:
   - operators
   - models
   - income
   - notifications
   - shifts
   - payroll
   - goals

### Not Done
1. Full migration of production main to refactored architecture.
2. Final decision and execution of migration path:
   - move production toward refactor
   - or transplant selected new modules/features from refactor into production in batches
3. Remaining product features from stage 4 / feature roadmap are not fully complete.

## Recommended Direction
- Treat `/opt/OFBOT` as architectural source of truth.
- Treat `/opt/of_bot_main` as business-critical legacy runtime.
- Do not try to “upgrade production in place” by ad hoc edits forever.
- Best path:
  1. stabilize owner/team flows in refactor line,
  2. validate with staging users,
  3. define migration map from old main data/contracts to refactor runtime,
  4. then either switch production to refactor line or transplant only bounded features with explicit compatibility shims.

## Recent Important Fixes
- Production `/opt/of_bot_main/templates/miniapp.html`:
  - removed false fallback from team goal period total to old earned values
- Production `/opt/of_bot_main/app/web/api_miniapp.py`:
  - team goal progress now counts approved income by goal date range, not by goal creation timestamp
- Local refactor copy:
  - same rule aligned in `goal_service`, repositories, and `api_miniapp_legacy.py`
- Latest staging `/opt/OFBOT` batch:
  - teamlead is now an admin/teamlead user, not an operator member
  - owner team forms now assign `teamlead_user_id`
  - agency goal history keeps `standard_amount`, `alt_amount`, `kpi_count`
  - active agency goal resets correctly after fix/finish
  - stale operator-teamlead rows were normalized to operator
- 2026-05-17 cleanup/architecture pass on local `C:\Users\urdal\Documents\OFBOT` and staging `/opt/OFBOT`:
  - active Mini App JS text was repaired again; mojibake scan is clean for both active static trees
  - operator "Цели" now loads `team-dashboard` during boot, so operator self-view uses the same team goal/member target source as owner/teamlead views
  - operator payroll no longer uses old base/bonus percent logic in UI/client calculations
  - payroll backend calculation is now driven by per-model operator payout settings; old DB columns are filled only for compatibility with existing payout table shape
  - old frontend base/bonus edit sheets and local fake add-to-team salary helpers were removed
  - local workspace cleanup removed architecture review packages, zip artifacts, pycache and temporary Codex backups while keeping AI context files
  - staging `/opt/OFBOT` was redeployed and restarted; production `/opt/of_bot_main` was not touched
  - validation: local JS syntax OK, local `test_team_service`/`test_goal_service` OK, server venv compile OK, server targeted tests OK after syncing tests, `/miniapp` 200 and protected API 401

## Next Likely Task
- Run manual staging checks for the finalized owner/teamlead/operator flow and clean up any UI regressions.
- Then audit the remaining Mini App domains against the new scope/role/team architecture.
- After that, decide the production migration path:
  - feature-by-feature backport
  - or controlled production cutover to refactored runtime
