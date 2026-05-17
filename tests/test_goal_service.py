import unittest
from unittest.mock import patch

from app.services import goal_service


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
    def test_fix_agency_goal_blocks_active_unfinished_goal(
        self,
        _goal_row,
        _total_between,
        _breakdown,
        mock_insert_history,
        mock_reset,
    ):
        payload, status = goal_service.fix_agency_goal_payload("user-1")

        self.assertEqual(status, 400)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["error"], "goal_not_reached_and_not_expired")
        mock_insert_history.assert_not_called()
        mock_reset.assert_not_called()


if __name__ == "__main__":
    unittest.main()
