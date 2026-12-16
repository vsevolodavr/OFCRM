"""Roles audit (2026-12-16): role -> team lead, permissions role vs card, removing a teamlead (integration on ofbot_test)."""

import unittest
from datetime import timedelta

from app.db.pg import pg_exec, pg_one
from app.repositories import roles_repo, teams_repo
from app.repositories.notification_rules_repo import target_teamlead_users
from app.services import admin_user_service, role_payroll_service as rp, role_service as svc
from app.services.admin_permissions import get_admin_permissions, upsert_admin_permissions
from app.services.payroll_service import payroll_period_for

P = "AUTO_TEST_raudit_"
TG = 990001234


def _cleanup(team_id=None):
    u = pg_one("SELECT id::text AS id FROM app_users WHERE telegram_id=%s", (TG,))
    if u and team_id:
        teams_repo.set_team_lead(team_id, u["id"], False)
    pg_exec("DELETE FROM miniapp_role_people WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_roles WHERE name LIKE %s", (P + "%",))
    if u:
        pg_exec("DELETE FROM miniapp_role_people WHERE user_id::text=%s", (u["id"],))
        pg_exec("DELETE FROM miniapp_admin_settings WHERE user_id::text=%s", (u["id"],))
        pg_exec("DELETE FROM app_users WHERE id::text=%s", (u["id"],))


class RolesAuditTests(unittest.TestCase):
    def setUp(self):
        self.team_id = str(pg_one("SELECT id FROM miniapp_teams WHERE is_active ORDER BY sort_order LIMIT 1")["id"])
        self.leads_before = teams_repo.team_lead_ids(
            pg_one("SELECT payload_json FROM miniapp_teams WHERE id::text=%s", (self.team_id,))["payload_json"])
        _cleanup(self.team_id)
        self.uid = str(pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, status) VALUES (%s,'admin',%s,'active')
               RETURNING id""", (TG, P + "lead"))["id"])
        upsert_admin_permissions(self.uid, {}, None)

    def tearDown(self):
        _cleanup(self.team_id)
        leads = teams_repo.team_lead_ids(
            pg_one("SELECT payload_json FROM miniapp_teams WHERE id::text=%s", (self.team_id,))["payload_json"])
        self.assertEqual(leads, self.leads_before)

    def _leads(self):
        return teams_repo.team_lead_ids(
            pg_one("SELECT payload_json FROM miniapp_teams WHERE id::text=%s", (self.team_id,))["payload_json"])

    def _role(self, **perms):
        return svc.create_role_payload({
            "name": P + "r", "pay_type": "rate_percent", "rate": 300, "percent_value": 5,
            "percent_base": "team", "percent_base_id": self.team_id, "app_access": True, "permissions": perms,
        }, None, True)[0]["role"]

    def test_role_with_a_team_makes_its_holder_a_teamlead_of_that_team(self):
        role = self._role(can_approve=True)
        svc.assign_user_role_payload(self.uid, role["id"], None)
        self.assertIn(self.uid, self._leads())
        for other in self.leads_before:  # the other teamleads stay
            self.assertIn(other, self._leads())

    def test_role_edit_pushes_only_changed_permissions(self):
        role = self._role(can_approve=True)
        svc.assign_user_role_payload(self.uid, role["id"], None)
        p = get_admin_permissions(self.uid)
        self.assertTrue(p["can_approve"])
        self.assertFalse(p["can_manage_admins"])
        p["can_view_analytics"] = True  # set by hand in the teamlead's card
        upsert_admin_permissions(self.uid, p, None)
        svc.update_role_payload(role["id"], {"permissions": {"can_approve": True, "can_delete_income": True}}, None, True)
        p = get_admin_permissions(self.uid)
        self.assertTrue(p["can_delete_income"])
        self.assertTrue(p["can_view_analytics"])

    def test_removed_teamlead_leaves_teams_role_card_and_notifications(self):
        role = self._role(can_approve=True)
        svc.assign_user_role_payload(self.uid, role["id"], None)
        self.assertIn(self.uid, [str(u["id"]) for u in target_teamlead_users(self.team_id)])
        out, status = admin_user_service.delete_admin_user_payload(
            self.uid, current_user_id="00000000-0000-0000-0000-000000000000", to_str_fn=str, actor_is_owner=True)
        self.assertEqual(status, 200, out)
        self.assertNotIn(self.uid, self._leads())
        self.assertIsNone(roles_repo.get_person_by_user(self.uid))
        self.assertNotIn(self.uid, [str(u["id"]) for u in target_teamlead_users(self.team_id)])
        card = pg_one("SELECT is_active, ended_at FROM miniapp_role_people WHERE user_id::text=%s", (self.uid,))
        self.assertFalse(card["is_active"])
        self.assertIsNotNone(card["ended_at"])

    def test_ended_role_card_counts_only_in_periods_begun_before_its_end(self):
        cur = payroll_period_for()
        prev = payroll_period_for(cur["from"] - timedelta(seconds=1))
        person = {"is_active": False, "created_at": prev["from"], "ended_at": cur["from"] + timedelta(hours=1)}
        self.assertTrue(rp._counts_in(person, cur))
        self.assertTrue(rp._counts_in(person, prev))
        person["ended_at"] = cur["from"] - timedelta(hours=1)
        self.assertFalse(rp._counts_in(person, cur))
        self.assertTrue(rp._counts_in(person, prev))
        new_card = {"is_active": True, "created_at": cur["from"] + timedelta(hours=2), "ended_at": None}
        self.assertTrue(rp._counts_in(new_card, cur))
        self.assertFalse(rp._counts_in(new_card, prev))


if __name__ == "__main__":
    unittest.main()
