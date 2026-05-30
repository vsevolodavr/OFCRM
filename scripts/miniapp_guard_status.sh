#!/usr/bin/env bash
set -euo pipefail
ROOT="/opt/of_bot_main"
PY="$ROOT/venv/bin/python3"
CHECK="$ROOT/scripts/check_miniapp_assets.py"

echo "=== miniapp asset guard ==="
systemctl is-active of_web_main 2>/dev/null && echo "of_web_main: active" || echo "of_web_main: inactive"
systemctl is-active of_miniapp_assets.timer 2>/dev/null && echo "watchdog timer: active" || echo "watchdog timer: inactive"
systemctl is-active of_miniapp_snapshot.timer 2>/dev/null && echo "snapshot timer: active" || echo "snapshot timer: inactive"
echo
"$PY" "$CHECK" --quiet && echo "assets: OK" || echo "assets: PROBLEM (see log)"
DRIFT=$("$PY" "$CHECK" --report-drift --quiet >/dev/null; echo $?)
if [[ "$DRIFT" == "2" ]]; then
  echo "drift: YES (uncommitted miniapp changes — commit recommended)"
else
  echo "drift: no"
fi
if [[ -L "$ROOT/storage/miniapp_snapshots/latest" ]]; then
  echo "latest snapshot: $(readlink "$ROOT/storage/miniapp_snapshots/latest")"
fi
echo "log: $ROOT/storage/logs/miniapp_assets.log"
