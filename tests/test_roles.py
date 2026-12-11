"""Spec item 27, part 3: roles (position + pay), people with/without login (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.services import role_service as svc
from app.services.admin_permissions import get_admin_permissions

P = "AUTO_TEST_role_"
TG = 990000127


def _cleanup():
    pg_exec("DELETE FROM miniapp_role_people WHERE name LIKE %s OR user_id IN (SELECT id FROM app_users WHERE telegram_id=%s)", (P + "%", TG))
    pg_exec("DELETE FROM miniapp_roles WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_admin_settings WHERE user_id IN (SELECT id FROM app_users WHERE telegram_id=%s)", (TG,))
    pg_exec("DELETE FROM app_users WHERE telegram_id=%s", (TG,))


def _role(name, **kw):
    payload, status = svc.create_role_payload({"name": P + name, **kw}, None, True)
    assert status == 200, payload
    return payload["role"]


def _admin():
    return str(pg_exec(
        "INSERT INTO app_users (telegram_id, role, display_name, status) VALUES (%s,'admin',%s,'active') RETURNING id",
        (TG, P + "lead"),
    )["id"])


class RoleTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_new_role_has_everything_off(self):
        r = _role("cm")
        self.assertEqual(r["pay_type"], "none")
        self.assertFalse(r["app_access"])
        self.assertFalse(any(r["permissions"].values()))

    def test_pay_rules_validated_and_normalised(self):
        r = _role("ads", pay_type="rate_percent", rate="500", percent_value="2.5", percent_base="agency")
        self.assertEqual((r["rate"], r["percent"]), (500.0, 0.025))
        self.assertEqual(r["summary"], "ставка $500.00 + 2.5% с агентства")
        # Rate only: % is dropped.
        r2 = svc.update_role_payload(r["id"], {"pay_type": "rate", "rate": 300}, None, True)[0]["role"]
        self.assertEqual((r2["rate"], r2["percent"]), (300.0, 0.0))
        bad = [
            {"pay_type": "x"}, {"pay_type": "rate", "rate": -1}, {"pay_type": "percent", "percent_value": 101},
            {"pay_type": "percent", "percent_value": 5, "percent_base": "team"},  # team needs an id
        ]
        for d in bad:
            self.assertEqual(svc.update_role_payload(r["id"], d, None, True)[1], 400, d)
        self.assertEqual(svc.create_role_payload({"name": ""}, None, True)[1], 400)
        self.assertEqual(svc.create_role_payload({"name": P + "ADS"}, None, True)[1], 409)  # name taken (case)

    def test_pay_needs_payroll_permission(self):
        self.assertEqual(svc.create_role_payload({"name": P + "x", "pay_type": "rate", "rate": 1}, None, False)[1], 403)
        r = _role("y")
        self.assertEqual(svc.update_role_payload(r["id"], {"name": P + "y2"}, None, False)[1], 200)
        roles = svc.list_payload(False)[0]["roles"]
        self.assertNotIn("rate", next(x for x in roles if x["id"] == r["id"]))

    def test_card_person_and_role_change_logged(self):
        r1, r2 = _role("a"), _role("b")
        pid = svc.create_person_payload({"name": P + "Ivan", "telegram_username": "@ivan", "role_id": r1["id"],
                                          "requisites": "USDT xyz"}, None, True)[0]["person_id"]
        p = next(x for x in svc.list_payload(True)[0]["people"] if x["id"] == pid)
        self.assertEqual((p["role_name"], p["telegram_username"], p["has_login"], p["requisites"]),
                         (P + "a", "ivan", False, "USDT xyz"))
        self.assertEqual(next(x for x in svc.list_payload(False)[0]["people"] if x["id"] == pid)["requisites"], "")
        svc.update_person_payload(pid, {"role_id": r2["id"]}, None, True)
        row = pg_one("SELECT before_value, after_value FROM miniapp_settings_log WHERE setting='role_assign' AND subject=%s ORDER BY created_at DESC LIMIT 1", (P + "Ivan",))
        self.assertEqual((row["before_value"], row["after_value"]), (P + "a", P + "b"))
        # Deleting a role leaves the person without a role.
        svc.delete_role_payload(r2["id"], None)
        p = next(x for x in svc.list_payload(True)[0]["people"] if x["id"] == pid)
        self.assertIsNone(p["role_id"])

    def test_role_with_access_sets_teamlead_permissions(self):
        uid = _admin()
        r = _role("lead", app_access=True, permissions={"can_approve": True})
        self.assertEqual(svc.assign_user_role_payload(uid, r["id"], None)[1], 200)
        perms = get_admin_permissions(uid)
        self.assertTrue(perms["can_approve"])
        self.assertFalse(perms["can_manage_payroll"])
        svc.update_role_payload(r["id"], {"permissions": {"can_approve": True, "can_view_analytics": True}}, None, True)
        self.assertTrue(get_admin_permissions(uid)["can_view_analytics"])
        # Role without app access never touches a teamlead's own access.
        r2 = _role("noacc")
        before = get_admin_permissions(uid)
        svc.assign_user_role_payload(uid, r2["id"], None)
        self.assertEqual(get_admin_permissions(uid), before)
        holder = next(x for x in svc.list_payload(True)[0]["people"] if x["user_id"] == uid)
        self.assertEqual(holder["role_id"], r2["id"])


if __name__ == "__main__":
    unittest.main()
