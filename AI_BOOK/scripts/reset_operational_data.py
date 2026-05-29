"""Reset non-configuration Mini App data for a clean production start.

Keeps users, operators, admins, models, payout settings, team goal settings,
operator goal targets and KPI goal configuration. Deletes operational records:
income, notifications, shifts, payouts, expenses, fixed goal history and
uploaded income screenshots.
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.db.pg import close_pool, pg_conn


TABLES_IN_DELETE_ORDER = [
    "income_entry_events",
    "admin_notifications",
    "shift_sessions",
    "shift_assignments",
    "shift_submissions",
    "miniapp_operator_payouts",
    "miniapp_model_payouts",
    "miniapp_expenses",
    "miniapp_team_goal_history",
    "income_entries",
]


def _existing_tables(conn) -> list[str]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema='public'
              AND table_name = ANY(%s)
            """,
            (TABLES_IN_DELETE_ORDER,),
        )
        found = {row[0] for row in cur.fetchall()}
    return [name for name in TABLES_IN_DELETE_ORDER if name in found]


def _counts(conn, tables: list[str]) -> dict[str, int]:
    out: dict[str, int] = {}
    with conn.cursor() as cur:
        for table in tables:
            cur.execute(f'SELECT COUNT(*) FROM "{table}"')
            out[table] = int(cur.fetchone()[0])
    return out


def _delete_screens(storage_root: Path) -> bool:
    screen_root = storage_root / "income_screens"
    if not screen_root.exists():
        return False
    shutil.rmtree(screen_root)
    (screen_root / "tmp").mkdir(parents=True, exist_ok=True)
    (screen_root / "final").mkdir(parents=True, exist_ok=True)
    return True


def reset_operational_data(delete_screens: bool = False) -> tuple[dict[str, int], dict[str, int], bool]:
    with pg_conn() as conn:
        tables = _existing_tables(conn)
        before = _counts(conn, tables)
        with conn.cursor() as cur:
            for table in tables:
                cur.execute(f'DELETE FROM "{table}"')
        after = _counts(conn, tables)
        conn.commit()

    screens_deleted = False
    if delete_screens:
        from app.web.api_miniapp import _storage_root

        screens_deleted = _delete_screens(Path(_storage_root))

    return before, after, screens_deleted


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--yes", action="store_true", help="confirm destructive reset")
    parser.add_argument("--delete-screens", action="store_true", help="delete uploaded income screenshots")
    args = parser.parse_args()

    if not args.yes:
        print("Refusing to reset without --yes")
        return 2

    load_dotenv()
    try:
        before, after, screens_deleted = reset_operational_data(delete_screens=args.delete_screens)
        print("before:")
        for table, count in before.items():
            print(f"  {table}: {count}")
        print("after:")
        for table, count in after.items():
            print(f"  {table}: {count}")
        print(f"screens_deleted: {screens_deleted}")
        return 0
    finally:
        close_pool()


if __name__ == "__main__":
    raise SystemExit(main())
