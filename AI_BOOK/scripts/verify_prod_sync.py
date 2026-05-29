#!/usr/bin/env python3
"""Compare row counts between production and staging clone databases."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from app.db.pg import close_pool, pg_fetch

TABLES = (
    "app_users",
    "operators",
    "models",
    "income_entries",
    "admin_notifications",
    "miniapp_operator_payouts",
    "miniapp_expenses",
)

DEFAULT_PROD_URL = "postgresql://ofbot:REMOVED_DB_PASSWORD@localhost:5432/ofbot_db"


def _count(conn_url: str, table: str) -> int:
    prev = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = conn_url
    try:
        row = pg_fetch(f"SELECT count(*) AS n FROM {table}")
        return int(row[0]["n"]) if row else 0
    finally:
        if prev is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = prev
        close_pool()


def main() -> int:
    prod_url = os.environ.get("PROD_DATABASE_URL", DEFAULT_PROD_URL)
    clone_url = os.environ.get(
        "CLONE_DATABASE_URL", os.environ.get("DATABASE_URL", "")
    )
    if not clone_url:
        print("CLONE_DATABASE_URL or DATABASE_URL is required", file=sys.stderr)
        return 2

    mismatches = 0
    print(f"{'table':<28} {'prod':>8} {'clone':>8} {'ok':>4}")
    print("-" * 52)
    for table in TABLES:
        prod_n = _count(prod_url, table)
        clone_n = _count(clone_url, table)
        ok = prod_n == clone_n
        if not ok:
            mismatches += 1
        mark = "yes" if ok else "NO"
        print(f"{table:<28} {prod_n:>8} {clone_n:>8} {mark:>4}")

    if mismatches:
        print(f"\nverify_prod_sync: {mismatches} mismatch(es)", file=sys.stderr)
        return 1

    print("\nverify_prod_sync: all counts match")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
