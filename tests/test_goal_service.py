import unittest
from datetime import date
from unittest.mock import patch

from app.services import goal_service


class AgencyGoalDisplayTests(unittest.TestCase):
    def test_resolve_single_period_without_split_boundary(self):
        display = goal_service.resolve_agency_display("2026-06-20", "2026-06-28", date(2026, 6, 22))
        self.assertEqual(display["mode"], "single")
        self.assertEqual(display["display_from"], "2026-06-20")
        self.assertEqual(display["display_to"], "2026-06-28")

    def test_resolve_first_half_before_day_16(self):
        display = goal_service.resolve_agency_display("2026-06-01", "2026-06-30", date(2026, 6, 14))
        self.assertEqual(display["mode"], "first_half")
        self.assertEqual(display["display_from"], "2026-06-01")
        self.assertEqual(display["display_to"], "2026-06-15")

    def test_resolve_second_half_from_day_16(self):
        display = goal_service.resolve_agency_display("2026-06-01", "2026-06-30", date(2026, 6, 16))
        self.assertEqual(display["mode"], "second_half")
        self.assertEqual(display["display_from"], "2026-06-16")
        self.assertEqual(display["display_to"], "2026-06-30")

    def test_resolve_trimmed_period_10_to_30(self):
        display = goal_service.resolve_agency_display("2026-06-10", "2026-06-30", date(2026, 6, 20))
        self.assertEqual(display["mode"], "second_half")
        self.assertEqual(display["display_from"], "2026-06-16")
        self.assertEqual(display["display_to"], "2026-06-30")

    @patch("app.services.goal_service.datetime")
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 50, "kpi_count": 1})
    @patch("app.services.goal_service.get_agency_total_between")
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={"goal_amount": 50000, "date_from": "2026-06-01", "date_to": "2026-06-30"},
    )
    def test_build_progress_keeps_canonical_settings_on_day_16(
        self,
        _goal_row,
        mock_total_between,
        _breakdown,
        mock_datetime,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 6, 16, tzinfo=goal_service.timezone.utc)
        mock_datetime.strptime = dt.datetime.strptime
        mock_total_between.side_effect = [
            {"total": 21746.36},
            {"total": 21746.36},
        ]
        payload = goal_service._build_agency_goal_progress()

        self.assertEqual(payload["goal_amount"], 50000)
        self.assertEqual(payload["date_from"], "2026-06-01")
        self.assertEqual(payload["date_to"], "2026-06-30")
        self.assertEqual(payload["display_mode"], "second_half")
        self.assertEqual(payload["display_goal_amount"], 50000)
        self.assertEqual(payload["fact_label"], "Факт")
        self.assertFalse(payload["can_fix"])
        self.assertAlmostEqual(payload["display_total"], 21746.36)

    @patch("app.services.goal_service.datetime")
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 50, "kpi_count": 1})
    @patch("app.services.goal_service.get_agency_total_between", return_value={"total": 20642.56})
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={"goal_amount": 50000, "date_from": "2026-06-01", "date_to": "2026-06-30"},
    )
    def test_build_progress_prorates_first_half_goal(
        self,
        _goal_row,
        _total_between,
        _breakdown,
        mock_datetime,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 6, 14, tzinfo=goal_service.timezone.utc)
        mock_datetime.strptime = dt.datetime.strptime
        payload = goal_service._build_agency_goal_progress()

        self.assertEqual(payload["display_mode"], "first_half")
        self.assertEqual(payload["fact_label"], "Внесено")
        self.assertAlmostEqual(payload["display_goal_amount"], 25000, delta=1)
        self.assertAlmostEqual(payload["first_half_goal_amount"], 25000, delta=1)
        self.assertFalse(payload["can_fix"])

    @patch("app.services.goal_service.datetime")
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 50, "kpi_count": 1})
    @patch("app.services.goal_service.get_agency_total_between", return_value={"total": 12000})
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={
            "goal_amount": 50000,
            "first_half_goal_amount": 18000,
            "date_from": "2026-06-01",
            "date_to": "2026-06-30",
        },
    )
    def test_build_progress_uses_explicit_first_half_goal(
        self,
        _goal_row,
        _total_between,
        _breakdown,
        mock_datetime,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 6, 14, tzinfo=goal_service.timezone.utc)
        mock_datetime.strptime = dt.datetime.strptime
        payload = goal_service._build_agency_goal_progress()

        self.assertEqual(payload["display_mode"], "first_half")
        self.assertEqual(payload["display_goal_amount"], 18000)
        self.assertEqual(payload["first_half_goal_amount"], 18000)
        self.assertEqual(payload["goal_amount"], 50000)

    @patch("app.services.goal_service.datetime")
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 50, "kpi_count": 1})
    @patch("app.services.goal_service.get_agency_total_between", return_value={"total": 22000})
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={
            "goal_amount": 25000,
            "first_half_goal_amount": 18000,
            "date_from": "2026-06-01",
            "date_to": "2026-06-30",
        },
    )
    def test_build_progress_second_half_sums_both_period_goals(
        self,
        _goal_row,
        _total_between,
        _breakdown,
        mock_datetime,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 6, 20, tzinfo=goal_service.timezone.utc)
        mock_datetime.strptime = dt.datetime.strptime
        payload = goal_service._build_agency_goal_progress()

        self.assertEqual(payload["display_mode"], "second_half")
        self.assertEqual(payload["display_goal_amount"], 43000)
        self.assertEqual(payload["combined_goal_amount"], 43000)
        self.assertEqual(payload["first_half_goal_amount"], 18000)
        self.assertEqual(payload["goal_amount"], 25000)
        self.assertEqual(payload["display_total"], 22000)
        self.assertEqual(payload["month_total"], 22000)

    @patch("app.services.goal_service.datetime")
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 50, "kpi_count": 1})
    @patch("app.services.goal_service.get_agency_total_between")
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={
            "goal_amount": 25000,
            "first_half_goal_amount": 22250,
            "date_from": "2026-06-01",
            "date_to": "2026-06-30",
        },
    )
    def test_build_progress_first_half_uses_month_total_on_left(
        self,
        _goal_row,
        mock_total_between,
        _breakdown,
        mock_datetime,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 6, 10, tzinfo=goal_service.timezone.utc)
        mock_datetime.strptime = dt.datetime.strptime
        mock_total_between.side_effect = [
            {"total": 12000},
            {"total": 12000},
        ]
        payload = goal_service._build_agency_goal_progress()

        self.assertEqual(payload["display_mode"], "first_half")
        self.assertEqual(payload["display_goal_amount"], 22250)
        self.assertEqual(payload["display_total"], 12000)
        self.assertEqual(payload["month_total"], 12000)
        self.assertEqual(payload["fact_label"], "Внесено")


class AgencyGoalServiceTests(unittest.TestCase):
    @patch("app.services.goal_service.reset_agency_goal_amount")
    @patch("app.services.goal_service.insert_agency_goal_history", return_value={"id": "hist-1"})
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 700, "alt_amount": 400, "kpi_count": 3})
    @patch("app.services.goal_service.get_agency_total_between", return_value={"total": 1100})
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={"goal_amount": 1000, "date_from": "2026-05-01", "date_to": "2026-05-31"},
    )
    def test_fix_agency_goal_allows_reached_goal(
        self,
        _goal_row,
        _total_between,
        _breakdown,
        _insert_history,
        mock_reset,
    ):
        payload, status = goal_service.fix_agency_goal_payload("user-1")

        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["reached"])
        self.assertTrue(payload["cleared"])
        mock_reset.assert_called_once_with("user-1")

    @patch("app.services.goal_service.reset_agency_goal_amount")
    @patch("app.services.goal_service.insert_agency_goal_history", return_value={"id": "hist-2"})
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 100, "kpi_count": 1})
    @patch("app.services.goal_service.get_agency_total_between", return_value={"total": 200})
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={"goal_amount": 1000, "date_from": "2026-05-01", "date_to": "2026-05-15"},
    )
    def test_fix_agency_goal_allows_expired_goal(
        self,
        _goal_row,
        _total_between,
        _breakdown,
        _insert_history,
        mock_reset,
    ):
        payload, status = goal_service.fix_agency_goal_payload("user-1")

        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["expired"])
        self.assertTrue(payload["cleared"])
        mock_reset.assert_called_once_with("user-1")

    @patch("app.services.goal_service.reset_agency_goal_amount")
    @patch("app.services.goal_service.insert_agency_goal_history")
    @patch("app.services.goal_service.get_agency_breakdown_between", return_value={"standard_amount": 100, "alt_amount": 100, "kpi_count": 0})
    @patch("app.services.goal_service.get_agency_total_between", return_value={"total": 200})
    @patch(
        "app.services.goal_service.get_agency_goal_row",
        return_value={"goal_amount": 1000, "date_from": "2026-05-01", "date_to": "2026-05-31"},
    )
    @patch("app.services.goal_service.datetime")
    def test_fix_agency_goal_blocks_active_unfinished_goal(
        self,
        mock_datetime,
        _goal_row,
        _total_between,
        _breakdown,
        mock_insert_history,
        mock_reset,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 5, 20, tzinfo=goal_service.timezone.utc)
        mock_datetime.strptime = dt.datetime.strptime
        payload, status = goal_service.fix_agency_goal_payload("user-1")

        self.assertEqual(status, 400)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["error"], "goal_not_reached_and_not_expired")
        mock_insert_history.assert_not_called()
        mock_reset.assert_not_called()


class TeamGoalSnapshotTests(unittest.TestCase):
    @patch("app.services.goal_service.pg_fetch")
    @patch("app.services.goal_service.pg_one")
    @patch("app.services.goal_service.inclusive_date_range_bounds", return_value=("start-ts", "end-ts"))
    @patch("app.services.goal_service.datetime")
    def test_build_team_goal_snapshot_caps_active_period_at_today(
        self,
        mock_datetime,
        mock_bounds,
        mock_pg_one,
        mock_pg_fetch,
    ):
        import datetime as dt

        mock_datetime.now.return_value = dt.datetime(2026, 6, 18, 12, 0, tzinfo=goal_service.business_tzinfo())
        mock_datetime.strptime = dt.datetime.strptime
        mock_pg_one.side_effect = [
            {"goal_amount": 1000, "date_from": "2026-06-01", "date_to": "2026-06-30", "created_at": ""},
            {"total": 14.39},
        ]
        mock_pg_fetch.return_value = [
            {
                "operator_id": "op-1",
                "operator_name": "Stanislav",
                "telegram_id": 642944384,
                "target_amount": 100,
                "total": 14.39,
                "max_day": 14.39,
                "max_day_date": "2026-06-18",
            }
        ]

        payload = goal_service.build_team_goal_snapshot()

        mock_bounds.assert_called_once_with("2026-06-01", "2026-06-18")
        self.assertEqual(payload["date_to"], "2026-06-30")
        self.assertEqual(payload["days_used"], 18)
        self.assertAlmostEqual(payload["team_total"], 14.39)
        self.assertEqual(payload["operators"][0]["total"], 14.39)


class AgencyGoalHistoryTeamsTests(unittest.TestCase):
    def test_calendar_goal_periods(self):
        self.assertTrue(goal_service.is_calendar_goal_period(date(2026, 9, 1), date(2026, 9, 15)))
        self.assertTrue(goal_service.is_calendar_goal_period(date(2026, 9, 16), date(2026, 9, 30)))
        self.assertTrue(goal_service.is_calendar_goal_period(date(2026, 9, 1), date(2026, 9, 30)))
        self.assertFalse(goal_service.is_calendar_goal_period(date(2026, 9, 2), date(2026, 9, 15)))

    @patch("app.services.goal_service.teams_repo.list_all_team_period_metrics", return_value=[])
    @patch("app.services.goal_service.teams_repo.list_closed_team_goals_for_range")
    @patch(
        "app.services.goal_service.get_agency_goal_history_rows",
        return_value=[{
            "id": 1,
            "date_from": "2026-09-01",
            "date_to": "2026-09-15",
            "agency_total": 1000,
            "agency_pct": 100,
            "goal_amount": 1000,
        }],
    )
    def test_history_uses_closed_team_snapshots_only(self, _history, mock_team_goals, _metrics):
        mock_team_goals.return_value = [{
            "id": "goal-1",
            "team_id": "team-1",
            "date_from": "2026-09-01",
            "date_to": "2026-09-15",
            "goal_amount": 1000,
            "updated_at": "2026-09-16T10:00:00+00:00",
            "payload_json": {
                "close_reason": "reached",
                "snapshot": {
                    "team_id": "team-1",
                    "team_name": "Alpha",
                    "goal_id": "goal-1",
                    "goal_amount": 1000,
                    "date_from": "2026-09-01",
                    "date_to": "2026-09-15",
                    "team_total": 1000,
                    "goal_percent": 100,
                    "operators": [],
                },
            },
        }]
        payload, status = goal_service.get_agency_goal_history_payload(True)
        self.assertEqual(status, 200)
        self.assertEqual(payload["items"][0]["teams"][0]["team_name"], "Alpha")
        mock_team_goals.assert_called_once_with("2026-09-01", "2026-09-15")

    def test_full_month_merges_team_halves_by_stable_id(self):
        items = [
            {
                "team_id": "team-1", "team_name": "Old name", "goal_amount": 11500,
                "date_from": "2026-08-01", "date_to": "2026-08-15",
                "team_total": 7994, "standard_amount": 5000, "alt_amount": 2994,
                "kpi_count": 2, "fixed_at": "2026-08-16T10:00:00+00:00",
            },
            {
                "team_id": "team-1", "team_name": "New name", "goal_amount": 4800,
                "date_from": "2026-08-16", "date_to": "2026-08-31",
                "team_total": 5900, "standard_amount": 4000, "alt_amount": 1900,
                "kpi_count": 7, "fixed_at": "2026-09-01T10:00:00+00:00",
            },
        ]
        result = goal_service._aggregate_agency_team_snapshots(
            items, date(2026, 8, 1), date(2026, 8, 31)
        )
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["team_name"], "New name")
        self.assertEqual(result[0]["team_total"], 13894)
        self.assertEqual(result[0]["goal_amount"], 16300)
        self.assertEqual(result[0]["covered_periods"], ["first_half", "second_half"])
        self.assertEqual(result[0]["coverage_status"], "full")

    @patch(
        "app.services.goal_service.teams_repo.list_all_team_period_metrics",
        return_value=[{
            "team_id": "team-1", "team_name": "Alpha",
            "standard_amount": 600, "alt_amount": 400, "kpi_count": 3,
        }],
    )
    @patch("app.services.goal_service.teams_repo.list_closed_team_goals_for_range", return_value=[])
    @patch(
        "app.services.goal_service.get_agency_goal_history_rows",
        return_value=[{
            "id": 1, "date_from": "2026-09-01", "date_to": "2026-09-15",
            "agency_total": 900, "agency_pct": 90, "goal_amount": 1000,
        }],
    )
    def test_missing_goal_is_attributed_to_team_and_reconciled(self, *_mocks):
        payload, status = goal_service.get_agency_goal_history_payload(True)
        item = payload["items"][0]
        self.assertEqual(status, 200)
        self.assertEqual(item["unplanned_goals"][0]["team_name"], "Alpha")
        self.assertEqual(item["unplanned_goals"][0]["team_total"], 900)
        self.assertEqual(item["unplanned_goals"][0]["status"], "no_goal")
        self.assertEqual(item["unallocated_amount"], 0)
        self.assertEqual(item["reconciliation_status"], "complete")


if __name__ == "__main__":
    unittest.main()
