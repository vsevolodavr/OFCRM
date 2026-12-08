"""Refuse to run tests against the production database.

Imported from tests/__init__.py (unittest) and tests/conftest.py (pytest) before any
app module, so it runs before app/config.py calls load_dotenv().

Rules:
  * DATABASE_URL may point only to a database whose name ends with "_test".
  * If DATABASE_URL is not set, it is set to an unreachable placeholder. load_dotenv()
    never overrides an existing variable, so the production .env cannot leak in, and
    any test that touches the DB without a test database fails loudly instead.

Run tests with scripts/ofcrm_test.sh, which loads /etc/ofbot/test.env.
"""

from __future__ import annotations

import os
from urllib.parse import urlparse

BLOCKED_PLACEHOLDER = "postgresql://no-test-db@127.0.0.1:1/no_test_database_configured_test"


def enforce() -> None:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        os.environ["DATABASE_URL"] = BLOCKED_PLACEHOLDER
        return
    db_name = urlparse(url).path.lstrip("/")
    if not db_name.endswith("_test"):
        raise SystemExit(
            f"Refusing to run tests: DATABASE_URL points to '{db_name}', not a *_test database. "
            "Use scripts/ofcrm_test.sh."
        )


enforce()
