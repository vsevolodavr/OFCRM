import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.services import access, team_service


class TeamServiceTests(unittest.TestCase):
    @patch("app.services.access.get_admin_permissions", return_value={})
    @patch("app.services.access.pg_one", return_value=None)
    @patch("app.services.access.teams_repo.list_team_ids_for_teamlead_user", return_value=("team-1", "team-2"))
    @patch("app.services.access._resolve_memberships", return_value=((), ()))
    @patch("app.services.access._active_team_ids", return_value=("team-1", "team-2"))
    def test_resolve_scope_multi_team_teamlead(self, *_mocks):
        scope = access.resolve_scope({"id": "admin-2", "telegram_id": 1918341417, "role": "admin"}, None)

        self.assertEqual(scope.role, "teamlead")
        self.assertIn("team-1", scope.editable_team_ids)
        self.assertIn("team-2", scope.editable_team_ids)
        self.assertEqual(len(scope.editable_team_ids), 2)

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

    @patch("app.services.team_service.teams_repo.list_operator_period_metrics", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_period_metrics", return_value=[])
    @patch("app.services.team_service.teams_repo.list_goal_targets", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_members", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teamlead_users", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_goals", return_value=[])
    @patch("app.services.team_service.teams_repo.current_month_bounds", return_value=("2026-05-01", "2026-05-31"))
    @patch("app.services.team_service.miniapp_meta_repo.get_meta_value", return_value="OFBOT")
    @patch("app.services.team_service.teams_repo.list_active_operators_for_team_builder", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teams")
    def test_teams_overview_includes_all_assigned_teams(
        self,
        mock_list_active_teams,
        *_args,
    ):
        mock_list_active_teams.return_value = [
            {"id": "team-1", "name": "Alpha", "color": "#2563eb", "avatar": "", "sort_order": 1, "payload_json": {}},
            {"id": "team-2", "name": "Beta", "color": "#ef4444", "avatar": "", "sort_order": 2, "payload_json": {}},
        ]
        scope = SimpleNamespace(
            is_owner=False,
            is_admin=True,
            is_teamlead=True,
            can_view_all_teams=False,
            can_edit_all_teams=False,
            visible_team_ids=("team-1", "team-2"),
            editable_team_ids=("team-1", "team-2"),
            operator_id=None,
        )

        payload, status = team_service.teams_overview_payload(scope)

        self.assertEqual(status, 200)
        self.assertEqual(sorted(t["id"] for t in payload["teams"]), ["team-1", "team-2"])
        self.assertEqual(payload["my_assigned_team_ids"], ["team-1", "team-2"])

    @patch("app.services.team_service.teams_overview_payload", return_value=({"ok": True, "teams": []}, 200))
    @patch("app.services.team_service.teams_repo.ensure_goal_targets_for_members")
    @patch("app.services.team_service._replace_team_members_with_roster_events", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_operators_for_team_builder", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teamlead_users", return_value=[{"id": "lead-user", "display_name": "Lead"}])
    @patch("app.services.team_service.teams_repo.update_team")
    def test_save_team_allows_same_teamlead_on_second_team(
        self,
        mock_update_team,
        *_args,
    ):
        mock_update_team.return_value = {"id": "team-2", "name": "Beta", "payload_json": {}}
        scope = SimpleNamespace(
            is_owner=True,
            is_admin=True,
            can_edit_all_teams=True,
            editable_team_ids=("team-1", "team-2"),
        )

        payload, status = team_service.save_team_payload(
            {
                "id": "team-2",
                "name": "Beta",
                "teamlead_user_id": "lead-user",
                "operator_ids": [],
            },
            scope,
            "owner-user",
        )

        self.assertEqual(status, 200)
        self.assertTrue(payload.get("ok"))
        mock_update_team.assert_called_once()
        self.assertEqual(mock_update_team.call_args[0][6], "lead-user")

    @patch("app.services.team_service.teams_repo.list_operator_period_metrics", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_period_metrics", return_value=[])
    @patch("app.services.team_service.teams_repo.list_goal_targets", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_members", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teamlead_users", return_value=[{"id": "lead-user", "display_name": "Lead", "telegram_id": 123}])
    @patch("app.services.team_service.teams_repo.list_active_goals", return_value=[])
    @patch("app.services.team_service.teams_repo.current_month_bounds", return_value=("2026-05-01", "2026-05-31"))
    @patch("app.services.team_service.miniapp_meta_repo.get_meta_value", return_value="OFBOT")
    @patch("app.services.team_service.teams_repo.list_active_operators_for_team_builder", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teams")
    def test_teamleads_payload_includes_assignments(self, mock_list_active_teams, *_args):
        mock_list_active_teams.side_effect = [
            [
                {"id": "team-1", "name": "Alpha", "payload_json": {"teamlead_user_id": "lead-user"}},
                {"id": "team-2", "name": "Beta", "payload_json": {"teamlead_user_id": "lead-user"}},
            ],
            [
                {"id": "team-1", "name": "Alpha", "payload_json": {"teamlead_user_id": "lead-user"}},
                {"id": "team-2", "name": "Beta", "payload_json": {"teamlead_user_id": "lead-user"}},
            ],
        ]
        scope = SimpleNamespace(
            is_owner=True,
            is_admin=True,
            is_teamlead=False,
            can_view_all_teams=True,
            can_edit_all_teams=True,
            visible_team_ids=("team-1", "team-2"),
            editable_team_ids=("team-1", "team-2"),
            operator_id=None,
        )

        payload, status = team_service.teams_overview_payload(scope)

        self.assertEqual(status, 200)
        lead = payload["teamleads"][0]
        self.assertEqual(lead["assigned_team_count"], 2)
        self.assertEqual(sorted(lead["assigned_team_ids"]), ["team-1", "team-2"])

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

    @patch("app.services.team_service.teams_repo.list_operator_kpi_fact", return_value=[])
    @patch("app.services.team_service.teams_repo.list_operator_period_metrics")
    @patch("app.services.team_service.teams_repo.list_team_period_metrics")
    @patch("app.services.team_service.teams_repo.list_goal_kpi_targets", return_value=[])
    @patch("app.services.team_service.teams_repo.list_goal_targets", return_value=[])
    @patch("app.services.team_service.teams_repo.list_team_members")
    @patch("app.services.team_service.teams_repo.list_active_teamlead_users", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_goals")
    @patch("app.services.team_service.teams_repo.current_month_bounds", return_value=("2026-06-01", "2026-06-30"))
    @patch("app.services.team_service.miniapp_meta_repo.get_meta_value", return_value="OFBOT")
    @patch("app.services.team_service.teams_repo.list_active_operators_for_team_builder", return_value=[])
    @patch("app.services.team_service.teams_repo.list_active_teams")
    def test_teams_overview_metrics_use_each_team_goal_period(
        self,
        mock_list_active_teams,
        _mock_list_active_operators,
        _mock_meta,
        _mock_month_bounds,
        mock_list_active_goals,
        _mock_teamleads,
        mock_list_team_members,
        _mock_goal_targets,
        _mock_kpi_targets,
        mock_list_team_period_metrics,
        mock_list_operator_period_metrics,
        _mock_kpi_fact,
    ):
        mock_list_active_teams.return_value = [
            {"id": "team-1", "name": "June", "color": "#2563eb", "avatar": "", "sort_order": 1, "payload_json": {}},
            {"id": "team-2", "name": "May", "color": "#ef4444", "avatar": "", "sort_order": 2, "payload_json": {}},
        ]
        mock_list_active_goals.return_value = [
            {"id": "goal-1", "team_id": "team-1", "date_from": "2026-06-01", "date_to": "2026-06-15", "goal_amount": 1000},
            {"id": "goal-2", "team_id": "team-2", "date_from": "2026-05-16", "date_to": "2026-05-31", "goal_amount": 500},
        ]
        mock_list_team_members.return_value = [
            {"team_id": "team-1", "operator_id": "op-1", "display_name": "June Op", "is_active": True},
            {"team_id": "team-2", "operator_id": "op-2", "display_name": "May Op", "is_active": True},
        ]

        def team_metrics(team_ids, date_from, date_to):
            amount = 100 if date_from == "2026-06-01" else 900
            return [
                {"team_id": team_id, "standard_amount": amount, "alt_amount": 0, "kpi_count": 0}
                for team_id in team_ids
            ]

        def operator_metrics(operator_ids, date_from, date_to):
            amount = 50 if date_from == "2026-06-01" else 450
            return [
                {"operator_id": operator_id, "standard_amount": amount, "alt_amount": 0, "kpi_count": 0}
                for operator_id in operator_ids
            ]

        mock_list_team_period_metrics.side_effect = team_metrics
        mock_list_operator_period_metrics.side_effect = operator_metrics
        scope = SimpleNamespace(
            is_owner=True,
            is_admin=True,
            is_teamlead=False,
            can_view_all_teams=True,
            can_edit_all_teams=True,
            visible_team_ids=("team-1", "team-2"),
            editable_team_ids=("team-1", "team-2"),
            operator_id=None,
        )

        payload, status = team_service.teams_overview_payload(scope)

        self.assertEqual(status, 200)
        team1 = next(t for t in payload["teams"] if t["id"] == "team-1")
        team2 = next(t for t in payload["teams"] if t["id"] == "team-2")
        self.assertEqual(team1["metrics"]["standard_amount"], 100)
        self.assertEqual(team2["metrics"]["standard_amount"], 900)
        self.assertEqual(team1["members"][0]["metrics"]["standard_amount"], 50)
        self.assertEqual(team2["members"][0]["metrics"]["standard_amount"], 450)
        team_metric_periods = {(call.args[1], call.args[2]) for call in mock_list_team_period_metrics.call_args_list}
        self.assertIn(("2026-06-01", "2026-06-15"), team_metric_periods)
        self.assertIn(("2026-05-16", "2026-05-31"), team_metric_periods)

    def test_team_goal_history_normalizes_closed_snapshot(self):
        row = {
            "id": "goal-1",
            "team_id": "team-1",
            "status": "closed",
            "date_from": "2026-06-01",
            "date_to": "2026-06-30",
            "goal_amount": 1000,
            "updated_at": "2026-07-01T10:00:00+00:00",
            "payload_json": {
                "close_reason": "reached",
                "closed_at": "2026-07-01T10:00:00+00:00",
                "snapshot": {
                    "schema_version": 1,
                    "team_id": "team-1",
                    "team_name": "Alpha",
                    "goal_id": "goal-1",
                    "goal_amount": 1000,
                    "date_from": "2026-06-01",
                    "date_to": "2026-06-30",
                    "team_total": 1200,
                    "goal_percent": 120,
                    "operators": [{
                        "operator_id": "op-1",
                        "name": "Alice",
                        "target_amount": 600,
                        "total_amount": 700,
                        "standard_amount": 500,
                        "alt_amount": 200,
                    }],
                },
            },
        }
        item = team_service._team_goal_history_item(row)
        self.assertEqual(item["team_name"], "Alpha")
        self.assertEqual(item["team_pct"], 120)
        self.assertEqual(item["operators"][0]["total"], 700)
        self.assertEqual(item["operators"][0]["status"], "overperformed")

    @patch("app.services.team_service.teams_repo.list_closed_team_goals", return_value=[])
    @patch("app.services.team_service.teams_repo.get_team_any_status", return_value={"id": "team-1", "name": "Alpha"})
    def test_team_goal_history_is_scoped_to_visible_teams(self, _team, _goals):
        scope = SimpleNamespace(is_owner=False, visible_team_ids=("team-2",))
        payload, status = team_service.team_goal_history_payload("team-1", scope)
        self.assertEqual(status, 403)
        self.assertEqual(payload["error"], "forbidden")

    @patch(
        "app.services.team_service.teams_repo.get_latest_goal",
        return_value={"status": "closed", "date_to": "2026-08-31"},
    )
    def test_next_goal_period_cannot_skip_calendar_half(self, _latest):
        self.assertTrue(team_service._validate_next_goal_period("team-1", "2026-09-01", "2026-09-15"))
        self.assertTrue(team_service._validate_next_goal_period("team-1", "2026-09-01", "2026-09-30"))
        self.assertFalse(team_service._validate_next_goal_period("team-1", "2026-09-16", "2026-09-30"))


if __name__ == "__main__":
    unittest.main()
