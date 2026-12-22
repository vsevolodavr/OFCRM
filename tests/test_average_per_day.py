"""Average per day is divided by the days that have already started, not by the whole period."""
import unittest
from datetime import date

from app.services.miniapp_view_models import _elapsed_days


class ElapsedDaysTests(unittest.TestCase):
    TODAY = date(2026, 12, 22)

    def test_running_month_counts_days_up_to_today(self):
        self.assertEqual(_elapsed_days("2026-12-01", "2026-12-31", self.TODAY), 22)

    def test_running_half_counts_from_its_first_day(self):
        self.assertEqual(_elapsed_days("2026-12-16", "2026-12-31", self.TODAY), 7)

    def test_finished_period_counts_all_its_days(self):
        self.assertEqual(_elapsed_days("2026-11-01", "2026-11-30", self.TODAY), 30)
        self.assertEqual(_elapsed_days("2026-12-01", "2026-12-15", self.TODAY), 15)

    def test_single_day_and_future_period_are_one_day(self):
        self.assertEqual(_elapsed_days("2026-12-22", "2026-12-22", self.TODAY), 1)
        self.assertEqual(_elapsed_days("2027-01-01", "2027-01-31", self.TODAY), 1)


if __name__ == "__main__":
    unittest.main()
