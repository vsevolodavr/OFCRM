#!/usr/bin/env bash
# Run the test suite against the TEST database (ofbot_test) from /etc/ofbot/test.env.
#   scripts/ofcrm_test.sh                 # all tests, including DB integration tests
#   scripts/ofcrm_test.sh tests/test_x.py -k name
# Integration tests write to ofbot_test; refresh it with scripts/ofcrm_test_db_refresh.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
set -a; . /etc/ofbot/test.env; set +a
export RUN_INTEGRATION_TESTS="${RUN_INTEGRATION_TESTS:-1}"
cd "$ROOT"
exec /opt/of_bot_main/venv/bin/python -m pytest -q -p no:cacheprovider "${@:-tests}"
