#!/usr/bin/env bash
set -euo pipefail
WAKE_FILE="${OCR_WAKE_UNTIL_FILE:-/var/run/of_ocr_wake_until}"
UNIT="${OCR_SYSTEMD_UNIT:-of_ocr_paddle.service}"
if [ ! -f "$WAKE_FILE" ]; then
  systemctl stop "$UNIT" 2>/dev/null || true
  exit 0
fi
now=$(date +%s)
until_ts=$(tr -d '[:space:]' < "$WAKE_FILE" || echo 0)
if [ "$now" -ge "$until_ts" ]; then
  systemctl stop "$UNIT" 2>/dev/null || true
  rm -f "$WAKE_FILE"
fi
