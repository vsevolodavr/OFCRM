#!/usr/bin/env bash
# Deploy a committed branch to PRODUCTION (/opt/of_bot_main, branch main).
#
#   scripts/deploy.sh            # deploy branch "dev" (fast-forward only)
#   scripts/deploy.sh <ref>      # deploy another branch/commit that builds on main
#   scripts/deploy.sh --dry-run  # show what would be deployed and restarted
#   scripts/deploy.sh --rollback # return production to the commit before the last deploy
#
# Steps: check production tree is clean -> fast-forward main to <ref> -> run DB
# migrations -> restart only the services whose code changed -> health check ->
# on failure roll back automatically -> push main to GitHub.
set -euo pipefail

PROD=/opt/of_bot_main
PY=$PROD/venv/bin/python3
LOG=/var/log/ofcrm-deploy.log
STATE=/var/lib/ofcrm-deploy
WEB=of_web_main.service
BOT=of_bot_main.service
HEALTH=http://127.0.0.1:5001

mkdir -p "$STATE"
log() { echo "$(date '+%F %T') $*" | tee -a "$LOG"; }
die() { log "ABORT: $*"; exit 1; }
git_p() { git -C "$PROD" "$@"; }

DRY=0; ROLLBACK=0; REF=dev
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;;
    --rollback) ROLLBACK=1 ;;
    -*) die "unknown option $a" ;;
    *) REF="$a" ;;
  esac
done

[ "$(git_p rev-parse --abbrev-ref HEAD)" = main ] || die "production is not on branch main"
if [ -n "$(git_p status --porcelain)" ]; then
  git_p status --short | head -20
  die "production tree has uncommitted changes (someone edited $PROD directly). Commit or move them first."
fi

OLD=$(git_p rev-parse HEAD)
if [ "$ROLLBACK" = 1 ]; then
  [ -s "$STATE/previous" ] || die "no previous deploy recorded"
  NEW=$(cat "$STATE/previous")
  log "ROLLBACK requested: $(git_p rev-parse --short "$OLD") -> $(git_p rev-parse --short "$NEW")"
else
  NEW=$(git_p rev-parse --verify --quiet "$REF^{commit}") || die "unknown ref $REF"
  [ "$NEW" != "$OLD" ] || { echo "nothing to deploy: main is already at ${OLD:0:7}"; exit 0; }
  git_p merge-base --is-ancestor "$OLD" "$NEW" || die "$REF does not build on current main (rebase it on main first)"
  # Owner's rule: no long dash (U+2014) in texts people see in the app. Comments are fine.
  DASH=$(git_p grep -n -I -F "—" "$NEW" -- 'app/web/static/miniapp/*.js' 'app/web/static/miniapp/*.css' 'templates/*.html' \
    | grep -vE '^[^:]+:[^:]+:[0-9]+:[[:space:]]*(//|/?\*)' || true)
  [ -z "$DASH" ] || { echo "$DASH" | cut -d: -f2- | cut -c1-160; die "long dash in app texts: replace it with ':' or '-'"; }
fi

CHANGED=$(git_p diff --name-only "$OLD" "$NEW")
need_web=0; need_bot=0; need_pip=0
while IFS= read -r f; do
  case "$f" in
    requirements*.txt) need_pip=1 ;;
    app/web/static/*) ;;                                  # served by Caddy from disk, no restart
    templates/*|main_web.py|app/web/*) need_web=1 ;;
    main_bot.py|app/bot/*|app/plugins/*) need_bot=1 ;;
    app/*.py|app/*/*) need_web=1; need_bot=1 ;;          # services, repositories, db, config
  esac
done <<< "$CHANGED"

echo "deploy: $(git_p rev-parse --short "$OLD") -> $(git_p rev-parse --short "$NEW")"
git_p log --oneline "$OLD..$NEW" 2>/dev/null | sed 's/^/  + /' || true
echo "files changed: $(echo "$CHANGED" | grep -c . || true)"
echo "restart: web=$need_web bot=$need_bot   pip install needed: $need_pip"
[ "$DRY" = 1 ] && exit 0
[ "$need_pip" = 1 ] && die "requirements changed: install them into $PROD/venv first, then re-run"

log "DEPLOY start $(git_p rev-parse --short "$OLD") -> $(git_p rev-parse --short "$NEW") (ref $REF)"
if [ "$ROLLBACK" = 1 ]; then git_p reset -q --hard "$NEW"; else git_p merge -q --ff-only "$NEW"; fi
echo "$OLD" > "$STATE/previous"

rollback() {
  log "FAILED: $1 -> rolling back to $(git_p rev-parse --short "$OLD")"
  git_p reset -q --hard "$OLD"
  echo "$NEW" > "$STATE/failed"
  systemctl restart $WEB $BOT
  sleep 5
  curl -fsS -o /dev/null "$HEALTH/ready" && log "rolled back, production healthy" || log "rolled back, production STILL UNHEALTHY - check journalctl -u $WEB"
  exit 1
}

( cd "$PROD" && env -u DATABASE_URL "$PY" scripts/ofcrm_migrate.py ) >>"$LOG" 2>&1 || rollback "migrations"
log "migrations ok"

if [ "$need_web" = 1 ]; then
  rm -rf /tmp/ofbot_payroll_cache /tmp/ofbot_miniapp_snapshots   # file caches of old code's answers
  systemctl restart $WEB
fi
[ "$need_bot" = 1 ] && systemctl restart $BOT
"$PY" "$PROD/scripts/check_miniapp_assets.py" --fix --quiet >>"$LOG" 2>&1 || true

ok=0
for _ in $(seq 1 20); do
  if curl -fsS -o /dev/null "$HEALTH/health" && curl -fsS -o /dev/null "$HEALTH/ready"; then ok=1; break; fi
  sleep 2
done
[ "$ok" = 1 ] || rollback "web health check"
systemctl is-active -q $BOT || rollback "bot service is not running"
sleep 5
systemctl is-active -q $WEB $BOT || rollback "service stopped after start"

"$PY" "$PROD/scripts/check_miniapp_assets.py" --snapshot --quiet >>"$LOG" 2>&1 || true
log "DEPLOY ok: main at $(git_p rev-parse --short HEAD) (web restarted=$need_web, bot restarted=$need_bot)"

if git_p push -q origin main 2>>"$LOG"; then log "pushed main to GitHub"; else log "WARN: push to GitHub failed (deploy itself is fine)"; fi
