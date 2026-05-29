#!/usr/bin/env python3
"""Rebuild miniapp teams after prod→clone DB sync.

Business rules:
- Operators with ⭕ or 🔘 in display_name → «Изподподвыподверта» (active)
- Other active operators → «Румпельштильцхин» (active)
- VSL, Новая команда, вап, Рот → archived teams (journal cards only)
- Restore miniapp_team_journal rows from pre-sync export JSON if provided
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from uuid import UUID

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from app.db.pg import close_pool, pg_exec, pg_fetch, pg_one

EMOJI_TEAM = "Изподподвыподверта"
OTHER_TEAM = "Румпельштильцхин"

ACTIVE_TEAMS = (
    {"name": EMOJI_TEAM, "color": "#4ade80", "sort_order": 100, "is_active": True},
    {"name": OTHER_TEAM, "color": "#f59e0b", "sort_order": 100, "is_active": True},
)

ARCHIVED_TEAMS = (
    {"name": "VSL", "color": "#f87171", "sort_order": 10, "is_active": False, "avatar": "⭐"},
    {"name": "Новая команда", "color": "#f87171", "sort_order": 100, "is_active": False},
    {"name": "вап", "color": "#60a5fa", "sort_order": 100, "is_active": False, "avatar": "⭐"},
    {"name": "Рот", "color": "#60a5fa", "sort_order": 100, "is_active": False},
)


def _clear_teams() -> None:
    pg_exec("DELETE FROM miniapp_team_members")
    pg_exec("DELETE FROM miniapp_teams")


def _insert_team(spec: dict) -> UUID:
    row = pg_one(
        """INSERT INTO miniapp_teams (name, color, sort_order, is_active, avatar, payload_json)
           VALUES (%(name)s, %(color)s, %(sort_order)s, %(is_active)s, %(avatar)s, '{}'::jsonb)
           RETURNING id""",
        {
            "name": spec["name"],
            "color": spec["color"],
            "sort_order": spec["sort_order"],
            "is_active": spec["is_active"],
            "avatar": spec.get("avatar", ""),
        },
    )
    return UUID(str(row["id"]))


def _assign_members(emoji_team_id: UUID, other_team_id: UUID) -> tuple[int, int]:
    emoji_ops = pg_fetch(
        """SELECT id, display_name FROM operators
           WHERE is_active = true
             AND display_name ~ '[⭕🔘]'"""
    )
    other_ops = pg_fetch(
        """SELECT id, display_name FROM operators
           WHERE is_active = true
             AND NOT (display_name ~ '[⭕🔘]')"""
    )

    for op in emoji_ops:
        pg_exec(
            """INSERT INTO miniapp_team_members (team_id, operator_id, role, is_primary, is_active)
               VALUES (%(team_id)s, %(operator_id)s, 'operator', true, true)
               ON CONFLICT (team_id, operator_id) DO UPDATE
                 SET is_active = true, is_primary = true, left_at = NULL, updated_at = now()""",
            {"team_id": str(emoji_team_id), "operator_id": str(op["id"])},
        )
    for op in other_ops:
        pg_exec(
            """INSERT INTO miniapp_team_members (team_id, operator_id, role, is_primary, is_active)
               VALUES (%(team_id)s, %(operator_id)s, 'operator', true, true)
               ON CONFLICT (team_id, operator_id) DO UPDATE
                 SET is_active = true, is_primary = true, left_at = NULL, updated_at = now()""",
            {"team_id": str(other_team_id), "operator_id": str(op["id"])},
        )

    return len(emoji_ops), len(other_ops)


def _restore_journal(export_path: Path | None) -> int:
    if not export_path or not export_path.is_file():
        print("journal export not provided; skipping journal restore")
        return 0

    rows = json.loads(export_path.read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise ValueError(f"invalid journal export: {export_path}")

    pg_exec("DELETE FROM miniapp_team_journal")
    restored = 0
    for row in rows:
        pg_exec(
            """INSERT INTO miniapp_team_journal (
                 id, source_team_id, team_name, team_color, team_avatar,
                 created_at, closed_at, lifetime_days,
                 standard_amount, alt_amount, kpi_count, total_amount,
                 goals_on_time, goals_expired, payload_json
               ) VALUES (
                 %(id)s, %(source_team_id)s, %(team_name)s, %(team_color)s, %(team_avatar)s,
                 %(created_at)s, %(closed_at)s, %(lifetime_days)s,
                 %(standard_amount)s, %(alt_amount)s, %(kpi_count)s, %(total_amount)s,
                 %(goals_on_time)s, %(goals_expired)s, %(payload_json)s::jsonb
               )
               ON CONFLICT (id) DO NOTHING""",
            {
                **row,
                "payload_json": json.dumps(row.get("payload_json") or {}),
            },
        )
        restored += 1
    return restored


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--journal-export",
        type=Path,
        help="JSON file with miniapp_team_journal rows from pre-sync backup",
    )
    args = parser.parse_args()

    print("bootstrap_teams: clearing migration seed teams and members")
    _clear_teams()

    team_ids: dict[str, UUID] = {}
    for spec in ACTIVE_TEAMS + ARCHIVED_TEAMS:
        team_ids[spec["name"]] = _insert_team(spec)
        print(f"  team {spec['name']!r} -> {team_ids[spec['name']]}")

    emoji_n, other_n = _assign_members(team_ids[EMOJI_TEAM], team_ids[OTHER_TEAM])
    print(f"  assigned {emoji_n} operators to {EMOJI_TEAM!r}")
    print(f"  assigned {other_n} operators to {OTHER_TEAM!r}")

    journal_n = _restore_journal(args.journal_export)
    if journal_n:
        print(f"  restored {journal_n} journal rows")

    active_teams = pg_one("SELECT count(*) AS n FROM miniapp_teams WHERE is_active")
    members = pg_one("SELECT count(*) AS n FROM miniapp_team_members WHERE is_active")
    print(
        f"bootstrap_teams ok: active_teams={active_teams['n']} active_members={members['n']}"
    )
    close_pool()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
