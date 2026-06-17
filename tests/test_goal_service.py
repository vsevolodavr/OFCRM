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
        self.assertFalse(payload["can_fix"])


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


if __name__ == "__main__":
    unittest.main()
