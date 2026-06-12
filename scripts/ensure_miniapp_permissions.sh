#!/usr/bin/env bash
set -euo pipefail

ROOT="/opt/of_bot_main"
OWNER="${MINIAPP_OWNER:-adminuser}"
GROUP="${MINIAPP_GROUP:-adminuser}"
WEB_USER="${MINIAPP_WEB_USER:-root}"
WEB_GROUP="${MINIAPP_WEB_GROUP:-root}"
SNAP="$ROOT/storage/miniapp_snapshots"
SCREEN_STORAGE="$ROOT/storage/miniapp/income_screens"

mkdir -p "$ROOT/storage/logs" "$SNAP" "$SCREEN_STORAGE/tmp" "$SCREEN_STORAGE/final"

chown -R "$OWNER:$GROUP" \
  "$ROOT/app/web/static/miniapp" \
  "$ROOT/templates/miniapp.html" \
  "$ROOT/storage/logs" \
  "$ROOT/scripts/check_miniapp_assets.py" \
  "$ROOT/scripts/ensure_miniapp_permissions.sh" \
  "$ROOT/scripts/install_miniapp_guard.sh" \
  "$ROOT/scripts/miniapp_guard_status.sh"

find "$ROOT/app/web/static/miniapp" -type d -exec chmod 775 {} +
find "$ROOT/app/web/static/miniapp" -type f -exec chmod 664 {} +
chmod 664 "$ROOT/templates/miniapp.html"
chmod 775 "$ROOT/storage/logs"
chmod 775 \
  "$ROOT/scripts/check_miniapp_assets.py" \
  "$ROOT/scripts/ensure_miniapp_permissions.sh" \
  "$ROOT/scripts/install_miniapp_guard.sh" \
  "$ROOT/scripts/miniapp_guard_status.sh"

if [[ -d "$SNAP" ]]; then
  find "$SNAP" -mindepth 1 -maxdepth 1 -type d ! -name latest -exec chown -R "$OWNER:$GROUP" {} +
  if [[ -L "$SNAP/latest" ]]; then
    chown -h "$OWNER:$GROUP" "$SNAP/latest"
  fi
  chmod 775 "$SNAP"
fi

chown -R "$WEB_USER:$WEB_GROUP" "$SCREEN_STORAGE"
find "$SCREEN_STORAGE" -type d -exec chmod 775 {} +
find "$SCREEN_STORAGE" -type f -exec chmod 664 {} +

if command -v setfacl >/dev/null 2>&1; then
  setfacl -R -m "u:${OWNER}:rwX" -m "d:u:${OWNER}:rwX" "$ROOT/app/web/static/miniapp"
  setfacl -m "u:${OWNER}:rwX" -m "d:u:${OWNER}:rwX" "$ROOT/templates"
  setfacl -R -m "u:${OWNER}:rwX" -m "d:u:${OWNER}:rwX" "$SNAP"
fi

echo "miniapp permissions: owner=$OWNER group=$GROUP web_user=$WEB_USER screen_storage=$SCREEN_STORAGE acl=on"
