#!/usr/bin/env python3
"""Apply idempotent DB migrations (app/db/miniapp_migrations.py) under an advisory lock.

Used by:
  * ofcrm-test-web.service (ExecStartPre) for the test instance;
  * scripts/deploy.sh for production.

The lock makes concurrent runs (two services starting at once) wait for each other
instead of running the same DDL twice. Migrations must stay additive and safe to
re-run: CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS, no drops or renames.

Environment comes from the caller (systemd EnvironmentFile or the shell). When no
DATABASE_URL is set, the .env next to the code is loaded (production layout).
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

if not os.getenv("DATABASE_URL"):
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")

import psycopg2  # noqa: E402

# Print every DDL that _try_exec skips (e.g. "must be owner of table"), so it shows in the deploy log.
os.environ.setdefault("MINIAPP_MIGRATION_VERBOSE", "1")

LOCK_KEY = 0x0FC7_0001  # arbitrary constant shared by every OFCRM migration runner


def main() -> int:
    url = os.getenv("DATABASE_URL", "").strip()
    if not url:
        print("ofcrm_migrate: DATABASE_URL is not set", file=sys.stderr)
        return 1
    db_name = urlparse(url).path.lstrip("/")
    started = time.monotonic()

    lock_conn = psycopg2.connect(url, connect_timeout=10)
    lock_conn.autocommit = True
    try:
        with lock_conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_lock(%s)", (LOCK_KEY,))

        from app.db.miniapp_migrations import run_migrations
        from app.db.pg import close_pool

        run_migrations()
        close_pool()
    finally:
        try:
            with lock_conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_unlock(%s)", (LOCK_KEY,))
        finally:
            lock_conn.close()

    print(f"ofcrm_migrate: ok db={db_name} in {time.monotonic() - started:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
