#!/usr/bin/env bash
# Compare what the API returns on the reference code (default: main, i.e. production)
# and on the code in this tree, for every active user, on the same test database.
#
#   scripts/ofcrm_compare.sh            # main vs this tree
#   scripts/ofcrm_compare.sh <git-ref>  # any commit/branch vs this tree
#
# Each snapshot runs in its own systemd scope with a private /tmp, so caches never mix
# with production or between the two runs. Output: list of differing responses and
# the full diff in /var/lib/ofcrm-test/snapshots/<stamp>/diff.txt.
# Differences you did not intend to make = a regression to look at before deploy.
set -euo pipefail

REF="${1:-main}"
DEV_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_ROOT=/var/lib/ofcrm-test/base
OUT=/var/lib/ofcrm-test/snapshots/$(date +%Y%m%d_%H%M%S)
PY=/opt/of_bot_main/venv/bin/python3

git -C "$DEV_ROOT" rev-parse --verify --quiet "$REF^{commit}" >/dev/null || { echo "unknown ref: $REF" >&2; exit 1; }
if [ -d "$BASE_ROOT" ]; then
  git -C "$BASE_ROOT" checkout -q --detach "$REF"
else
  git -C "$DEV_ROOT" worktree add -q --detach "$BASE_ROOT" "$REF"
fi
# The snapshot script itself always comes from this tree, so old refs can be compared too.
mkdir -p "$BASE_ROOT/scripts" "$OUT"
cp "$DEV_ROOT/scripts/ofcrm_snapshot.py" "$BASE_ROOT/scripts/ofcrm_snapshot.py"

snap() {  # $1 = code root, $2 = output dir
  systemd-run --quiet --pipe --wait --collect \
    -p PrivateTmp=yes -p EnvironmentFile=/etc/ofbot/test.env \
    -p WorkingDirectory="$1" \
    -E PAYROLL_CACHE_DIR=/tmp/payroll_cache -E MINIAPP_SNAPSHOT_CACHE_DIR=/tmp/snapshot_cache \
    -E PYTHONDONTWRITEBYTECODE=1 \
    "$PY" "$1/scripts/ofcrm_snapshot.py" "$2" 2>&1 | grep -E '^ofcrm_snapshot' || true
}

echo "reference: $REF ($(git -C "$BASE_ROOT" rev-parse --short HEAD))"
snap "$BASE_ROOT" "$OUT/base"
git -C "$BASE_ROOT" checkout -q -- scripts/ofcrm_snapshot.py 2>/dev/null || rm -f "$BASE_ROOT/scripts/ofcrm_snapshot.py"
echo "this tree: $(git -C "$DEV_ROOT" rev-parse --abbrev-ref HEAD) ($(git -C "$DEV_ROOT" rev-parse --short HEAD)$(git -C "$DEV_ROOT" diff --quiet || echo ', with uncommitted changes'))"
snap "$DEV_ROOT" "$OUT/dev"

diff -r "$OUT/base" "$OUT/dev" > "$OUT/diff.txt" || true
changed=$(diff -rq "$OUT/base" "$OUT/dev" | wc -l || true)
total=$(find "$OUT/base" -name '*.json' | wc -l)
if [ "$changed" -eq 0 ]; then
  echo "RESULT: identical ($total responses)"
else
  echo "RESULT: $changed of $total responses differ. By endpoint:"
  diff -rq "$OUT/base" "$OUT/dev" | grep -oE '/[^/]+\.json' | sort | uniq -c | sort -rn | head -30
  echo "full diff: $OUT/diff.txt"
fi
