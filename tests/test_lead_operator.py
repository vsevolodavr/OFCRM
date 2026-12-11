"""Spec item 27, part 2: a teamlead (admin) can also be an operator in the same account (ofbot_test)."""

import unittest

from flask import Flask, session

from app.db.pg import pg_exec, pg_one
from app.services.lead_operator_service import lead_operator_map, set_lead_operator_payload

TG = 990000027


def _cleanup():
    u = pg_one("SELECT id FROM app_users WHERE telegram_id=%s", (TG,))
    if u:
        pg_exec("DELETE FROM miniapp_team_members WHERE operator_id IN (SELECT id FROM operators WHERE user_id=%s)", (u["id"],))
        pg_exec("DELETE FROM operators WHERE user_id=%s", (u["id"],))
        pg_exec("DELETE FROM app_users WHERE id=%s", (u["id"],))


def _admin():
    return pg_one(
        """INSERT INTO app_users (telegram_id, role, display_name, username, status)
           VALUES (%s, 'admin', 'AUTO_TEST_lead', 'auto_test_lead27', 'active') RETURNING *""",
        (TG,),
    )


class LeadOperatorTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_enable_and_disable(self):
        u = _admin()
        uid = str(u["id"])
        payload, status = set_lead_operator_payload(uid, {"enabled": True}, uid)
        self.assertEqual(status, 200, payload)
        op_id = payload["operator_id"]
        self.assertEqual(lead_operator_map().get(uid), op_id)
        # Enabling twice keeps the same operator row.
        self.assertEqual(set_lead_operator_payload(uid, {"enabled": True}, uid)[0]["operator_id"], op_id)

        payload, status = set_lead_operator_payload(uid, {"enabled": False}, uid)
        self.assertEqual(status, 200)
        self.assertNotIn(uid, lead_operator_map())
        row = pg_one("SELECT role, status FROM app_users WHERE id=%s", (uid,))
        self.assertEqual((row["role"], row["status"]), ("admin", "active"))  # admin account untouched
        self.assertFalse(pg_one("SELECT is_active FROM operators WHERE id=%s", (op_id,))["is_active"])

        # Re-enabling reactivates the same row (history kept).
        self.assertEqual(set_lead_operator_payload(uid, {"enabled": True}, uid)[0]["operator_id"], op_id)

    def test_only_admins(self):
        self.assertEqual(set_lead_operator_payload("00000000-0000-0000-0000-000000000000", {"enabled": True}, None)[1], 404)
        u = _admin()
        pg_exec("UPDATE app_users SET role='operator' WHERE id=%s", (u["id"],))
        self.assertEqual(set_lead_operator_payload(str(u["id"]), {"enabled": True}, None)[1], 400)

    def test_operator_mode_auth_payload(self):
        from app.web.miniapp_auth import _build_auth_response

        u = _admin()
        uid = str(u["id"])
        app = Flask(__name__)
        app.secret_key = "t"
        with app.test_request_context("/"):
            # Admin without operator row: no operator mode, flag ignored.
            session["ma_operator_mode"] = True
            r = _build_auth_response(u, None, True, TG)
            self.assertEqual((r["role"], r["can_operator_mode"], r["operator_mode"]), ("admin", False, False))
            self.assertNotIn("ma_operator_mode", session)

            op_id = set_lead_operator_payload(uid, {"enabled": True}, uid)[0]["operator_id"]
            op = pg_one("SELECT * FROM operators WHERE id=%s", (op_id,))
            r = _build_auth_response(u, op, True, TG)
            self.assertEqual((r["role"], r["can_operator_mode"], r["operator_mode"]), ("admin", True, False))
            session["ma_operator_mode"] = True
            r = _build_auth_response(u, op, True, TG)
            self.assertEqual((r["role"], r["operator_mode"], r["can_manage_payroll"]), ("operator", True, False))
            self.assertEqual(r["scope_role"], "operator")


if __name__ == "__main__":
    unittest.main()
