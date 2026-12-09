"""Spec item 7: payroll history shows stored payout amounts and who paid (no recalculation of closed periods)."""

import unittest
from unittest import mock

from app.services import payroll_service


class StoredPayoutAmountsTests(unittest.TestCase):
    def test_keeps_saved_amounts_as_numbers(self):
        row = {"total_amount": "1381.95", "base_amount": "614.20", "bonus_amount": "767.75"}
        self.assertEqual(
            payroll_service._stored_payout_amounts(row),
            {"stored_total_amount": 1381.95, "stored_base_amount": 614.20, "stored_bonus_amount": 767.75},
        )

    def test_missing_or_bad_values_are_zero(self):
        out = payroll_service._stored_payout_amounts({"total_amount": None, "base_amount": "x"})
        self.assertEqual(out, {"stored_total_amount": 0.0, "stored_base_amount": 0.0, "stored_bonus_amount": 0.0})

    def test_decoration_does_not_change_stored_value(self):
        row = {"total_amount": "1381.95"}
        stored = payroll_service._stored_payout_amounts(row)
        row["total_amount"] = 1535.50  # what display decoration may put there for an old period
        row.update(stored)
        self.assertEqual(row["stored_total_amount"], 1381.95)


class PaidByNamesTests(unittest.TestCase):
    def test_names_only_for_paid_rows(self):
        rows = [
            {"status": "paid", "payload_json": {"paid_by_user_id": "u1"}},
            {"status": "pending", "payload_json": {}, "created_by_user_id": "u2"},
            {"status": "paid", "payload_json": {}, "created_by_user_id": "u3"},
        ]
        with mock.patch.object(
            payroll_service, "pg_fetch", return_value=[{"id": "u1", "display_name": "Vlad"}, {"id": "u3", "display_name": "Artur"}]
        ) as fetch:
            payroll_service._attach_paid_by_names(rows)
        self.assertEqual([r["paid_by_name"] for r in rows], ["Vlad", "", "Artur"])
        self.assertEqual(sorted(fetch.call_args[0][1][0]), ["u1", "u3"])
        self.assertTrue(all("_paid_by_uid" not in r for r in rows))

    def test_no_query_when_nobody_paid(self):
        rows = [{"status": "pending", "payload_json": {}}]
        with mock.patch.object(payroll_service, "pg_fetch") as fetch:
            payroll_service._attach_paid_by_names(rows)
        fetch.assert_not_called()
        self.assertEqual(rows[0]["paid_by_name"], "")


if __name__ == "__main__":
    unittest.main()
