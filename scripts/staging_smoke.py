"""Staging-only Mini App smoke tests.

Run from /opt/OFBOT with staging .env loaded. The script creates isolated
test records, verifies core API flows through Flask test_client, then cleans up.
"""

import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

load_dotenv(ROOT / ".env")
os.environ.setdefault("TG_AGG_DISABLE_BACKGROUND_WORKER", "1")

from app.db.miniapp_migrations import run_migrations
from app.db.pg import pg_exec, pg_fetch, pg_one
from app.services.payroll_service import payroll_period_for, previous_payroll_periods
from app.web import api_miniapp_legacy as legacy
from main_web import app


TEST_PREFIX = "SMOKE_STAGE_20260512"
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
        raise AssertionError(f"expected {status}, got {resp.status_code}: {resp.get_data(as_text=True)[:500]}")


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
    statements = [
        """DELETE FROM admin_notifications
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)
              OR title LIKE %s""",
        """DELETE FROM miniapp_operator_payouts
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_model_payouts
           WHERE model_id IN (SELECT id FROM models WHERE name LIKE %s)""",
        """DELETE FROM shift_sessions
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM shift_assignments
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM shift_submissions
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_team_members
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_team_goal_operator_targets
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
        """DELETE FROM income_entries
           WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)
              OR model_id IN (SELECT id FROM models WHERE name LIKE %s)""",
        """DELETE FROM operators WHERE display_name LIKE %s""",
        """DELETE FROM models WHERE name LIKE %s""",
        """DELETE FROM miniapp_admin_settings
           WHERE user_id IN (SELECT id FROM app_users WHERE display_name LIKE %s)""",
        """DELETE FROM miniapp_payment_requisites WHERE title LIKE %s""",
        """DELETE FROM app_users WHERE display_name LIKE %s""",
    ]
    for sql in statements:
        pg_exec(sql, tuple([f"{TEST_PREFIX}%"] * sql.count("%s")))


def setup_data():
    cleanup_all()
    admin = pg_exec(
        """INSERT INTO app_users (telegram_id, role, display_name, username, status)
           VALUES (991200001, 'admin', %s, 'smoke_stage_admin', 'active')
           RETURNING *""",
        (f"{TEST_PREFIX}_ADMIN",),
    )
    limited = pg_exec(
        """INSERT INTO app_users (telegram_id, role, display_name, username, status)
           VALUES (991200002, 'admin', %s, 'smoke_stage_limited', 'active')
           RETURNING *""",
        (f"{TEST_PREFIX}_LIMITED_ADMIN",),
    )
    operator_user = pg_exec(
        """INSERT INTO app_users (telegram_id, role, display_name, username, status)
           VALUES (991200101, 'operator', %s, 'smoke_stage_operator', 'active')
           RETURNING *""",
        (f"{TEST_PREFIX}_OP_USER",),
    )
    operator = pg_exec(
        """INSERT INTO operators
           (user_id, telegram_username, display_name, joined_at, salary_percent, bonus_percent, is_active)
           VALUES (%s, 'smoke_stage_operator', %s, now()::date, 0.25, 0, true)
           RETURNING *""",
        (operator_user["id"], f"{TEST_PREFIX}_OPERATOR"),
    )
    model = pg_exec(
        """INSERT INTO models (name, joined_at, telegram_contact, is_active)
           VALUES (%s, now()::date, 'https://example.test/smoke-model', true)
           RETURNING *""",
        (f"{TEST_PREFIX}_MODEL",),
    )
    pg_exec(
        """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, updated_by_user_id)
           VALUES (%s, true, false, %s)
           ON CONFLICT (user_id) DO UPDATE
           SET notifications_enabled=true, can_approve=false, updated_at=now()""",
        (limited["id"], admin["id"]),
    )
    default_team = pg_one("SELECT id FROM miniapp_teams WHERE is_active=true ORDER BY sort_order, created_at LIMIT 1")
    if default_team:
        pg_exec(
            """INSERT INTO miniapp_team_members (team_id, operator_id, role, is_primary, is_active)
               VALUES (%s, %s, 'operator', true, true)
               ON CONFLICT DO NOTHING""",
            (default_team["id"], operator["id"]),
        )
    return admin, limited, operator_user, operator, model


def admin_client(admin):
    client = app.test_client()
    with client.session_transaction() as sess:
        sess["ma_tg_id"] = int(admin["telegram_id"])
        sess["ma_user_id"] = str(admin["id"])
        sess["ma_is_admin"] = True
        sess["ma_display_name"] = admin["display_name"]
    return client


def operator_client(operator_user, operator):
    client = app.test_client()
    with client.session_transaction() as sess:
        sess["ma_tg_id"] = int(operator_user["telegram_id"])
        sess["ma_user_id"] = str(operator_user["id"])
        sess["ma_is_admin"] = False
        sess["ma_display_name"] = operator_user["display_name"]
        sess["ma_operator_id"] = str(operator["id"])
    return client


def insert_income(operator, model, amount, status="approved", entry_type="standard", occurred_at=None):
    return pg_exec(
        """INSERT INTO income_entries
           (operator_id, model_id, entry_type, entry_subtype, amount, status, source, occurred_at, meta_json)
           VALUES (%s, %s, %s, %s, %s, %s, 'operator', %s, '{}'::jsonb)
           RETURNING *""",
        (
            operator["id"],
            model["id"],
            entry_type,
            "smoke",
            amount,
            status,
            occurred_at or datetime.now(timezone.utc),
        ),
    )


def insert_notification(operator, model, entry, cancel=False):
    payload = {
        "entry_id": str(entry["id"]),
        "amount": float(entry["amount"]),
        "model": model["name"],
        "type": entry["entry_type"],
        "subtype": entry["entry_subtype"] or "",
        "target": "admin",
        "require_action": True,
    }
    if cancel:
        payload["cancel"] = True
        payload["previous_status"] = "approved"
    return pg_exec(
        """INSERT INTO admin_notifications
           (type, related_entity_type, related_entity_id, operator_id, status, title, body, payload_json)
           VALUES ('payment_confirmation', 'income_entry', %s, %s, 'new', %s, 'smoke body', %s::jsonb)
           RETURNING *""",
        (entry["id"], operator["id"], f"{TEST_PREFIX}_NOTIFICATION", json.dumps(payload)),
    )


def smoke_static_and_auth(admin, operator_user, operator):
    anon = app.test_client()
    assert_status(anon.get("/api/miniapp/me"), 401)
    admin_me = admin_client(admin).get("/api/miniapp/me")
    assert_status(admin_me)
    assert_true(admin_me.get_json()["is_admin"] is True, "admin session failed")
    op_me = operator_client(operator_user, operator).get("/api/miniapp/me")
    assert_status(op_me)
    assert_true(op_me.get_json()["operator_id"] == str(operator["id"]), "operator session failed")


def smoke_crud_and_requisites(admin, operator_user, operator, model):
    ac = admin_client(admin)
    oc = operator_client(operator_user, operator)
    assert_status(ac.get("/api/miniapp/operators"))
    assert_status(ac.get("/api/miniapp/models"))
    assert_status(oc.get("/api/miniapp/payment-requisites"))
    created = ac.post(
        "/api/miniapp/payment-requisites",
        json={"payment_type": "paypal", "title": f"{TEST_PREFIX}_PAYPAL", "value": "smoke@example.test"},
    )
    assert_status(created)
    req = created.get_json()["requisite"]
    listed = oc.get("/api/miniapp/payment-requisites")
    assert_status(listed)
    assert_true(any(str(r["id"]) == str(req["id"]) for r in listed.get_json()["requisites"]), "requisite not listed")
    blocked = oc.post(
        "/api/miniapp/income",
        json={
            "model_name": model["name"],
            "entry_type": "alt",
            "entry_subtype": "PayPal",
            "amount": 12.34,
            "note": "paypal_sender:Smoke",
            "late_income": True,
            "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert_status(blocked, 400)
    saved = oc.post(
        "/api/miniapp/income",
        json={
            "model_name": model["name"],
            "entry_type": "alt",
            "entry_subtype": "PayPal",
            "amount": 12.34,
            "note": "paypal_sender:Smoke",
            "requisite_id": req["id"],
            "late_income": True,
            "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert_status(saved)
    assert_true(saved.get_json()["ok"], "alt income with requisite failed")


def smoke_income_approval_cancel(admin, operator_user, operator, model):
    ac = admin_client(admin)
    oc = operator_client(operator_user, operator)
    created = ac.post(
        "/api/miniapp/income",
        json={
            "operator_id": str(operator["id"]),
            "model_name": model["name"],
            "entry_type": "standard",
            "entry_subtype": "standard",
            "amount": 100.50,
        },
    )
    assert_status(created)
    entry_id = created.get_json()["entry"]["id"]
    listed = ac.get("/api/miniapp/income")
    assert_status(listed)
    assert_true(any(e["id"] == entry_id for e in listed.get_json()["entries"]), "created income not listed")

    pending = insert_income(operator, model, 25.25, status="pending_admin", entry_type="alt")
    notif = insert_notification(operator, model, pending)
    approved = ac.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
    assert_status(approved)
    assert_true(pg_one("SELECT status FROM income_entries WHERE id=%s", (pending["id"],))["status"] == "approved")
    double = ac.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
    assert_status(double, 409)

    rejected_entry = insert_income(operator, model, 33.33, status="pending_admin", entry_type="alt")
    rejected_notif = insert_notification(operator, model, rejected_entry)
    rejected = ac.post(f"/api/miniapp/admin/notifications/{rejected_notif['id']}/reject", json={"comment": "smoke"})
    assert_status(rejected)
    assert_true(pg_one("SELECT status FROM income_entries WHERE id=%s", (rejected_entry["id"],))["status"] == "rejected")

    cancellable = insert_income(operator, model, 44.44, status="approved")
    cancel = oc.post(f"/api/miniapp/income/{cancellable['id']}/cancel", json={"comment": "smoke cancel"})
    assert_status(cancel)
    cancel_notif = pg_one(
        "SELECT * FROM admin_notifications WHERE related_entity_id=%s AND status='new' ORDER BY created_at DESC LIMIT 1",
        (cancellable["id"],),
    )
    assert_true(cancel_notif is not None, "cancel notification missing")
    cancel_approved = ac.post(f"/api/miniapp/admin/notifications/{cancel_notif['id']}/approve", json={})
    assert_status(cancel_approved)
    assert_true(pg_one("SELECT id FROM income_entries WHERE id=%s", (cancellable["id"],)) is None)


def smoke_shifts(admin, operator_user, operator):
    ac = admin_client(admin)
    oc = operator_client(operator_user, operator)
    base = datetime.now(timezone.utc).date() + timedelta(days=3)
    dates = [(base + timedelta(days=i)).isoformat() for i in range(9)]
    submitted = oc.post("/api/miniapp/shifts/submissions", json={"dates": dates})
    assert_status(submitted)
    submission_id = submitted.get_json()["submission"]["id"]
    approved = ac.post(f"/api/miniapp/shifts/submissions/{submission_id}/approve", json={})
    assert_status(approved)
    opened = oc.post("/api/miniapp/shifts/session/open", json={})
    assert_status(opened)
    session_id = opened.get_json()["session"]["id"]
    pg_exec("UPDATE shift_sessions SET started_at=now() - interval '20 minutes' WHERE id=%s", (session_id,))
    closed = oc.post("/api/miniapp/shifts/session/close", json={})
    assert_status(closed)
    assert_true(int(closed.get_json()["session"]["duration_minutes"]) >= 19, "shift duration too small")


def smoke_payroll(admin, operator_user, operator, model):
    ac = admin_client(admin)
    oc = operator_client(operator_user, operator)
    current = payroll_period_for()
    previous = previous_payroll_periods(count=1)[0]
    insert_income(operator, model, 100.50, occurred_at=current["from"] + timedelta(hours=2))
    insert_income(operator, model, 200.25, occurred_at=previous["from"] + timedelta(hours=2))
    mine = oc.get("/api/miniapp/payroll/me")
    assert_status(mine)
    assert_true(float(mine.get_json()["payroll"]["revenue_amount"]) >= 100.50, "operator payroll current bad")
    hist = ac.get(f"/api/miniapp/payroll/operators/{operator['id']}/history")
    assert_status(hist)
    pending = [p for p in hist.get_json()["payouts"] if p["status"] == "pending" and p["period_label"] == previous["label"]]
    assert_true(pending, "operator pending payout missing")
    paid = ac.post(f"/api/miniapp/payroll/operators/{operator['id']}/pay", json={"payout_id": pending[0]["id"]})
    assert_status(paid)

    pg_exec(
        """INSERT INTO miniapp_model_payout_settings (model_id, payout_percent, updated_by_user_id)
           VALUES (%s, 0.10, %s)
           ON CONFLICT (model_id) DO UPDATE SET payout_percent=0.10""",
        (model["id"], admin["id"]),
    )
    mhist = ac.get(f"/api/miniapp/payroll/models/{model['id']}/history")
    assert_status(mhist)
    model_pending = [p for p in mhist.get_json()["payouts"] if p["status"] == "pending"]
    assert_true(model_pending, "model pending payout missing")


def smoke_notifications_permissions(admin, limited, operator, model):
    lc = admin_client(limited)
    entry = insert_income(operator, model, 55.55, status="pending_admin", entry_type="alt")
    notif = insert_notification(operator, model, entry)
    listed = lc.get("/api/miniapp/admin/notifications")
    assert_status(listed)
    body = listed.get_json()
    assert_true(body["can_approve"] is False, "limited admin can_approve not false")
    assert_true(any(n["id"] == str(notif["id"]) for n in body["notifications"]), "limited admin notification missing")
    denied = lc.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
    assert_status(denied, 403)


def smoke_goals(admin, operator_user, operator):
    ac = admin_client(admin)
    oc = operator_client(operator_user, operator)
    for path, client in [
        ("/api/miniapp/teams", oc),
        ("/api/miniapp/team-goal", oc),
        ("/api/miniapp/team-goal/progress", oc),
        ("/api/miniapp/agency-goal", oc),
        ("/api/miniapp/kpi-goals", oc),
    ]:
        assert_status(client.get(path))
    kpi = ac.post("/api/miniapp/kpi-goals", json={"operator_id": str(operator["id"]), "goals": {"smoke": 1}})
    assert_status(kpi)


def run_case(name, fn):
    try:
        fn()
        record(name, True)
    except Exception as exc:
        record(name, False, str(exc))


def main():
    if "/opt/OFBOT" not in os.getcwd().replace("\\", "/"):
        print(f"Refusing to run outside /opt/OFBOT. cwd={os.getcwd()}", file=sys.stderr)
        return 2
    db_url = os.getenv("DATABASE_URL", "")
    if "ofbot_clone_db" not in db_url:
        print(f"Refusing to run outside staging DB. DATABASE_URL={db_url}", file=sys.stderr)
        return 2
    legacy._notify_admins_bot = lambda *args, **kwargs: None
    legacy._notify_operator_bot = lambda *args, **kwargs: None
    run_migrations()
    admin, limited, operator_user, operator, model = setup_data()
    try:
        cases = [
            ("static/auth/session", lambda: smoke_static_and_auth(admin, operator_user, operator)),
            ("crud/requisites/alt-income", lambda: smoke_crud_and_requisites(admin, operator_user, operator, model)),
            ("income/approve/reject/cancel", lambda: smoke_income_approval_cancel(admin, operator_user, operator, model)),
            ("shifts", lambda: smoke_shifts(admin, operator_user, operator)),
            ("payroll", lambda: smoke_payroll(admin, operator_user, operator, model)),
            ("notifications/permissions", lambda: smoke_notifications_permissions(admin, limited, operator, model)),
            ("goals/team-scope", lambda: smoke_goals(admin, operator_user, operator)),
        ]
        for name, fn in cases:
            run_case(name, fn)
    finally:
        cleanup_all()
    failed = [r for r in RESULTS if not r[1]]
    print(json.dumps({"ok": not failed, "total": len(RESULTS), "failed": failed}, ensure_ascii=False, default=str))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
