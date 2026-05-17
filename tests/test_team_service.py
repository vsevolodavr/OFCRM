import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.services import access, team_service


class TeamServiceTests(unittest.TestCase):
    @patch("app.services.access.get_admin_permissions", return_value={})
    @patch("app.services.access.pg_one", return_value=None)
    @patch("app.services.access.teams_repo.list_team_ids_for_teamlead_user", return_value=())
    @patch("app.services.access._resolve_memberships", return_value=((), ()))
    @patch("app.services.access._active_team_ids", return_value=("team-1", "team-2"))
    def test_owner_scope_is_controlled_only_by_access_service(self, *_mocks):
        owner_scope = access.resolve_scope({"id": "1", "telegram_id": 8325953717, "role": "admin"}, None)
        teamlead_scope = access.resolve_scope({"id": "2", "telegram_id": 1918341417, "role": "admin"}, None)

        self.assertEqual(owner_scope.role, "owner")
        self.assertTrue(owner_scope.is_owner)
        self.assertEqual(teamlead_scope.role, "teamlead")
        self.assertFalse(teamlead_scope.is_owner)

    @patch("app.services.team_service.teams_repo.list_operator_period_metrics", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_period_metrics", return_value=[])
    @patch("app.services.team_service.teams_repo.list_goal_targets", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_members", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teamlead_users", return_value=[{"id": "admin-1", "display_name": "Lead"}])
    @patch("app.services.team_service.teams_repo.list_active_goals", return_value=[])
    @patch("app.services.team_service.teams_repo.current_month_bounds", return_value=("2026-05-01", "2026-05-31"))
    @patch("app.services.team_service.miniapp_meta_repo.get_meta_value", return_value="OFBOT")
    @patch("app.services.team_service.teams_repo.list_active_operators_for_team_builder")
    @patch("app.services.team_service.teams_repo.list_active_teams")
    def test_teamlead_dashboard_exposes_only_manageable_or_free_operators(
        self,
        mock_list_active_teams,
        mock_list_active_operators,
        *_args,
    ):
        team_id = "team-1"
        mock_list_active_teams.return_value = [
            {
                "id": team_id,
                "name": "Alpha",
                "color": "#2563eb",
                "avatar": "",
                "sort_order": 10,
                "payload_json": {"can_lead_manage_members": True},
            }
        ]
        mock_list_active_operators.return_value = [
            {"id": "op-free", "display_name": "Free", "current_team_id": None, "current_team_name": "", "current_team_color": ""},
            {"id": "op-own", "display_name": "Own", "current_team_id": team_id, "current_team_name": "Alpha", "current_team_color": "#2563eb"},
            {"id": "op-foreign", "display_name": "Foreign", "current_team_id": "team-2", "current_team_name": "Beta", "current_team_color": "#ef4444"},
        ]
        scope = SimpleNamespace(
            is_owner=False,
            is_admin=True,
            telegram_id=499288337,
            is_teamlead=True,
            can_view_all_teams=False,
            can_edit_all_teams=False,
            visible_team_ids=(team_id,),
            editable_team_ids=(team_id,),
        )

        payload, status = team_service.teams_overview_payload(scope)

        self.assertEqual(status, 200)
        self.assertEqual(payload["role"], "teamlead")
        self.assertEqual(payload["manageable_team_ids"], [team_id])
        self.assertEqual([operator["operator_id"] for operator in payload["operators"]], ["op-free", "op-own"])

    @patch("app.services.team_service.teams_repo.replace_team_members")
    @patch("app.services.team_service.teams_repo.list_active_operators_for_team_builder")
    @patch("app.services.team_service.teams_repo.get_team")
    def test_teamlead_cannot_move_operator_from_foreign_team(
        self,
        mock_get_team,
        mock_list_active_operators,
        mock_replace_team_members,
    ):
        team_id = "team-1"
        teamlead_id = "lead-1"
        foreign_operator_id = "op-foreign"
        mock_get_team.return_value = {
            "id": team_id,
            "payload_json": {"can_lead_manage_members": True, "teamlead_user_id": "user-1"},
        }
        mock_list_active_operators.return_value = [
            {"id": teamlead_id, "current_team_id": team_id},
            {"id": foreign_operator_id, "current_team_id": "team-2"},
        ]
        scope = SimpleNamespace(
            is_owner=False,
            telegram_id=499288337,
            operator_id=teamlead_id,
            editable_team_ids=(team_id,),
        )

        payload, status = team_service.save_team_payload(
            {"id": team_id, "operator_ids": [teamlead_id, foreign_operator_id]},
            scope,
            "user-1",
        )

        self.assertEqual(status, 409)
        self.assertEqual(payload["error"], "operator_not_available_for_team")
        mock_replace_team_members.assert_not_called()


if __name__ == "__main__":
    unittest.main()
