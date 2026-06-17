import unittest

from app.db.date_range import (
    business_timezone_name,
    coalesce_timestamptz_business_date_sql,
    timestamptz_to_business_date_sql,
)
from app.db.pg import pg_fetch
from app.services.notification_service import fetch_notification_history_rows


class BusinessDateSqlTests(unittest.TestCase):
    def test_default_timezone_is_moscow(self):
        self.assertEqual(business_timezone_name(), "Europe/Moscow")

    def test_timestamptz_to_business_date_sql(self):
        sql = timestamptz_to_business_date_sql("ie.occurred_at")
        self.assertIn("Europe/Moscow", sql)
        self.assertIn("ie.occurred_at", sql)

    def test_coalesce_business_date_sql(self):
        sql = coalesce_timestamptz_business_date_sql("ie.occurred_at", "ie.created_at")
        self.assertTrue(sql.startswith("COALESCE("))
        self.assertEqual(sql.count("Europe/Moscow"), 2)

    def test_moscow_calendar_date_from_utc_timestamp(self):
        rows = pg_fetch(
            "SELECT ((TIMESTAMP WITH TIME ZONE '2026-05-31 22:50:00+00' AT TIME ZONE 'Europe/Moscow')::date) AS d"
        )
        self.assertEqual(str(rows[0]["d"]), "2026-06-01")


class NotificationHistoryDateFilterTests(unittest.TestCase):
    ENTRY_ID = "92287186-418c-4cbc-af33-18d64e7a727b"

    def _entry_in_rows(self, rows):
        needle = self.ENTRY_ID
        for row in rows:
            blob = f"{row.get('id')} {row.get('related_entity_id')} {row.get('payload_json')}"
            if needle in blob:
                return True
        return False

    def test_late_income_entry_respects_moscow_business_date(self):
        try:
            exists = pg_fetch(
                "SELECT 1 FROM income_entries WHERE id=%s::uuid LIMIT 1",
                (self.ENTRY_ID,),
            )
        except Exception:
            self.skipTest("database unavailable")
        if not exists:
            self.skipTest("fixture entry missing")

        may_rows = fetch_notification_history_rows("2026-05-31", "2026-05-31", "all")
        june_rows = fetch_notification_history_rows("2026-06-01", "2026-06-01", "all")
        self.assertFalse(self._entry_in_rows(may_rows))
        self.assertTrue(self._entry_in_rows(june_rows))


if __name__ == "__main__":
    unittest.main()
