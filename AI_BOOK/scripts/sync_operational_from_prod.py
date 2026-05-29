#!/usr/bin/env python3
"""Sync operational data from production ofbot_db into OFBOT ofbot_clone_db.

Keeps clone configuration intact (teams, goals, operator roster layout, payout %).
Copies from prod: income, notifications, shifts, file assets, payouts, expenses.
Then applies confirmed 1-15 May 2026 paid salary totals (manual payouts).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

DEFAULT_PROD = "postgresql://ofbot:REMOVED_DB_PASSWORD@localhost:5432/ofbot_db"
DEFAULT_CLONE = os.environ.get("DATABASE_URL", "postgresql://ofbot:REMOVED_DB_PASSWORD@localhost:5432/ofbot_clone_db")

# Confirmed payouts for period 1-15 May 2026 (USD), keyed by substring in display_name.
PAID_1_15_MAY_2026: dict[str, float] = {
    "Катя": 976.0,
    "Саня": 939.0,
    "Игорь": 889.0,
    "Вадим 2": 179.15,
    "VADIM": 179.15,
    "Вадим": 768.0,
    "Владос": 755.0,
    "Артем": 376.0,
    "Дима": 112.0,
    "Анна": 98.0,
    "Бодя": 42.5,
    "Саша": 21.0,
}

PROD_TABLES_DATA = [
    "file_assets",
    "income_entries",
    "income_entry_events",
    "admin_notifications",
    "shift_submissions",
    "shift_assignments",
    "shift_sessions",
    "miniapp_operator_payouts",
    "miniapp_model_payouts",
    "miniapp_expenses",
    "miniapp_goal_milestone_sent",
]

CLONE_DELETE_ORDER = [
    "activity_events",
    "income_entry_events",
    "admin_notifications",
    "miniapp_goal_milestone_sent",
    "shift_sessions",
    "shift_assignments",
    "shift_submissions",
    "miniapp_operator_payouts",
    "miniapp_model_payouts",
    "miniapp_expenses",
    "miniapp_team_goal_history",
    "income_entries",
    "file_assets",
]


def _run(cmd: list[str], *, env: dict | None = None) -> None:
    print("+", " ".join(cmd))
    subprocess.run(cmd, check=True, env=env)


def _table_exists(url: str, table: str) -> bool:
    out = subprocess.run(
        [
            "psql",
            url,
            "-At",
            "-c",
            f"SELECT to_regclass('public.{table}') IS NOT NULL",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return out.stdout.strip() == "t"


def _clear_clone_tables(clone_url: str, dry_run: bool) -> None:
    for table in CLONE_DELETE_ORDER:
        if not _table_exists(clone_url, table):
            continue
        sql = f'DELETE FROM "{table}"'
        if dry_run:
            print(f"[dry-run] {sql}")
        else:
            subprocess.run(["psql", clone_url, "-c", sql], check=True)


def _dump_restore_prod_tables(prod_url: str, clone_url: str, dump_path: Path, dry_run: bool) -> None:
    tables = [t for t in PROD_TABLES_DATA if _table_exists(prod_url, t)]
    if not tables:
        raise SystemExit("no prod tables to copy")
    dump_args = ["pg_dump", "-Fc", "--data-only"]
    for t in tables:
        dump_args.extend(["-t", t])
    dump_args.extend(["-f", str(dump_path), prod_url])
    if dry_run:
        print(f"[dry-run] pg_dump tables: {tables}")
        return
    _run(dump_args, env={**os.environ, "PGPASSWORD": os.environ.get("PGPASSWORD", "REMOVED_DB_PASSWORD")})
    env = {**os.environ, "PGPASSWORD": os.environ.get("PGPASSWORD", "REMOVED_DB_PASSWORD")}
    subprocess.run(
        ["psql", clone_url, "-c", "SET session_replication_role = replica;"],
        check=True,
        env=env,
    )
    subprocess.run(
        [
            "pg_restore",
            "-d",
            clone_url,
            "--data-only",
            "--no-owner",
            "--no-acl",
            str(dump_path),
        ],
        check=False,
        env=env,
    )
    subprocess.run(
        ["psql", clone_url, "-c", "SET session_replication_role = DEFAULT;"],
        check=True,
        env=env,
    )


def _rsync_storage(prod_root: Path, clone_root: Path, dry_run: bool) -> None:
    src = prod_root / "storage" / "miniapp"
    dst = clone_root / "storage" / "miniapp"
    if not src.is_dir():
        print(f"skip storage: {src} missing")
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    flags = ["rsync", "-a"]
    if dry_run:
        flags.append("--dry-run")
    flags += [f"{src}/", f"{dst}/"]
    _run(flags)


def _match_operator_key(display_name: str) -> str | None:
    name = (display_name or "").strip()
    for key in sorted(PAID_1_15_MAY_2026, key=len, reverse=True):
        if key in name:
            return key
    return None


def _apply_paid_payouts(clone_url: str, dry_run: bool) -> None:
    os.environ["DATABASE_URL"] = clone_url
    from app.db.pg import close_pool, pg_exec, pg_fetch, pg_one
    from app.services.payroll_service import payroll_period_for, _payroll_period_payload

    period = payroll_period_for(datetime(2026, 5, 10, tzinfo=timezone.utc))
    admin = pg_one(
        """SELECT id FROM app_users
           WHERE role::text IN ('admin','superadmin','super_admin')
           ORDER BY created_at LIMIT 1"""
    )
    admin_id = str(admin["id"]) if admin else None

    ops = pg_fetch("SELECT id, display_name FROM operators")
    by_key: dict[str, dict] = {}
    for op in ops:
        key = _match_operator_key(op.get("display_name") or "")
        if key and key not in by_key:
            by_key[key] = op

    for key, amount in PAID_1_15_MAY_2026.items():
        if key == "Анна" and "Аня" in by_key:
            continue
        op = by_key.get(key)
        if not op:
            print(f"WARN: no operator for payout key {key!r}")
            continue
        op_id = str(op["id"])
        rev = pg_one(
            """SELECT COALESCE(SUM(amount),0) AS revenue
               FROM income_entries
               WHERE operator_id=%s AND status='approved'
                 AND entry_type IN ('standard','alt')
                 AND occurred_at BETWEEN %s AND %s""",
            (op_id, period["from"], period["to"]),
        )
        revenue = float((rev or {}).get("revenue") or 0)
        payload = _payroll_period_payload(period, "paid", {"payroll_logic": "operator_model_percent", "sync_note": "manual_paid_1_15"})
        sql = """INSERT INTO miniapp_operator_payouts
                 (id, operator_id, period_from, period_to, revenue_amount,
                  base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
                  goal_amount, created_by_user_id, payload_json)
                 VALUES (%s,%s,%s,%s,%s,0,0,%s,0,%s,0,%s,%s::jsonb)
                 ON CONFLICT (operator_id, period_from, period_to)
                 WHERE (payload_json ->> 'period_kind') = 'semimonthly'
                 DO UPDATE SET
                   revenue_amount=EXCLUDED.revenue_amount,
                   base_amount=EXCLUDED.base_amount,
                   total_amount=EXCLUDED.total_amount,
                   created_by_user_id=EXCLUDED.created_by_user_id,
                   payload_json=EXCLUDED.payload_json"""
        params = (
            str(uuid4()),
            op_id,
            period["from"],
            period["to"],
            revenue,
            amount,
            amount,
            admin_id,
            json.dumps(payload),
        )
        if dry_run:
            print(f"[dry-run] paid {op.get('display_name')}: rev={revenue} total={amount}")
            continue
        # Try update existing semimonthly row first
        existing = pg_one(
            """SELECT id FROM miniapp_operator_payouts
               WHERE operator_id=%s AND period_from=%s AND period_to=%s
                 AND COALESCE(payload_json->>'period_kind','semimonthly')='semimonthly'
               LIMIT 1""",
            (op_id, period["from"], period["to"]),
        )
        if existing:
            pg_exec(
                """UPDATE miniapp_operator_payouts
                   SET revenue_amount=%s, base_amount=%s, bonus_amount=0, total_amount=%s,
                       created_by_user_id=%s, payload_json=%s::jsonb
                   WHERE id=%s""",
                (revenue, amount, amount, admin_id, json.dumps(payload), str(existing["id"])),
            )
        else:
            pg_exec(
                """INSERT INTO miniapp_operator_payouts
                   (id, operator_id, period_from, period_to, revenue_amount,
                    base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
                    goal_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,0,0,%s,0,%s,0,%s,%s::jsonb)""",
                params,
            )
        print(f"paid {op.get('display_name')}: revenue={revenue} total={amount}")

    close_pool()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--yes", action="store_true", help="confirm destructive clone wipe of operational tables")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--skip-storage", action="store_true")
    parser.add_argument("--prod-url", default=os.environ.get("PROD_DATABASE_URL", DEFAULT_PROD))
    parser.add_argument("--clone-url", default=os.environ.get("CLONE_DATABASE_URL", DEFAULT_CLONE))
    parser.add_argument("--prod-root", default="/opt/of_bot_main")
    parser.add_argument("--clone-root", default=str(ROOT))
    args = parser.parse_args()

    if not args.yes and not args.dry_run:
        print("Refusing without --yes or --dry-run")
        return 2

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dump_path = Path(f"/tmp/ofbot_operational_{stamp}.dump")

    print(f"prod:  {args.prod_url}")
    print(f"clone: {args.clone_url}")

    _clear_clone_tables(args.clone_url, args.dry_run)
    _dump_restore_prod_tables(args.prod_url, args.clone_url, dump_path, args.dry_run)
    if not args.skip_storage:
        _rsync_storage(Path(args.prod_root), Path(args.clone_root), args.dry_run)
    _apply_paid_payouts(args.clone_url, args.dry_run)

    if not args.dry_run:
        subprocess.run(
            [str(ROOT / "venv/bin/python"), str(ROOT / "AI_BOOK/scripts/verify_prod_sync.py")],
            env={**os.environ, "PROD_DATABASE_URL": args.prod_url, "CLONE_DATABASE_URL": args.clone_url},
            check=False,
        )
    print("sync_operational_from_prod: done")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
