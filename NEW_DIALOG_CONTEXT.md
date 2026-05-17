# New Dialog Context

## 1. Projects

### Production main
- Server path: `/opt/of_bot_main`
- Purpose: live working project used by real operators
- Constraint: do not freely rework; changes must be narrow and safe
- Architecture: old/legacy
  - backend centered on `app/web/api_miniapp.py`
  - frontend centered on `templates/miniapp.html`

### Staging / refactor
- Server path: `/opt/OFBOT`
- Purpose: independent refactor/staging copy for structural changes, testing and future migration
- Architecture: refactored
  - `app/web/routes/*`
  - `app/services/*`
  - `app/repositories/*`
  - split frontend under `app/web/static/miniapp/*`
  - compatibility layer: `app/web/api_miniapp_legacy.py`

### Local working copy
- Target local path: `C:\Users\urdal\Documents\OFBOT`
- If the folder is still temporarily named `C:\Users\urdal\Documents\of_bot_main`, treat that only as a transitional local name.
- Important: local workspace represents the newer refactor-style line, not the literal live production layout.

## 2. Server Access

- SSH alias: `ofbot-root`
- Connect:

```bash
ssh ofbot-root
```

- Private key:
  - `C:\Users\urdal\.ssh\codex_ofbot_ed25519`
- Public key already installed for root on the server.

## 3. What Was Decided

1. Production and staging stay separate while refactor continues.
2. Real users keep using production.
3. Refactor and risky structural changes happen in staging.
4. Team hierarchy target is:

```text
agency/owner
  -> teams
      -> teamleads
      -> operators
```

5. Refactor line should become the architectural base for future evolution.

## 4. Current Architectural Difference

### Old main line
- simpler to patch fast
- harder to maintain
- team goal and UI logic still carry legacy coupling
- many behaviors remain tied to one big backend file and one big template

### Refactor line
- clearer layering
- easier to add domain logic without stuffing more code into one file
- better place to finish owner/team/teamlead product flows
- safer long-term for new features

## 5. Team Refactor Status

### Completed
- staging/refactor environment established
- route/service/repository split completed on refactor line
- split frontend completed on refactor line
- deleted operators archive implemented in staging/refactor line
- production team-goal display bug fixed
- production team-goal backend progress bug fixed
- same goal-progress rule aligned in local refactor code

### In progress / incomplete
- final owner team-management UX
- full team model consolidation around owner/teamlead/operator flows
- final migration strategy from refactor line to production

### Not completed
- full production migration to refactored architecture
- all requested stage-4 product features

## 6. Recent Important Fixes

### Production main
- `templates/miniapp.html` no longer falls back from new goal-period `0` to stale old earned value
- `app/web/api_miniapp.py` no longer filters current goal progress by `goal created_at`

### Refactor/local line
- same goal-progress rule aligned in:
  - `app/services/goal_service.py`
  - `app/repositories/goals_repo.py`
  - `app/repositories/income_repo.py`
  - `app/repositories/shift_repo.py`
  - `app/web/api_miniapp_legacy.py`

## 7. Best Next Decision

Need to decide one of two paths:

### Path A: controlled backport
- keep production runtime old
- port only selected finished features from refactor to production
- good when uptime risk is the priority

### Path B: production cutover to refactor
- finish owner/team flows in `/opt/OFBOT`
- validate with staging users
- migrate production to refactored runtime in a planned switch
- best long-term architecture

Recommended default: finish and stabilize the refactor line first, then move toward cutover, not endless legacy patching.

## 8. What To Touch / What Not To Touch

### Safe to change freely
- `/opt/OFBOT`
- local refactor workspace

### Change only carefully
- `/opt/of_bot_main`

### Never assume
- that local `C:\Users\urdal\Documents\OFBOT` equals server `/opt/of_bot_main`
- that a production fix automatically exists in staging/refactor or vice versa

## 9. If Starting Work In A New Dialog

Start from this:

1. confirm whether task is for:
   - production `/opt/of_bot_main`
   - staging `/opt/OFBOT`
   - or local refactor workspace
2. if production:
   - make backup first
   - keep changes narrow
3. if staging/refactor:
   - follow route/service/repository architecture
4. for team-domain work:
   - prefer implementing in refactor line first
   - then decide whether to backport or cut over
