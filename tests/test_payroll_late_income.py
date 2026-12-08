import unittest
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.services.payroll_service import (
    late_income_month_bounds,
    reconcile_model_payroll_after_income,
    reconcile_operator_payroll_after_income,
    reconcile_payroll_after_income_change,
    validate_late_income_occurred_at,
)


class PayrollLateIncomeTests(unittest.TestCase):
    def test_late_income_allows_date_in_first_half_when_now_in_second_half(self):
        tz = ZoneInfo("Europe/Moscow")
        now = datetime(2026, 5, 17, 12, 0, 0, tzinfo=tz)
        occurred, error, _details = validate_late_income_occurred_at("2026-05-14T10:30", now=now)

        self.assertIsNone(error)
        self.assertIsNotNone(occurred)
        self.assertEqual(occurred.day, 14)
        self.assertEqual(occurred.month, 5)

    def test_late_income_allows_previous_month(self):
        tz = ZoneInfo("Europe/Moscow")
        now = datetime(2026, 5, 17, 12, 0, 0, tzinfo=tz)
        occurred, error, _details = validate_late_income_occurred_at("2026-04-30T23:59", now=now)

        self.assertIsNone(error)
        self.assertIsNotNone(occurred)
        self.assertEqual(occurred.day, 30)
        self.assertEqual(occurred.month, 4)

    def test_late_income_rejects_future_datetime(self):
        tz = ZoneInfo("Europe/Moscow")
        now = datetime(2026, 5, 17, 12, 0, 0, tzinfo=tz)
        _occurred, error, _details = validate_late_income_occurred_at("2026-05-18T10:00", now=now)

        self.assertEqual(error, "late_income_datetime_in_future")

    def test_late_income_accepts_explicit_msk_offset(self):
        tz = ZoneInfo("Europe/Moscow")
        now = datetime(2026, 5, 17, 12, 0, 0, tzinfo=tz)
        occurred, error, _details = validate_late_income_occurred_at("2026-05-17T11:30:00+03:00", now=now)

        self.assertIsNone(error)
        self.assertIsNotNone(occurred)
        self.assertEqual(occurred.hour, 8)
        self.assertEqual(occurred.minute, 30)

    def test_late_income_month_bounds_starts_on_first_day(self):
        tz = ZoneInfo("Europe/Moscow")
        now = datetime(2026, 5, 17, 15, 30, 0, tzinfo=tz)
        bounds = late_income_month_bounds(now)

        self.assertEqual(bounds["min_date"], "2026-05-01")
        self.assertEqual(bounds["max_date"], "2026-05-17")

    def test_reconcile_payroll_after_income_change_swallows_errors(self):
        reconcile_operator_payroll_after_income(None)
        reconcile_operator_payroll_after_income("")
        reconcile_model_payroll_after_income(None)
        reconcile_model_payroll_after_income("")
        reconcile_payroll_after_income_change(operator_ids=[None, ""], model_ids=[None, ""])


if __name__ == "__main__":
    unittest.main()
