#!/usr/bin/env bash
# Smoke: teams UI API, manual payroll bonus, operator goals, income without team.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
if [[ ! -x "$ROOT/venv/bin/python" ]]; then
  echo "venv not found: $ROOT/venv/bin/python" >&2
  exit 2
fi
exec "$ROOT/venv/bin/python" "$ROOT/AI_BOOK/scripts/smoke_teams_payroll_goals.py" "$@"
