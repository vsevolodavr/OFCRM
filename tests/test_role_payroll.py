"""Spec item 27, part 4: role payroll money rules (integration on ofbot_test)."""

import unittest
from datetime import timedelta

from app.db.pg import pg_exec, pg_one
from app.repositories import roles_repo
from app.services import model_group_service, model_service
from app.services import role_payroll_service as rp
from app.services import role_service as svc
from app.services.payroll_service import payroll_period_for

P = "AUTO_TEST_rpay_"


def _cleanup():
    pg_exec("DELETE FROM income_entries WHERE source=%s", (P,))
    pg_exec("DELETE FROM miniapp_role_people WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_roles WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM models WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_model_groups WHERE name LIKE %s", (P + "%",))


class RolePayrollTests(unittest.TestCase):
    def setUp(self):
        self._saved = {k: roles_repo.get_setting(k, None) for k in ("payroll_enabled", "payroll_enabled_from")}
        pg_exec("DELETE FROM miniapp_role_settings WHERE key IN ('payroll_enabled','payroll_enabled_from')")
        _cleanup()

    def tearDown(self):
        _cleanup()
        pg_exec("DELETE FROM miniapp_role_settings WHERE key IN ('payroll_enabled','payroll_enabled_from')")
        for k, v in self._saved.items():
            if v is not None:
                roles_repo.set_setting(k, v)

    def _group_with_income(self, amounts):
        mid = str(model_service.create_model_payload({"name": P + "page"}, None)[0]["model"]["id"])
        g = model_group_service.create_group_payload({"name": P + "Model", "model_ids": [mid]}, None)[0]
        gid = str(g.get("group", {}).get("id") or pg_one("SELECT id FROM miniapp_model_groups WHERE name=%s", (P + "Model",))["id"])
        op = pg_one("SELECT id FROM operators LIMIT 1")
        when = payroll_period_for()["from"] + timedelta(hours=1)
        for amount, typ, status in amounts:
            pg_exec(
                """INSERT INTO income_entries (operator_id, model_id, entry_type, amount, status, source, occurred_at)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                (op["id"], mid, typ, amount, status, P, when),
            )
        return gid

    def _person(self, **role):
        r = svc.create_role_payload({"name": P + "r", **role}, None, True)[0]["role"]
        pid = svc.create_person_payload({"name": P + "Ann", "role_id": r["id"]}, None, True)[0]["person_id"]
        return r, pid

    def test_switched_off_by_default(self):
        payload, _ = rp.payroll_payload()
        self.assertFalse(payload["enabled"])
        _, pid = self._person(pay_type="rate", rate=100)
        self.assertEqual(rp.pay_payload(pid, payroll_period_for()["from"].isoformat(), None)[1], 409)

    def test_rate_plus_percent_of_model(self):
        gid = self._group_with_income([(1000, "standard", "approved"), (234.56, "alt", "approved"),
                                       (500, "kpi", "approved"), (700, "standard", "pending_admin")])
        _, pid = self._person(pay_type="rate_percent", rate="150", percent_value="2.5",
                              percent_base="model_group", percent_base_id=gid)
        svc.set_payroll_enabled_payload(True, None)
        period = rp.payroll_payload()[0]["periods"][0]
        self.assertTrue(period["is_current"])
        row = next(x for x in period["people"] if x["person_id"] == pid)
        # base = approved standard + alt only = 1234.56; 2.5% = 30.864 -> 30.86; + rate 150
        self.assertEqual((row["base_amount"], row["percent_amount"], row["amount"]), (1234.56, 30.86, 180.86))
        self.assertEqual(row["status"], "pending")

    def test_paid_period_is_frozen(self):
        r, pid = self._person(pay_type="rate", rate=100)
        svc.set_payroll_enabled_payload(True, None)
        start = payroll_period_for()["from"].isoformat()
        self.assertEqual(rp.pay_payload(pid, start, None)[0]["amount"], 100.0)
        self.assertEqual(rp.pay_payload(pid, start, None)[1], 409)  # twice -> already paid
        svc.update_role_payload(r["id"], {"pay_type": "rate", "rate": 999}, None, True)
        row = next(x for x in rp.payroll_payload()[0]["periods"][0]["people"] if x["person_id"] == pid)
        self.assertEqual((row["status"], row["amount"]), ("paid", 100.0))

    def test_only_periods_since_switch_on(self):
        self._person(pay_type="rate", rate=10)
        svc.set_payroll_enabled_payload(True, None)
        periods = rp.payroll_payload()[0]["periods"]
        self.assertEqual(len(periods), 1)
        # Switching off and on again keeps the first start.
        first = roles_repo.get_setting("payroll_enabled_from")
        svc.set_payroll_enabled_payload(False, None)
        svc.set_payroll_enabled_payload(True, None)
        self.assertEqual(roles_repo.get_setting("payroll_enabled_from"), first)
        self.assertEqual(rp.pay_payload("00000000-0000-0000-0000-000000000000", periods[0]["from"].isoformat(), None)[1], 404)


if __name__ == "__main__":
    unittest.main()
