#!/usr/bin/env bash
# Install Mini App asset guard: pre-start check, watchdog, hourly snapshots.
set -euo pipefail

ROOT="/opt/of_bot_main"
PY="$ROOT/venv/bin/python3"
CHECK="$ROOT/scripts/check_miniapp_assets.py"
PERMS="$ROOT/scripts/ensure_miniapp_permissions.sh"

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "missing command: $1" >&2
    exit 1
  }
}

need_cmd systemctl
need_cmd "$PY"

chmod +x "$CHECK" "$PERMS" "$0"
"$PERMS"

# Initial snapshot so restore has prod baseline immediately.
"$PY" "$CHECK" --snapshot --quiet

mkdir -p /etc/systemd/system/of_web_main.service.d
cat > /etc/systemd/system/of_web_main.service.d/miniapp-guard.conf <<EOC
[Service]
ExecStartPre=$PY $CHECK --fix --quiet
EOC

cat > /etc/systemd/system/of_miniapp_assets.service <<EOC
[Unit]
Description=OF Mini App static asset watchdog
After=network.target

[Service]
Type=oneshot
WorkingDirectory=$ROOT
ExecStart=$PY $CHECK --fix --quiet
EOC

cat > /etc/systemd/system/of_miniapp_assets.timer <<EOC
[Unit]
Description=Run Mini App asset watchdog every 15 minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec=15min
AccuracySec=1min
Persistent=true

[Install]
WantedBy=timers.target
EOC

cat > /etc/systemd/system/of_miniapp_snapshot.service <<EOC
[Unit]
Description=OF Mini App prod snapshot (referenced static files)
After=network.target

[Service]
Type=oneshot
WorkingDirectory=$ROOT
ExecStart=$PY $CHECK --snapshot --quiet
EOC

cat > /etc/systemd/system/of_miniapp_snapshot.timer <<EOC
[Unit]
Description=Snapshot Mini App static files every hour

[Timer]
OnBootSec=5min
OnCalendar=hourly
AccuracySec=5min
Persistent=true

[Install]
WantedBy=timers.target
EOC

cat > /etc/systemd/system/of_miniapp_drift.service <<EOC
[Unit]
Description=OF Mini App git drift report
After=network.target

[Service]
Type=oneshot
WorkingDirectory=$ROOT
# Exit 2 when drift exists; systemd treats as success but we log it.
ExecStart=/bin/bash -lc '$PY $CHECK --report-drift --quiet || true'
EOC

cat > /etc/systemd/system/of_miniapp_drift.timer <<EOC
[Unit]
Description=Log Mini App git drift daily

[Timer]
OnBootSec=10min
OnCalendar=*-*-* 06:00:00
AccuracySec=30min
Persistent=true

[Install]
WantedBy=timers.target
EOC

systemctl daemon-reload
systemctl enable --now of_miniapp_assets.timer
systemctl enable --now of_miniapp_snapshot.timer
systemctl enable --now of_miniapp_drift.timer
systemctl restart of_web_main

echo "Installed miniapp guard:"
systemctl is-active of_web_main
systemctl is-active of_miniapp_assets.timer
systemctl is-active of_miniapp_snapshot.timer
systemctl is-active of_miniapp_drift.timer
