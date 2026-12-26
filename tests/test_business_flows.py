import json
import os
import unittest
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv

load_dotenv(os.path.join(os.getcwd(), ".env"))
os.environ.setdefault("TG_AGG_DISABLE_BACKGROUND_WORKER", "1")

from app.db.pg import pg_exec, pg_fetch, pg_one
from app.db.miniapp_migrations import run_migrations
from app.services.payroll_service import payroll_period_for, previous_payroll_periods
from app.web import api_miniapp_legacy as legacy
from app.web.routes import payroll_routes
from main_web import app


TEST_PREFIX = "AUTO_TEST_20260429"


def _require_integration_tests_enabled():
    flag = os.getenv("RUN_INTEGRATION_TESTS", "").strip().lower()
    if flag not in {"1", "true", "yes"}:
        raise unittest.SkipTest(
            "Integration tests mutate PostgreSQL. "
            "Set RUN_INTEGRATION_TESTS=1 only on a disposable/test database."
        )


def _as_float(value):
    return float(value or 0)


class BusinessFlowTests(unittest.TestCase):
    """Integration tests against PostgreSQL using Flask test_client sessions."""

    @classmethod
    def setUpClass(cls):
        _require_integration_tests_enabled()
        run_migrations()
        legacy._notify_admins_bot = lambda *args, **kwargs: None
        legacy._notify_operator_bot = lambda *args, **kwargs: None
        cls.cleanup_test_data()
        cls.admin = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, status)
               VALUES (990000001, 'admin', %s, 'autotest_admin', 'active')
               RETURNING *""",
            (f"{TEST_PREFIX}_ADMIN",),
        )
        cls.no_approve_admin = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, status)
               VALUES (990000002, 'admin', %s, 'autotest_limited', 'active')
               RETURNING *""",
            (f"{TEST_PREFIX}_LIMITED_ADMIN",),
        )
        pg_exec(
            """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, updated_by_user_id)
               VALUES (%s, true, false, %s)
               ON CONFLICT (user_id) DO UPDATE SET notifications_enabled=true, can_approve=false""",
            (cls.no_approve_admin["id"], cls.admin["id"]),
        )
        cls.operator_user = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, status)
               VALUES (990000101, 'operator', %s, 'autotest_operator', 'active')
               RETURNING *""",
            (f"{TEST_PREFIX}_OP_USER",),
        )
        cls.operator = pg_exec(
            """INSERT INTO operators
               (user_id, telegram_username, display_name, joined_at, salary_percent, bonus_percent, is_active)
               VALUES (%s, 'autotest_operator', %s, now()::date, 0.25, 0, true)
               RETURNING *""",
            (cls.operator_user["id"], f"{TEST_PREFIX}_OPERATOR"),
        )
        cls.model = pg_exec(
            """INSERT INTO models (name, joined_at, telegram_contact, is_active)
               VALUES (%s, now()::date, 'https://example.test/model', true)
               RETURNING *""",
            (f"{TEST_PREFIX}_MODEL",),
        )
        cls.test_team = pg_exec(
            """INSERT INTO miniapp_teams (name, color, sort_order, is_active, payload_json)
               VALUES (%s, '#2563eb', 1, true, '{}'::jsonb)
               RETURNING *""",
            (f"{TEST_PREFIX}_TEAM",),
        )
        pg_exec(
            """INSERT INTO miniapp_team_members
               (team_id, operator_id, role, is_primary, is_active, joined_at, payload_json)
               VALUES (%s, %s, 'operator', true, true, now(), '{}'::jsonb)
               ON CONFLICT DO NOTHING""",
            (cls.test_team["id"], cls.operator["id"]),
        )

    @classmethod
    def tearDownClass(cls):
        cls.cleanup_test_data()

    def setUp(self):
        self.cleanup_flow_data()
        payroll_routes._clear_payroll_cache()
        pg_exec("UPDATE models SET is_active=true WHERE id=%s", (self.model["id"],))
        pg_exec(
            """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, updated_by_user_id)
               VALUES (%s, true, false, %s)
               ON CONFLICT (user_id) DO UPDATE
               SET notifications_enabled=true, can_approve=false, updated_at=now()""",
            (self.no_approve_admin["id"], self.admin["id"]),
        )

    @classmethod
    def cleanup_flow_data(cls):
        op_id = getattr(cls, "operator", {}).get("id") if hasattr(cls, "operator") else None
        model_id = getattr(cls, "model", {}).get("id") if hasattr(cls, "model") else None
        if not op_id or not model_id:
            return
        pg_exec(
            """DELETE FROM income_entry_events
               WHERE income_entry_id IN (
                 SELECT id FROM income_entries WHERE operator_id=%s OR model_id=%s
               )""",
            (op_id, model_id),
        )
        for sql, params in [
            ("DELETE FROM admin_notifications WHERE operator_id=%s OR title LIKE %s", (op_id, f"{TEST_PREFIX}%")),
            ("DELETE FROM miniapp_operator_payouts WHERE operator_id=%s", (op_id,)),
            ("DELETE FROM miniapp_model_payouts WHERE model_id=%s", (model_id,)),
            ("DELETE FROM shift_sessions WHERE operator_id=%s", (op_id,)),
            ("DELETE FROM shift_assignments WHERE operator_id=%s", (op_id,)),
            ("DELETE FROM shift_submissions WHERE operator_id=%s", (op_id,)),
            ("DELETE FROM miniapp_team_goal_operator_targets WHERE operator_id=%s", (op_id,)),
            ("DELETE FROM miniapp_team_members WHERE operator_id=%s", (op_id,)),
            ("DELETE FROM income_entries WHERE operator_id=%s OR model_id=%s", (op_id, model_id)),
            ("DELETE FROM miniapp_model_payout_settings WHERE model_id=%s", (model_id,)),
            ("DELETE FROM miniapp_payment_requisites WHERE title LIKE %s", (f"{TEST_PREFIX}%",)),
        ]:
            pg_exec(sql, params)

    @classmethod
    def cleanup_test_data(cls):
        # Child tables first.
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
            """DELETE FROM miniapp_model_payouts
               WHERE model_id IN (SELECT id FROM models WHERE name LIKE %s)""",
            """DELETE FROM shift_sessions
               WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
            """DELETE FROM shift_assignments
               WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
            """DELETE FROM shift_submissions
               WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
            """DELETE FROM miniapp_team_goal_operator_targets
               WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)""",
            """DELETE FROM miniapp_team_members
               WHERE team_id IN (SELECT id FROM miniapp_teams WHERE name LIKE %s)""",
            """DELETE FROM miniapp_teams WHERE name LIKE %s""",
            """DELETE FROM income_entries
               WHERE operator_id IN (SELECT id FROM operators WHERE display_name LIKE %s)
                  OR model_id IN (SELECT id FROM models WHERE name LIKE %s)""",
            """DELETE FROM operators WHERE display_name LIKE %s""",
            """DELETE FROM models WHERE name LIKE %s""",
            """DELETE FROM miniapp_admin_settings
               WHERE user_id IN (SELECT id FROM app_users WHERE display_name LIKE %s)""",
            """DELETE FROM miniapp_payment_requisites WHERE title LIKE %s""",
            """DELETE FROM app_users WHERE display_name LIKE %s""",
        ]:
            placeholders = sql.count("%s")
            pg_exec(sql, tuple([f"{TEST_PREFIX}%"] * placeholders))

    def admin_client(self, limited=False):
        user = self.no_approve_admin if limited else self.admin
        client = app.test_client()
        with client.session_transaction() as sess:
            sess["ma_tg_id"] = int(user["telegram_id"])
            sess["ma_user_id"] = str(user["id"])
            sess["ma_is_admin"] = True
            sess["ma_display_name"] = user["display_name"]
        return client

    def operator_client(self):
        client = app.test_client()
        with client.session_transaction() as sess:
            sess["ma_tg_id"] = int(self.operator_user["telegram_id"])
            sess["ma_user_id"] = str(self.operator_user["id"])
            sess["ma_is_admin"] = False
            sess["ma_display_name"] = self.operator_user["display_name"]
            sess["ma_operator_id"] = str(self.operator["id"])
        return client

    def test_admin_permission_update_persists(self):
        client = self.admin_client()
        target = self.no_approve_admin
        response = client.put(
            f"/api/miniapp/admin/users/{target['id']}",
            json={
                "admin_notifications_enabled": True,
                "admin_can_approve": True,
                "admin_can_manage_admins": False,
                "admin_can_manage_payroll": True,
                "admin_can_view_other_teams": True,
                "admin_can_view_analytics": True,
                "admin_can_delete_income": True,
            },
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        self.assertTrue(data["ok"])
        self.assertTrue(data["user"]["admin_can_delete_income"])

    def test_admin_users_routes_are_hidden_without_manage_admins_permission(self):
        pg_exec(
            """UPDATE miniapp_admin_settings
               SET can_manage_admins=false, updated_at=now()
               WHERE user_id=%s""",
            (self.no_approve_admin["id"],),
        )
        client = self.admin_client(limited=True)
        response = client.get("/api/miniapp/admin/users")
        self.assertEqual(response.status_code, 403, response.get_data(as_text=True))
        data = response.get_json()
        self.assertFalse(data["ok"])
        self.assertEqual(data["error"], "can_manage_admins_disabled")

    def test_payroll_routes_are_hidden_without_manage_payroll_permission(self):
        pg_exec(
            """UPDATE miniapp_admin_settings
               SET can_manage_payroll=false, updated_at=now()
               WHERE user_id=%s""",
            (self.no_approve_admin["id"],),
        )
        client = self.admin_client(limited=True)
        response = client.get("/api/miniapp/payroll/operators")
        self.assertEqual(response.status_code, 403, response.get_data(as_text=True))
        data = response.get_json()
        self.assertFalse(data["ok"])
        self.assertEqual(data["error"], "can_manage_payroll_disabled")

    def insert_income(self, amount, status="approved", entry_type="standard", occurred_at=None):
        return pg_exec(
            """INSERT INTO income_entries
               (operator_id, model_id, entry_type, entry_subtype, amount, status, source, occurred_at, meta_json)
               VALUES (%s, %s, %s, %s, %s, %s, 'operator', %s, '{}'::jsonb)
               RETURNING *""",
            (
                self.operator["id"],
                self.model["id"],
                entry_type,
                "autotest",
                amount,
                status,
                occurred_at or datetime.now(timezone.utc),
            ),
        )

    def insert_notification(self, entry, *, cancel=False):
        payload = {
            "entry_id": str(entry["id"]),
            "amount": float(entry["amount"]),
            "model": self.model["name"],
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
               VALUES ('payment_confirmation', 'income_entry', %s, %s, 'new', %s, 'autotest body', %s::jsonb)
               RETURNING *""",
            (entry["id"], self.operator["id"], f"{TEST_PREFIX}_NOTIFICATION", json.dumps(payload)),
        )

    def test_income_cents_and_admin_backfill_are_persisted(self):
        client = self.admin_client()
        response = client.post(
            "/api/miniapp/income",
            json={
                "operator_id": str(self.operator["id"]),
                "model_name": self.model["name"],
                "entry_type": "standard",
                "entry_subtype": "standard",
                "amount": 100.50,
            },
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        self.assertTrue(data["ok"])
        self.assertAlmostEqual(_as_float(data["entry"]["amount"]), 100.50)

        listed = client.get("/api/miniapp/income").get_json()
        row = next(x for x in listed["entries"] if x["id"] == data["entry"]["id"])
        self.assertEqual(row["status"], "approved")
        self.assertAlmostEqual(_as_float(row["amount"]), 100.50)

    def test_platform_income_keeps_platform_and_rejects_unknown(self):
        # Spec item 2: Fansly is a 'standard' entry with its platform in entry_subtype; OnlyFans stays empty.
        client = self.admin_client()
        base = {"operator_id": str(self.operator["id"]), "model_name": self.model["name"], "entry_type": "standard"}
        fansly = client.post("/api/miniapp/income", json={**base, "entry_subtype": "fansly", "amount": 10.10})
        self.assertEqual(fansly.status_code, 200, fansly.get_data(as_text=True))
        self.assertEqual(fansly.get_json()["entry"]["entry_subtype"], "Fansly")
        of = client.post("/api/miniapp/income", json={**base, "entry_subtype": "OnlyFans", "amount": 10.20})
        self.assertEqual(of.status_code, 200, of.get_data(as_text=True))
        self.assertEqual(of.get_json()["entry"]["entry_subtype"] or "", "")
        bad = client.post("/api/miniapp/income", json={**base, "entry_subtype": "NoSuchPlatform", "amount": 10.30})
        self.assertEqual((bad.status_code, bad.get_json()["error"]), (400, "platform_not_found"))

    def test_approve_reject_and_double_approve_are_safe(self):
        client = self.admin_client()
        entry = self.insert_income(25.25, status="pending_admin", entry_type="alt")
        notif = self.insert_notification(entry)

        approved = client.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
        self.assertEqual(approved.status_code, 200, approved.get_data(as_text=True))
        self.assertEqual(pg_one("SELECT status FROM income_entries WHERE id=%s", (entry["id"],))["status"], "approved")
        self.assertEqual(pg_one("SELECT status FROM admin_notifications WHERE id=%s", (notif["id"],))["status"], "approved")

        second = client.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
        self.assertEqual(second.status_code, 409)

        rejected_entry = self.insert_income(33.33, status="pending_admin", entry_type="alt")
        rejected_notif = self.insert_notification(rejected_entry)
        # Spec item 25: no reason -> refused, nothing changes.
        no_reason = client.post(f"/api/miniapp/admin/notifications/{rejected_notif['id']}/reject", json={"comment": "test"})
        self.assertEqual(no_reason.status_code, 400, no_reason.get_data(as_text=True))
        self.assertEqual(pg_one("SELECT status FROM income_entries WHERE id=%s", (rejected_entry["id"],))["status"], "pending_admin")
        rejected = client.post(
            f"/api/miniapp/admin/notifications/{rejected_notif['id']}/reject",
            json={"reason": "amount_mismatch", "comment": "test"},
        )
        self.assertEqual(rejected.status_code, 200, rejected.get_data(as_text=True))
        meta = pg_one("SELECT meta_json FROM income_entries WHERE id=%s", (rejected_entry["id"],))["meta_json"]
        self.assertEqual(meta["rejection"]["code"], "amount_mismatch")
        self.assertEqual(meta["rejection"]["text"], "Сумма не сходится: test")
        self.assertEqual(pg_one("SELECT status FROM income_entries WHERE id=%s", (rejected_entry["id"],))["status"], "rejected")
        self.assertEqual(pg_one("SELECT status FROM admin_notifications WHERE id=%s", (rejected_notif["id"],))["status"], "rejected")

    def test_cancel_flow_deletes_income_after_admin_approval(self):
        op_client = self.operator_client()
        admin_client = self.admin_client()
        entry = self.insert_income(44.44, status="approved")

        cancel = op_client.post(f"/api/miniapp/income/{entry['id']}/cancel", json={"comment": "autotest cancel"})
        self.assertEqual(cancel.status_code, 200, cancel.get_data(as_text=True))
        self.assertEqual(pg_one("SELECT status FROM income_entries WHERE id=%s", (entry["id"],))["status"], "cancel_requested")

        notif = pg_one(
            """SELECT * FROM admin_notifications
               WHERE related_entity_id=%s AND status='new'
               ORDER BY created_at DESC LIMIT 1""",
            (entry["id"],),
        )
        self.assertIsNotNone(notif)
        approved = admin_client.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
        self.assertEqual(approved.status_code, 200, approved.get_data(as_text=True))
        self.assertIsNone(pg_one("SELECT id FROM income_entries WHERE id=%s", (entry["id"],)))

    def test_payroll_current_and_closed_period_payouts(self):
        admin_client = self.admin_client()
        op_client = self.operator_client()
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.25, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.25""",
            (self.operator["id"], self.model["id"], self.admin["id"]),
        )
        current = payroll_period_for()
        previous = previous_payroll_periods(count=1)[0]
        current_income = self.insert_income(100.50, occurred_at=current["from"] + timedelta(hours=2))
        previous_income = self.insert_income(200.25, occurred_at=previous["from"] + timedelta(hours=2))

        mine = op_client.get("/api/miniapp/payroll/me").get_json()
        self.assertTrue(mine["ok"])
        self.assertAlmostEqual(_as_float(mine["payroll"]["revenue_amount"]), 100.50)
        self.assertGreaterEqual(_as_float(mine["payroll"]["total_amount"]), 0.0)
        self.assertAlmostEqual(
            _as_float(mine["payroll"]["base_amount"]),
            _as_float(mine["payroll"]["total_amount"]),
        )

        history = admin_client.get(f"/api/miniapp/payroll/operators/{self.operator['id']}/history").get_json()
        pending = [p for p in history["payouts"] if p["status"] == "pending" and p["period_label"] == previous["label"]]
        self.assertTrue(pending, history)
        self.assertAlmostEqual(_as_float(pending[0]["revenue_amount"]), 200.25)

        paid = admin_client.post(
            f"/api/miniapp/payroll/operators/{self.operator['id']}/pay",
            json={"payout_id": pending[0]["id"]},
        )
        self.assertEqual(paid.status_code, 200, paid.get_data(as_text=True))
        paid_again = admin_client.post(
            f"/api/miniapp/payroll/operators/{self.operator['id']}/pay",
            json={"payout_id": pending[0]["id"]},
        )
        self.assertEqual(paid_again.status_code, 409)

    def test_operator_payout_bonus_assign_pay_and_operator_visibility(self):
        admin_client = self.admin_client()
        op_client = self.operator_client()
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.20, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.20""",
            (self.operator["id"], self.model["id"], self.admin["id"]),
        )
        previous = previous_payroll_periods(count=1)[0]
        self.insert_income(150.00, occurred_at=previous["from"] + timedelta(hours=2))

        history = admin_client.get(f"/api/miniapp/payroll/operators/{self.operator['id']}/history").get_json()
        pending = [p for p in history["payouts"] if p["status"] == "pending" and p["period_label"] == previous["label"]]
        self.assertTrue(pending, history)
        payout_id = pending[0]["id"]
        salary_before = _as_float(pending[0].get("base_amount") or pending[0].get("total_amount"))
        revenue_before = _as_float(pending[0].get("revenue_amount"))

        bonus_resp = admin_client.put(
            f"/api/miniapp/payroll/operators/{self.operator['id']}/payouts/{payout_id}/bonus",
            json={"bonus_mode": "percent", "bonus_value": 0.10},
        )
        self.assertEqual(bonus_resp.status_code, 200, bonus_resp.get_data(as_text=True))
        bonus_data = bonus_resp.get_json()
        self.assertTrue(bonus_data["ok"])
        payout = bonus_data["payout"]
        bonus_amount = _as_float(payout["bonus_amount"])
        self.assertAlmostEqual(_as_float(payout["base_amount"]), salary_before)
        self.assertAlmostEqual(bonus_amount, round(revenue_before * 0.10, 2))
        self.assertAlmostEqual(
            _as_float(payout["total_amount"]),
            round(salary_before + revenue_before * 0.10, 2),
        )

        paid = admin_client.post(
            f"/api/miniapp/payroll/operators/{self.operator['id']}/pay",
            json={"payout_id": payout_id},
        )
        self.assertEqual(paid.status_code, 200, paid.get_data(as_text=True))

        notif = pg_one(
            """SELECT * FROM admin_notifications
               WHERE operator_id=%s AND payload_json->>'kind'='payroll_paid'
               ORDER BY created_at DESC LIMIT 1""",
            (self.operator["id"],),
        )
        self.assertIsNotNone(notif)

        mine = op_client.get("/api/miniapp/payroll/me").get_json()
        self.assertTrue(mine["ok"])
        paid_rows = [p for p in mine["payouts"] if str(p.get("id")) == str(payout_id)]
        self.assertTrue(paid_rows)
        visible = _as_float(paid_rows[0].get("operator_visible_amount") or paid_rows[0].get("display_amount"))
        self.assertAlmostEqual(visible, salary_before)
        self.assertNotIn("bonus_amount", paid_rows[0])

    def test_operator_bonus_percent_uses_revenue_not_salary(self):
        admin_client = self.admin_client()
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.20, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.20""",
            (self.operator["id"], self.model["id"], self.admin["id"]),
        )
        previous = previous_payroll_periods(count=1)[0]
        self.insert_income(150.00, occurred_at=previous["from"] + timedelta(hours=2))

        history = admin_client.get(f"/api/miniapp/payroll/operators/{self.operator['id']}/history").get_json()
        pending = [p for p in history["payouts"] if p["status"] == "pending" and p["period_label"] == previous["label"]]
        self.assertTrue(pending, history)
        payout = pending[0]
        revenue = _as_float(payout.get("revenue_amount"))
        salary_base = _as_float(payout.get("base_amount"))
        self.assertAlmostEqual(revenue, 150.00, places=2)
        self.assertAlmostEqual(salary_base, 30.00, places=2)

        bonus_resp = admin_client.put(
            f"/api/miniapp/payroll/operators/{self.operator['id']}/payouts/{payout['id']}/bonus",
            json={"bonus_mode": "percent", "bonus_value": 0.05},
        )
        self.assertEqual(bonus_resp.status_code, 200, bonus_resp.get_data(as_text=True))
        bonus_amount = _as_float(bonus_resp.get_json()["payout"]["bonus_amount"])
        self.assertAlmostEqual(bonus_amount, 7.50, places=2)
        self.assertAlmostEqual(bonus_amount, round(revenue * 0.05, 2))
        self.assertNotAlmostEqual(bonus_amount, round(salary_base * 0.05, 2))


    def test_model_payout_periods_and_pay(self):
        admin_client = self.admin_client()
        pg_exec(
            """INSERT INTO miniapp_model_payout_settings (model_id, payout_percent, updated_by_user_id)
               VALUES (%s, 0.10, %s)
               ON CONFLICT (model_id) DO UPDATE SET payout_percent=0.10""",
            (self.model["id"], self.admin["id"]),
        )
        previous = previous_payroll_periods(count=1)[0]
        self.insert_income(300.30, occurred_at=previous["from"] + timedelta(hours=3))

        history = admin_client.get(f"/api/miniapp/payroll/models/{self.model['id']}/history").get_json()
        pending = [p for p in history["payouts"] if p["status"] == "pending" and p["period_label"] == previous["label"]]
        self.assertTrue(pending, history)
        self.assertAlmostEqual(_as_float(pending[0]["total_amount"]), 30.03)

        paid = admin_client.post(
            f"/api/miniapp/payroll/models/{self.model['id']}/pay",
            json={"payout_id": pending[0]["id"]},
        )
        self.assertEqual(paid.status_code, 200, paid.get_data(as_text=True))

    def test_early_batch_materialize_cancel_partial_pay(self):
        admin_client = self.admin_client()
        current = payroll_period_for()
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.20, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.20""",
            (self.operator["id"], self.model["id"], self.admin["id"]),
        )
        op2_user = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, status)
               VALUES (990000102, 'operator', %s, 'autotest_operator2', 'active')
               RETURNING *""",
            (f"{TEST_PREFIX}_OP2_USER",),
        )
        op2 = pg_exec(
            """INSERT INTO operators
               (user_id, telegram_username, display_name, joined_at, salary_percent, bonus_percent, is_active)
               VALUES (%s, 'autotest_operator2', %s, now()::date, 0.25, 0, true)
               RETURNING *""",
            (op2_user["id"], f"{TEST_PREFIX}_OPERATOR2"),
        )
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.20, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.20""",
            (op2["id"], self.model["id"], self.admin["id"]),
        )
        try:
            self.insert_income(100.00, occurred_at=current["from"] + timedelta(hours=2))
            pg_exec(
                """INSERT INTO income_entries
                   (operator_id, model_id, entry_type, entry_subtype, amount, status, source, occurred_at, meta_json)
                   VALUES (%s, %s, 'standard', 'autotest', %s, 'approved', 'operator', %s, '{}'::jsonb)""",
                (op2["id"], self.model["id"], 80.00, current["from"] + timedelta(hours=3)),
            )

            batch_resp = admin_client.post(
                "/api/miniapp/payroll/bulk/materialize-early-batch",
                json={
                    "kind": "operators",
                    "entity_ids": [str(self.operator["id"]), str(op2["id"])],
                },
            )
            self.assertEqual(batch_resp.status_code, 200, batch_resp.get_data(as_text=True))
            batch_data = batch_resp.get_json()
            self.assertTrue(batch_data["ok"])
            batch_id = batch_data["batch_id"]
            self.assertEqual(len(batch_data["payouts"]), 2)
            self.assertEqual(
                {p.get("early_batch_id") for p in batch_data["payouts"]},
                {batch_id},
            )
            for payout in batch_data["payouts"]:
                self.assertTrue(payout.get("is_early"))

            bulk = admin_client.get("/api/miniapp/payroll/bulk?kind=operators").get_json()
            self.assertTrue(bulk["ok"])
            early_ids = {str(c.get("entity_id")) for c in bulk.get("early_candidates") or []}
            self.assertNotIn(str(self.operator["id"]), early_ids)
            self.assertNotIn(str(op2["id"]), early_ids)

            cancel_resp = admin_client.post(
                "/api/miniapp/payroll/bulk/cancel-early-batch",
                json={"kind": "operators", "batch_id": batch_id},
            )
            self.assertEqual(cancel_resp.status_code, 200, cancel_resp.get_data(as_text=True))
            self.assertEqual(cancel_resp.get_json().get("removed_count"), 2)

            batch_resp2 = admin_client.post(
                "/api/miniapp/payroll/bulk/materialize-early-batch",
                json={
                    "kind": "operators",
                    "entity_ids": [str(self.operator["id"]), str(op2["id"])],
                },
            )
            self.assertEqual(batch_resp2.status_code, 200, batch_resp2.get_data(as_text=True))
            batch_data2 = batch_resp2.get_json()
            payout_ids = [p["payout_id"] for p in batch_data2["payouts"]]
            self.assertEqual(len(payout_ids), 2)

            pay_resp = admin_client.post(
                "/api/miniapp/payroll/bulk/pay",
                json={"kind": "operators", "payout_ids": [payout_ids[0]]},
            )
            self.assertEqual(pay_resp.status_code, 200, pay_resp.get_data(as_text=True))
            self.assertEqual(pay_resp.get_json().get("paid_count"), 1)

            pending_rows = pg_fetch(
                """SELECT id, payload_json->>'status' AS st
                   FROM miniapp_operator_payouts
                   WHERE payload_json->>'early_batch_id'=%s""",
                (batch_data2["batch_id"],),
            )
            statuses = {r["st"] for r in pending_rows}
            self.assertIn("paid", statuses)
            self.assertIn("pending", statuses)

            cancel_blocked = admin_client.post(
                "/api/miniapp/payroll/bulk/cancel-early-batch",
                json={"kind": "operators", "batch_id": batch_data2["batch_id"]},
            )
            self.assertEqual(cancel_blocked.status_code, 409)
            self.assertEqual(cancel_blocked.get_json().get("error"), "batch_has_paid_rows")

            history = admin_client.get(
                f"/api/miniapp/payroll/operators/{self.operator['id']}/history"
            ).get_json()
            paid_early = [
                p
                for p in history.get("payouts") or []
                if p.get("is_early") and p.get("status") == "paid"
            ]
            self.assertTrue(paid_early)
        finally:
            pg_exec("DELETE FROM miniapp_operator_payouts WHERE operator_id=%s", (op2["id"],))
            pg_exec(
                """DELETE FROM income_entries WHERE operator_id=%s OR model_id=%s""",
                (op2["id"], self.model["id"]),
            )
            pg_exec("DELETE FROM operators WHERE id=%s", (op2["id"],))
            pg_exec("DELETE FROM app_users WHERE id=%s", (op2_user["id"],))

    def test_split_income_batch_approve_updates_both_entries(self):
        admin_client = self.admin_client()
        op2_user = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, status)
               VALUES (990000103, 'operator', %s, 'autotest_operator3', 'active')
               RETURNING *""",
            (f"{TEST_PREFIX}_OP3_USER",),
        )
        op2 = pg_exec(
            """INSERT INTO operators
               (user_id, telegram_username, display_name, joined_at, salary_percent, bonus_percent, is_active)
               VALUES (%s, 'autotest_operator3', %s, now()::date, 0.25, 0, true)
               RETURNING *""",
            (op2_user["id"], f"{TEST_PREFIX}_OPERATOR3"),
        )
        pg_exec(
            """INSERT INTO miniapp_team_members
               (team_id, operator_id, role, is_primary, is_active, joined_at, payload_json)
               VALUES (%s, %s, 'operator', true, true, now(), '{}'::jsonb)
               ON CONFLICT DO NOTHING""",
            (self.test_team["id"], op2["id"]),
        )
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.20, %s), (%s, %s, 0.20, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.20""",
            (
                self.operator["id"],
                self.model["id"],
                self.admin["id"],
                op2["id"],
                self.model["id"],
                self.admin["id"],
            ),
        )
        try:
            created = admin_client.post(
                "/api/miniapp/income",
                json={
                    "operator_id": str(self.operator["id"]),
                    "model_name": self.model["name"],
                    "entry_type": "standard",
                    "entry_subtype": "standard",
                    "amount": 1000.0,
                    "split": True,
                    "split_with_operator_id": str(op2["id"]),
                    "submit_for_review": True,
                },
            )
            self.assertEqual(created.status_code, 200, created.get_data(as_text=True))
            body = created.get_json()
            self.assertTrue(body.get("ok"))
            self.assertEqual(len(body.get("entries") or []), 2)

            notif = pg_one(
                """SELECT * FROM admin_notifications
                   WHERE operator_id=%s AND status='new' AND payload_json->>'kind'='split_income_review'
                   ORDER BY created_at DESC LIMIT 1""",
                (self.operator["id"],),
            )
            self.assertIsNotNone(notif)
            payload = notif.get("payload_json") or {}
            if isinstance(payload, str):
                payload = json.loads(payload)
            self.assertEqual(payload.get("kind"), "split_income_review")

            approved = admin_client.post(
                f"/api/miniapp/admin/notifications/{notif['id']}/approve",
                json={},
            )
            self.assertEqual(approved.status_code, 200, approved.get_data(as_text=True))

            rows = pg_fetch(
                """SELECT id, operator_id, status, amount, meta_json
                   FROM income_entries
                   WHERE meta_json->'split'->>'group_id' = %s""",
                (body.get("split_group_id"),),
            )
            self.assertEqual(len(rows), 2)
            for row in rows:
                self.assertEqual(row["status"], "approved")
                self.assertAlmostEqual(_as_float(row["amount"]), 500.0)

            listed = admin_client.get("/api/miniapp/income").get_json()
            approved_ids = {
                str(e["id"])
                for e in listed.get("entries") or []
                if e.get("status") == "approved"
            }
            self.assertEqual(len(approved_ids.intersection({str(r["id"]) for r in rows})), 2)
        finally:
            pg_exec("DELETE FROM miniapp_operator_payouts WHERE operator_id=%s", (op2["id"],))
            pg_exec("DELETE FROM income_entries WHERE operator_id=%s", (op2["id"],))
            pg_exec("DELETE FROM operators WHERE id=%s", (op2["id"],))
            pg_exec("DELETE FROM app_users WHERE id=%s", (op2_user["id"],))

    def test_income_delete_permission_and_hard_delete(self):
        limited = self.admin_client(limited=True)
        pg_exec(
            """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, can_delete_income, updated_by_user_id)
               VALUES (%s, true, true, false, %s)
               ON CONFLICT (user_id) DO UPDATE
               SET can_delete_income=false, can_approve=true""",
            (self.no_approve_admin["id"], self.admin["id"]),
        )
        entry = self.insert_income(77.77, status="approved", entry_type="standard")
        denied = limited.post(f"/api/miniapp/income/{entry['id']}/delete", json={})
        self.assertEqual(denied.status_code, 403)

        pg_exec(
            """UPDATE miniapp_admin_settings SET can_delete_income=true WHERE user_id=%s""",
            (self.no_approve_admin["id"],),
        )
        ok = limited.post(f"/api/miniapp/income/{entry['id']}/delete", json={})
        self.assertEqual(ok.status_code, 200, ok.get_data(as_text=True))
        self.assertTrue(ok.get_json().get("ok"))
        gone = pg_one("SELECT id FROM income_entries WHERE id=%s", (entry["id"],))
        self.assertIsNone(gone)

    def test_payroll_adjustments_shrink_on_income_delete(self):
        from uuid import uuid4

        from app.services.payroll_service import (
            model_period_calc,
            operator_period_calc,
            payroll_period_for,
            reconcile_payroll_after_income_change,
        )

        period = payroll_period_for()
        occurred = period["from"] + timedelta(hours=2)
        op_id = str(self.operator["id"])
        model_id = str(self.model["id"])
        pg_exec(
            """INSERT INTO miniapp_admin_settings
               (user_id, notifications_enabled, can_approve, can_delete_income, updated_by_user_id)
               VALUES (%s, true, true, true, %s)
               ON CONFLICT (user_id) DO UPDATE SET can_delete_income=true""",
            (self.admin["id"], self.admin["id"]),
        )
        pg_exec(
            """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id)
               VALUES (%s, %s, 0.20, %s)
               ON CONFLICT (operator_id, model_id) DO UPDATE SET payout_percent=0.20""",
            (op_id, model_id, self.admin["id"]),
        )
        pg_exec(
            """INSERT INTO miniapp_model_payout_settings
               (model_id, payout_percent, updated_by_user_id)
               VALUES (%s, 0.25, %s)
               ON CONFLICT (model_id) DO UPDATE SET payout_percent=0.25""",
            (model_id, self.admin["id"]),
        )
        pg_exec("DELETE FROM miniapp_operator_payouts WHERE operator_id=%s", (op_id,))
        pg_exec("DELETE FROM miniapp_model_payouts WHERE model_id=%s", (model_id,))
        pg_exec(
            "DELETE FROM income_entries WHERE operator_id=%s AND model_id=%s",
            (op_id, model_id),
        )
        try:
            self.insert_income(100.0, occurred_at=occurred)
            op_calc = operator_period_calc(op_id, period)
            model_calc = model_period_calc(model_id, period)
            paid_payload = json.dumps(
                {
                    "period_kind": "semimonthly",
                    "period_label": period.get("label") or "",
                    "period_no": period.get("period_no") or 0,
                    "status": "paid",
                }
            )
            pg_exec(
                """INSERT INTO miniapp_operator_payouts
                   (id, operator_id, period_from, period_to, revenue_amount,
                    base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
                    goal_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,0,0,%s,0,%s,0,%s,%s::jsonb)""",
                (
                    str(uuid4()),
                    op_id,
                    period["from"],
                    period["to"],
                    op_calc.get("revenue_amount") or 0,
                    op_calc.get("base_amount") or 0,
                    op_calc.get("total_amount") or 0,
                    self.admin["id"],
                    paid_payload,
                ),
            )
            pg_exec(
                """INSERT INTO miniapp_model_payouts
                   (id, model_id, period_from, period_to, revenue_amount,
                    payout_percent, total_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb)""",
                (
                    str(uuid4()),
                    model_id,
                    period["from"],
                    period["to"],
                    model_calc.get("revenue_amount") or 0,
                    model_calc.get("payout_percent") or 0,
                    model_calc.get("total_amount") or 0,
                    self.admin["id"],
                    paid_payload,
                ),
            )

            late_entry = self.insert_income(50.0, occurred_at=occurred + timedelta(minutes=5))
            reconcile_payroll_after_income_change(operator_ids=[op_id], model_ids=[model_id])

            op_adj = pg_one(
                """SELECT total_amount FROM miniapp_operator_payouts
                   WHERE operator_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly_adjustment'
                     AND COALESCE(payload_json->>'status','pending')='pending'""",
                (op_id, period["from"], period["to"]),
            )
            model_adj = pg_one(
                """SELECT total_amount FROM miniapp_model_payouts
                   WHERE model_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly_adjustment'
                     AND COALESCE(payload_json->>'status','pending')='pending'""",
                (model_id, period["from"], period["to"]),
            )
            self.assertIsNotNone(op_adj)
            self.assertIsNotNone(model_adj)
            self.assertAlmostEqual(_as_float(op_adj["total_amount"]), 10.0)
            self.assertAlmostEqual(_as_float(model_adj["total_amount"]), 12.5)

            deleted = self.admin_client().post(
                f"/api/miniapp/income/{late_entry['id']}/delete",
                json={},
            )
            self.assertEqual(deleted.status_code, 200, deleted.get_data(as_text=True))

            op_adj_after = pg_one(
                """SELECT id FROM miniapp_operator_payouts
                   WHERE operator_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly_adjustment'
                     AND COALESCE(payload_json->>'status','pending')='pending'""",
                (op_id, period["from"], period["to"]),
            )
            model_adj_after = pg_one(
                """SELECT id FROM miniapp_model_payouts
                   WHERE model_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly_adjustment'
                     AND COALESCE(payload_json->>'status','pending')='pending'""",
                (model_id, period["from"], period["to"]),
            )
            self.assertIsNone(op_adj_after)
            self.assertIsNone(model_adj_after)
        finally:
            pg_exec("DELETE FROM miniapp_operator_payouts WHERE operator_id=%s", (op_id,))
            pg_exec("DELETE FROM miniapp_model_payouts WHERE model_id=%s", (model_id,))
            pg_exec(
                "DELETE FROM income_entries WHERE operator_id=%s AND model_id=%s",
                (op_id, model_id),
            )

    def test_admin_notification_and_approve_permissions(self):
        limited = self.admin_client(limited=True)
        entry = self.insert_income(55.55, status="pending_admin", entry_type="alt")
        notif = self.insert_notification(entry)

        listed = limited.get("/api/miniapp/admin/notifications").get_json()
        self.assertTrue(listed["ok"])
        self.assertFalse(listed["can_approve"])
        self.assertTrue(any(n["id"] == str(notif["id"]) for n in listed["notifications"]))

        denied = limited.post(f"/api/miniapp/admin/notifications/{notif['id']}/approve", json={})
        self.assertEqual(denied.status_code, 403)

        pg_exec(
            """UPDATE miniapp_admin_settings
               SET notifications_enabled=false, can_approve=false
               WHERE user_id=%s""",
            (self.no_approve_admin["id"],),
        )
        hidden = limited.get("/api/miniapp/admin/notifications").get_json()
        self.assertTrue(hidden["ok"])
        self.assertFalse(hidden["notifications_enabled"])
        self.assertEqual(hidden["notifications"], [])

    def test_shift_submission_approval_and_session_duration(self):
        op_client = self.operator_client()
        admin_client = self.admin_client()
        base = datetime.now(timezone.utc).date() + timedelta(days=3)
        dates = [(base + timedelta(days=i)).isoformat() for i in range(9)]

        submitted = op_client.post("/api/miniapp/shifts/submissions", json={"dates": dates})
        self.assertEqual(submitted.status_code, 200, submitted.get_data(as_text=True))
        submission_id = submitted.get_json()["submission"]["id"]
        planned = pg_fetch("SELECT * FROM shift_assignments WHERE submission_id=%s", (submission_id,))
        self.assertEqual(len(planned), 9)

        approved = admin_client.post(f"/api/miniapp/shifts/submissions/{submission_id}/approve", json={})
        self.assertEqual(approved.status_code, 200, approved.get_data(as_text=True))
        approved_assignments = pg_fetch(
            "SELECT * FROM shift_assignments WHERE submission_id=%s AND status='approved'",
            (submission_id,),
        )
        self.assertEqual(len(approved_assignments), 9)

        opened = op_client.post("/api/miniapp/shifts/session/open", json={})
        self.assertEqual(opened.status_code, 200, opened.get_data(as_text=True))
        session_id = opened.get_json()["session"]["id"]
        pg_exec("UPDATE shift_sessions SET started_at=now() - interval '75 minutes' WHERE id=%s", (session_id,))
        closed = op_client.post("/api/miniapp/shifts/session/close", json={})
        self.assertEqual(closed.status_code, 200, closed.get_data(as_text=True))
        self.assertGreaterEqual(int(closed.get_json()["session"]["duration_minutes"]), 74)

    def test_model_delete_deactivates_and_blocks_new_income(self):
        admin_client = self.admin_client()
        deleted = admin_client.delete(f"/api/miniapp/models/{self.model['id']}")
        self.assertEqual(deleted.status_code, 200, deleted.get_data(as_text=True))
        self.assertFalse(deleted.get_json()["model"]["is_active"])

        blocked = admin_client.post(
            "/api/miniapp/income",
            json={
                "operator_id": str(self.operator["id"]),
                "model_name": self.model["name"],
                "entry_type": "standard",
                "entry_subtype": "standard",
                "amount": 10,
            },
        )
        self.assertEqual(blocked.status_code, 404)

    def test_operator_crud_and_deactivated_listing(self):
        admin_client = self.admin_client()

        created = admin_client.post(
            "/api/miniapp/operators",
            json={
                "display_name": f"{TEST_PREFIX}_EXTRA_OPERATOR",
                "avatar_color": "#123456",
                "other_contact": "extra-contact",
                "note": "extra-note",
            },
        )
        self.assertEqual(created.status_code, 200, created.get_data(as_text=True))
        operator = created.get_json()["operator"]
        self.assertEqual(operator["display_name"], f"{TEST_PREFIX}_EXTRA_OPERATOR")

        updated = admin_client.put(
            f"/api/miniapp/operators/{operator['id']}",
            json={"display_name": f"{TEST_PREFIX}_EXTRA_OPERATOR_2", "note": "updated-note"},
        )
        self.assertEqual(updated.status_code, 200, updated.get_data(as_text=True))
        self.assertEqual(updated.get_json()["operator"]["display_name"], f"{TEST_PREFIX}_EXTRA_OPERATOR_2")

        deactivated = admin_client.delete(f"/api/miniapp/operators/{operator['id']}")
        self.assertEqual(deactivated.status_code, 200, deactivated.get_data(as_text=True))
        row = pg_one("SELECT is_active FROM operators WHERE id=%s", (operator["id"],))
        self.assertFalse(bool(row["is_active"]))

        listed = admin_client.get("/api/miniapp/operators/deactivated")
        self.assertEqual(listed.status_code, 200, listed.get_data(as_text=True))
        self.assertTrue(any(str(item["id"]) == str(operator["id"]) for item in listed.get_json()["operators"]))

    def test_model_crud(self):
        admin_client = self.admin_client()

        created = admin_client.post(
            "/api/miniapp/models",
            json={
                "name": f"{TEST_PREFIX}_EXTRA_MODEL",
                "telegram_contact": "@extra_model",
                "note": "model-note",
            },
        )
        self.assertEqual(created.status_code, 200, created.get_data(as_text=True))
        model = created.get_json()["model"]
        self.assertEqual(model["name"], f"{TEST_PREFIX}_EXTRA_MODEL")

        updated = admin_client.put(
            f"/api/miniapp/models/{model['id']}",
            json={"name": f"{TEST_PREFIX}_EXTRA_MODEL_2", "note": "updated-model-note"},
        )
        self.assertEqual(updated.status_code, 200, updated.get_data(as_text=True))
        self.assertEqual(updated.get_json()["model"]["name"], f"{TEST_PREFIX}_EXTRA_MODEL_2")

        deleted = admin_client.delete(f"/api/miniapp/models/{model['id']}")
        self.assertEqual(deleted.status_code, 200, deleted.get_data(as_text=True))
        row = pg_one("SELECT is_active FROM models WHERE id=%s", (model["id"],))
        self.assertFalse(bool(row["is_active"]))

    def test_payment_requisites_are_admin_managed_and_required_for_alt_income(self):
        admin_client = self.admin_client()
        op_client = self.operator_client()

        created = admin_client.post(
            "/api/miniapp/payment-requisites",
            json={
                "payment_type": "paypal",
                "title": f"{TEST_PREFIX}_PAYPAL",
                "value": "autotest@example.test",
            },
        )
        self.assertEqual(created.status_code, 200, created.get_data(as_text=True))
        req = created.get_json()["requisite"]

        listed = op_client.get("/api/miniapp/payment-requisites").get_json()
        self.assertTrue(any(r["id"] == req["id"] for r in listed["requisites"]))

        no_req = op_client.post(
            "/api/miniapp/income",
            json={
                "model_name": self.model["name"],
                "entry_type": "alt",
                "entry_subtype": "PayPal",
                "amount": 12.34,
                "note": "paypal_sender:Tester",
                "late_income": True,
                "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        self.assertEqual(no_req.status_code, 400)
        self.assertEqual(no_req.get_json()["error"], "requisite_required")

        saved = op_client.post(
            "/api/miniapp/income",
            json={
                "model_name": self.model["name"],
                "entry_type": "alt",
                "entry_subtype": "PayPal",
                "amount": 12.34,
                "note": "paypal_sender:Tester",
                "requisite_id": req["id"],
                "late_income": True,
                "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        self.assertEqual(saved.status_code, 200, saved.get_data(as_text=True))
        meta = saved.get_json()["entry"]["meta_json"]
        self.assertEqual(meta["requisite"]["value"], "autotest@example.test")

        deleted = admin_client.delete(f"/api/miniapp/payment-requisites/{req['id']}")
        self.assertEqual(deleted.status_code, 200, deleted.get_data(as_text=True))
        stale = op_client.post(
            "/api/miniapp/income",
            json={
                "model_name": self.model["name"],
                "entry_type": "alt",
                "entry_subtype": "PayPal",
                "amount": 56.78,
                "note": "paypal_sender:Tester",
                "requisite_id": req["id"],
                "late_income": True,
                "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.get_json()["error"], "requisite_not_active")

    def test_crypto_requisites_allow_multiple_wallets_in_one_network(self):
        admin_client = self.admin_client()
        op_client = self.operator_client()

        created = []
        for idx, value in enumerate(("TTEST_WALLET_ONE", "TTEST_WALLET_TWO"), start=1):
            resp = admin_client.post(
                "/api/miniapp/payment-requisites",
                json={
                    "payment_type": "crypto",
                    "network": "USDT TRC20",
                    "title": f"{TEST_PREFIX}_USDT_{idx}",
                    "value": value,
                },
            )
            self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
            created.append(resp.get_json()["requisite"])

        listed = op_client.get("/api/miniapp/payment-requisites").get_json()["requisites"]
        usdt_rows = [
            r for r in listed
            if r["payment_type"] == "crypto"
            and r["network"] == "USDT TRC 20"
            and r["title"].startswith(f"{TEST_PREFIX}_USDT_")
        ]
        self.assertEqual(len(usdt_rows), 2)

        saved = op_client.post(
            "/api/miniapp/income",
            json={
                "model_name": self.model["name"],
                "entry_type": "alt",
                "entry_subtype": "USDT TRC 20",
                "amount": 25.50,
                "requisite_id": created[1]["id"],
                "late_income": True,
                "late_income_occurred_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        self.assertEqual(saved.status_code, 200, saved.get_data(as_text=True))
        meta = saved.get_json()["entry"]["meta_json"]
        self.assertEqual(meta["requisite"]["network"], "USDT TRC 20")
        self.assertEqual(meta["requisite"]["value"], "TTEST_WALLET_TWO")


    def test_default_payroll_percents_on_operator_and_model_create(self):
        admin_client = self.admin_client()
        active_models = pg_fetch("SELECT id FROM models WHERE is_active=true")
        active_model_count = len(active_models)

        created_op = admin_client.post(
            "/api/miniapp/operators",
            json={
                "telegram_id": 990000777,
                "display_name": f"{TEST_PREFIX}_NEW_OPERATOR",
            },
        )
        self.assertEqual(created_op.status_code, 200, created_op.get_data(as_text=True))
        op = created_op.get_json()["operator"]
        op_id = str(op["id"])

        op_settings = pg_fetch(
            """SELECT model_id, payout_percent
               FROM miniapp_operator_model_payout_settings
               WHERE operator_id=%s""",
            (op_id,),
        )
        self.assertEqual(len(op_settings), active_model_count)
        for row in op_settings:
            self.assertAlmostEqual(float(row["payout_percent"]), 0.20, places=4)

        created_model = admin_client.post(
            "/api/miniapp/models",
            json={"name": f"{TEST_PREFIX}_NEW_MODEL"},
        )
        self.assertEqual(created_model.status_code, 200, created_model.get_data(as_text=True))
        model = created_model.get_json()["model"]
        model_id = str(model["id"])

        model_setting = pg_one(
            "SELECT payout_percent FROM miniapp_model_payout_settings WHERE model_id=%s",
            (model_id,),
        )
        self.assertIsNotNone(model_setting)
        self.assertAlmostEqual(float(model_setting["payout_percent"]), 0.25, places=4)

        seeded_for_existing = pg_one(
            """SELECT payout_percent FROM miniapp_operator_model_payout_settings
               WHERE operator_id=%s AND model_id=%s""",
            (self.operator["id"], model_id),
        )
        self.assertIsNotNone(seeded_for_existing)
        self.assertAlmostEqual(float(seeded_for_existing["payout_percent"]), 0.20, places=4)

        seeded_for_new = pg_one(
            """SELECT payout_percent FROM miniapp_operator_model_payout_settings
               WHERE operator_id=%s AND model_id=%s""",
            (op_id, model_id),
        )
        self.assertIsNotNone(seeded_for_new)
        self.assertAlmostEqual(float(seeded_for_new["payout_percent"]), 0.20, places=4)

    def test_salary_screen_reflects_model_percent_after_update(self):
        client = self.admin_client()
        previous_period = previous_payroll_periods(count=1)[-1]
        occurred_at = previous_period["from"] + timedelta(hours=3)
        self.insert_income(31.99, occurred_at=occurred_at)

        updated = client.put(
            f"/api/miniapp/payroll/models/{self.model['id']}",
            json={"payout_percent": 0.30},
        )
        self.assertEqual(updated.status_code, 200, updated.get_data(as_text=True))

        response = client.get("/api/miniapp/screens/salary")
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        self.assertTrue(data["ok"])

        model_row = next((row for row in data.get("models", []) if str(row.get("model_id")) == str(self.model["id"])), None)
        self.assertIsNotNone(model_row)
        self.assertAlmostEqual(float(model_row["payout_percent"]), 0.30, places=4)
        self.assertGreater(float(model_row["pending_payouts_total"]), 0.0)



if __name__ == "__main__":
    unittest.main(verbosity=2)
