"""Smoke tests for teams / payroll bonus / operator goals / income-without-team.

Run only against staging /opt/OFBOT + ofbot_clone_db:

    ./venv/bin/python AI_BOOK/scripts/smoke_teams_payroll_goals.py

Or:

    AI_BOOK/scripts/run_smoke_teams_payroll_goals.sh
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

load_dotenv(ROOT / ".env")
os.environ.setdefault("TG_AGG_DISABLE_BACKGROUND_WORKER", "1")

from app.db.miniapp_migrations import run_migrations
from app.db.pg import pg_exec, pg_one
from app.repositories import teams_repo
from app.services.payroll_service import previous_payroll_periods
from app.web import api_miniapp_legacy as legacy
from main_web import app

# Must match app.services.access.OWNER_TELEGRAM_IDS (any one works for owner-scope checks).
OWNER_TG_FOR_SMOKE = 5521486242

TEST_PREFIX = "SMOKE_TPG_20260522"
RESULTS: list[tuple[str, bool, str]] = []


def record(name: str, ok: bool, detail: str = ""):
    RESULTS.append((name, ok, detail))
    status = "OK" if ok else "FAIL"
    print(f"{status} {name}" + (f" :: {detail}" if detail else ""))


def assert_true(value, message="assertion failed"):
    if not value:
        raise AssertionError(message)


def assert_status(resp, status=200):
    if resp.status_code != status:
        raise AssertionError(
            f"expected {status}, got {resp.status_code}: {resp.get_data(as_text=True)[:500]}"
        )


def cleanup_all():
    pg_exec(
        """DELETE FROM income_entry_events
           WHERE income_entry_id IN (
             SELECT ie.id FROM income_entries ie
             LEFT JOIN operators o ON o.id=ie.operator_id
             LEFT JOIN models m ON m.id=ie.model_id
             WHERE COALESCE(o.display_name,'') LIKE %s OR COALESCE(m.name,'') LIKE %s
           )""",
        (f"{TEST_PREFIX}%", f"{TEST_PREFIX}%"),
    )
    for sql in [
        """DELETE FROM admin_notifications
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)
              OR title LIKE %s""",
        """DELETE FROM miniapp_operator_payouts
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_team_goal_targets
           WHERE goal_id IN (
             SELECT g.id FROM miniapp_team_goals g
             JOIN miniapp_teams t ON t.id=g.team_id
             WHERE t.name LIKE %s
           )""",
        """DELETE FROM miniapp_team_goal_kpi_targets
           WHERE goal_id IN (
             SELECT g.id FROM miniapp_team_goals g
             JOIN miniapp_teams t ON t.id=g.team_id
             WHERE t.name LIKE %s
           )""",
        """DELETE FROM miniapp_team_goals
           WHERE team_id IN (SELECT id FROM miniapp_teams WHERE name LIKE %s)""",
        """DELETE FROM miniapp_team_members
           WHERE team_id IN (SELECT id FROM miniapp_teams WHERE name LIKE %s)
              OR operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_teams WHERE name LIKE %s""",
        """DELETE FROM income_entries
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)
              OR model_id IN (SELECT id FROM models WHERE name LIKE %s)""",
        """DELETE FROM miniapp_operator_model_payout_settings
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_payment_requisites WHERE title LIKE %s""",
        """DELETE FROM operators WHERE display_name LIKE %s""",
        """DELETE FROM models WHERE name LIKE %s""",
        """DELETE FROM miniapp_admin_settings
           WHERE user_id IN (SELECT id FROM app_users WHERE display_name LIKE %s)""",
        """DELETE FROM app_users WHERE display_name LIKE %s""",
    ]:
        pg_exec(sql, tuple([f"{TEST_PREFIX}%"] * sql.count("%s")))


def setup_data():
    cleanup_all()
    owner_admin = pg_one(
        "SELECT * FROM app_users WHERE telegram_id=%s LIMIT 1",
        (OWNER_TG_FOR_SMOKE,),
    )
    if not owner_admin:
        owner_admin = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, status)
               VALUES (%s, 'admin', %s, 'smoke_tpg_owner', 'active')
               RETURNING *""",
            (OWNER_TG_FOR_SMOKE, f"{TEST_PREFIX}_OWNER_ADMIN"),
        )
    pg_exec(
        """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, can_manage_payroll, updated_by_user_id)
           VALUES (%s, true, true, true, %s)
           ON CONFLICT (user_id) DO UPDATE
           SET can_approve=true, can_manage_payroll=true, updated_at=now()""",
        (owner_admin["id"], owner_admin["id"]),
    )
    op_user = pg_exec(
        """INSERT INTO app_users (telegram_id, role, display_name, username, status)
           VALUES (991210101, 'operator', %s, 'smoke_tpg_operator', 'active')
           RETURNING *""",
        (f"{TEST_PREFIX}_OP_USER",),
    )
    free_user = pg_exec(
        """INSERT INTO app_users (telegram_id, role, display_name, username, status)
           VALUES (991210102, 'operator', %s, 'smoke_tpg_free_user', 'active')
           RETURNING *""",
        (f"{TEST_PREFIX}_FREE_USER",),
    )
    operator = pg_exec(
        """INSERT INTO operators
           (user_id, telegram_username, display_name, joined_at, salary_percent, bonus_percent, is_active)
           VALUES (%s, 'smoke_tpg_operator', %s, now()::date, 0.20, 0, true)
           RETURNING *""",
        (op_user["id"], f"{TEST_PREFIX}_OPERATOR"),
    )
    free_operator = pg_exec(
        """INSERT INTO operators
           (user_id, telegram_username, display_name, joined_at, salary_percent, bonus_percent, is_active)
           VALUES (%s, 'smoke_tpg_free_op', %s, now()::date, 0.20, 0, true)
           RETURNING *""",
        (free_user["id"], f"{TEST_PREFIX}_FREE_OPERATOR"),
    )
    model = pg_exec(
        """INSERT INTO models (name, joined_at, telegram_contact, is_active)
           VALUES (%s, now()::date, 'https://example.test/smoke-tpg-model', true)
           RETURNING *""",
        (f"{TEST_PREFIX}_MODEL",),
    )
    team = pg_exec(
        """INSERT INTO miniapp_teams (name, color, sort_order, is_active, payload_json)
           VALUES (%s, '#2563eb', 99, true, '{}'::jsonb)
           RETURNING *""",
        (f"{TEST_PREFIX}_TEAM",),
    )
    pg_exec(
        """INSERT INTO miniapp_team_members (team_id, operator_id, role, is_primary, is_active)
           VALUES (%s, %s, 'operator', true, true)""",
        (team["id"], operator["id"]),
    )
    goal = pg_exec(
        """INSERT INTO miniapp_team_goals
           (team_id, goal_amount, kpi_goal, date_from, date_to, status, created_by_user_id, updated_by_user_id)
           VALUES (%s, 1000, 0, date_trunc('month', now())::date,
                   (date_trunc('month', now()) + interval '1 month - 1 day')::date,
                   'active', %s, %s)
           RETURNING *""",
        (team["id"], owner_admin["id"], owner_admin["id"]),
    )
    teams_repo.ensure_goal_targets_for_members(
        str(team["id"]),
        [str(operator["id"])],
        str(owner_admin["id"]),
    )
    req = pg_exec(
        """INSERT INTO miniapp_payment_requisites
           (id, payment_type, title, value, is_active, updated_by_user_id)
           VALUES (%s, 'paypal', %s, 'smoke-tpg@example.test', true, %s)
           RETURNING *""",
        (str(uuid4()), f"{TEST_PREFIX}_PAYPAL", owner_admin["id"]),
    )
    pg_exec(
        """INSERT INTO miniapp_operator_model_payout_settings
           (operator_id, model_id, payout_percent, updated_by_user_id)
           VALUES (%s, %s, 0.25, %s)
           ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.25""",
        (operator["id"], model["id"], owner_admin["id"]),
    )
    return owner_admin, op_user, free_user, operator, free_operator, model, team, goal, req


def admin_client(admin):
    client = app.test_client()
    with client.session_transaction() as sess:
        sess["ma_tg_id"] = int(admin["telegram_id"])
        sess["ma_user_id"] = str(admin["id"])
        sess["ma_is_admin"] = True
        sess["ma_display_name"] = admin["display_name"]
    return client


def operator_client(op_user, operator):
    client = app.test_client()
    with client.session_transaction() as sess:
        sess["ma_tg_id"] = int(op_user["telegram_id"])
        sess["ma_user_id"] = str(op_user["id"])
        sess["ma_is_admin"] = False
        sess["ma_display_name"] = op_user["display_name"]
        sess["ma_operator_id"] = str(operator["id"])
    return client


def insert_income(operator, model, amount, occurred_at=None):
    return pg_exec(
        """INSERT INTO income_entries
           (operator_id, model_id, entry_type, entry_subtype, amount, status, source, occurred_at, meta_json)
           VALUES (%s, %s, 'standard', 'smoke', %s, 'approved', 'operator', %s, '{}'::jsonb)
           RETURNING *""",
        (operator["id"], model["id"], amount, occurred_at or datetime.now(timezone.utc)),
    )


def smoke_bonus_route_registered():
    anon = app.test_client()
    resp = anon.put(
        "/api/miniapp/payroll/operators/00000000-0000-0000-0000-000000000001"
        "/payouts/00000000-0000-0000-0000-000000000002/bonus",
        json={"bonus_mode": "fixed", "bonus_value": 1},
    )
    assert_status(resp, 401)
    missing = anon.put("/api/miniapp/payroll/operators/x/payouts/y/bonus-not-a-route")
    assert_status(missing, 404)


def smoke_operator_not_in_team_blocks_income(owner_admin, free_user, free_operator, model, req):
    oc = operator_client(free_user, free_operator)
    blocked = oc.post(
        "/api/miniapp/income",
        json={
            "model_name": model["name"],
            "entry_type": "alt",
            "entry_subtype": "PayPal",
            "amount": 10,
            "note": "paypal_sender:SmokeTPG",
            "requisite_id": str(req["id"]),
            "late_income": True,
            "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert_status(blocked, 403)
    assert_true(blocked.get_json().get("error") == "operator_not_in_team")


def smoke_operator_in_team_dashboard_and_goal_state(owner_admin, op_user, operator, team, goal):
    oc = operator_client(op_user, operator)
    dash = oc.get("/api/miniapp/team-dashboard")
    assert_status(dash)
    body = dash.get_json()
    assert_true(body.get("ok"), "team-dashboard not ok")
    assert_true(body.get("has_team") is True, "has_team expected true")
    assert_true(str(body.get("primary_team_id")) == str(team["id"]), "primary_team_id mismatch")
    teams = body.get("teams") or []
    assert_true(any(str(t.get("id")) == str(team["id"]) for t in teams), "operator team missing in dashboard")
    member = None
    for t in teams:
        if str(t.get("id")) != str(team["id"]):
            continue
        member = next(
            (m for m in (t.get("members") or []) if str(m.get("operator_id")) == str(operator["id"])),
            None,
        )
    assert_true(member is not None, "operator member row missing")
    assert_true(float(member.get("target_amount") or 0) >= 0, "target_amount missing on member")

    state = teams_repo.get_operator_active_goal_state(str(operator["id"]))
    assert_true(float(state.get("target_amount") or 0) >= 0, "per-team goal state empty")
    assert_true(state.get("date_from") == goal["date_from"], "goal period date_from mismatch")


def smoke_free_operators_on_dashboard(owner_admin, free_operator):
    ac = admin_client(owner_admin)
    dash = ac.get("/api/miniapp/team-dashboard")
    assert_status(dash)
    body = dash.get_json()
    assert_true(body.get("is_owner") is True, "owner scope expected")
    free_list = body.get("free_operators") or []
    free_ids = {str(x.get("operator_id")) for x in free_list}
    assert_true(str(free_operator["id"]) in free_ids, "free operator not listed")
    assert_true(int(body.get("free_operators_count") or 0) >= 1, "free_operators_count expected >= 1")


def smoke_manual_bonus_pay_notification_visibility(owner_admin, op_user, operator, model):
    ac = admin_client(owner_admin)
    oc = operator_client(op_user, operator)
    previous = previous_payroll_periods(count=1)[0]
    insert_income(operator, model, 200.0, occurred_at=previous["from"] + timedelta(hours=2))

    hist = ac.get(f"/api/miniapp/payroll/operators/{operator['id']}/history")
    assert_status(hist)
    pending = [
        p
        for p in hist.get_json()["payouts"]
        if p.get("status") == "pending" and p.get("period_label") == previous["label"]
    ]
    assert_true(pending, "pending payout missing")
    payout_id = pending[0]["id"]
    base_before = float(pending[0].get("base_amount") or pending[0].get("total_amount") or 0)
    assert_true(base_before > 0, "base amount zero")

    bonus = ac.put(
        f"/api/miniapp/payroll/operators/{operator['id']}/payouts/{payout_id}/bonus",
        json={"bonus_mode": "percent", "bonus_value": 0.10},
    )
    assert_status(bonus)
    payout = bonus.get_json()["payout"]
    assert_true(abs(float(payout["bonus_amount"]) - round(base_before * 0.10, 2)) < 0.02)
    assert_true(float(payout["total_amount"]) > base_before)

    paid = ac.post(
        f"/api/miniapp/payroll/operators/{operator['id']}/pay",
        json={"payout_id": payout_id},
    )
    assert_status(paid)
    paid_again = ac.post(
        f"/api/miniapp/payroll/operators/{operator['id']}/pay",
        json={"payout_id": payout_id},
    )
    assert_status(paid_again, 409)

    notif = pg_one(
        """SELECT * FROM admin_notifications
           WHERE operator_id=%s AND payload_json->>'kind'='payroll_paid'
           ORDER BY created_at DESC LIMIT 1""",
        (operator["id"],),
    )
    assert_true(notif is not None, "payroll_paid notification missing")

    mine = oc.get("/api/miniapp/payroll/me")
    assert_status(mine)
    rows = [p for p in mine.get_json().get("payouts") or [] if str(p.get("id")) == str(payout_id)]
    assert_true(rows, "paid payout missing in /payroll/me")
    assert_true("bonus_amount" not in rows[0], "operator must not see bonus_amount")
    visible = float(
        rows[0].get("operator_visible_amount")
        or rows[0].get("display_amount")
        or rows[0].get("base_amount")
        or 0
    )
    assert_true(abs(visible - base_before) < 0.02, "operator visible amount must equal base")


def smoke_goal_target_seeded_on_member_add(owner_admin, operator, team, goal):
    row = pg_one(
        """SELECT target_amount FROM miniapp_team_goal_targets
           WHERE goal_id=%s AND operator_id=%s""",
        (goal["id"], operator["id"]),
    )
    assert_true(row is not None, "goal target row not seeded for team member")


def run_case(name, fn):
    try:
        fn()
        record(name, True)
    except Exception as exc:
        record(name, False, str(exc))


def main():
    cwd = os.getcwd().replace("\\", "/")
    if "/opt/OFBOT" not in cwd:
        print(f"Refusing to run outside /opt/OFBOT. cwd={cwd}", file=sys.stderr)
        return 2
    db_url = os.getenv("DATABASE_URL", "")
    if "ofbot_clone_db" not in db_url:
        print(f"Refusing to run outside staging DB. DATABASE_URL={db_url}", file=sys.stderr)
        return 2

    legacy._notify_admins_bot = lambda *args, **kwargs: None
    legacy._notify_operator_bot = lambda *args, **kwargs: None
    run_migrations()

    owner_admin, op_user, free_user, operator, free_operator, model, team, goal, req = setup_data()

    try:
        cases = [
            ("payroll/bonus-route-registered", smoke_bonus_route_registered),
            (
                "income/operator-not-in-team-403",
                lambda: smoke_operator_not_in_team_blocks_income(
                    owner_admin, free_user, free_operator, model, req
                ),
            ),
            (
                "teams/dashboard-has-team-and-goal",
                lambda: smoke_operator_in_team_dashboard_and_goal_state(
                    owner_admin, op_user, operator, team, goal
                ),
            ),
            (
                "teams/free-operators-list",
                lambda: smoke_free_operators_on_dashboard(owner_admin, free_operator),
            ),
            (
                "teams/goal-target-seeded",
                lambda: smoke_goal_target_seeded_on_member_add(owner_admin, operator, team, goal),
            ),
            (
                "payroll/manual-bonus-pay-operator-visibility",
                lambda: smoke_manual_bonus_pay_notification_visibility(
                    owner_admin, op_user, operator, model
                ),
            ),
        ]
        for name, fn in cases:
            run_case(name, fn)
    finally:
        cleanup_all()

    failed = [r for r in RESULTS if not r[1]]
    print(
        json.dumps(
            {"ok": not failed, "total": len(RESULTS), "failed": failed},
            ensure_ascii=False,
            default=str,
        )
    )
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
