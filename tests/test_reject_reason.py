"""Spec item 25: rejecting an income entry requires a reason; the chatter gets it in the bot message."""

import unittest

from app.services import notification_service as ns


class RejectReasonTests(unittest.TestCase):
    def test_reason_required(self):
        self.assertEqual(ns.parse_reject_reason({}), (None, "reason_required"))
        self.assertEqual(ns.parse_reject_reason({"comment": "Отклонено администратором"}), (None, "reason_required"))
        self.assertEqual(ns.parse_reject_reason({"reason": "bogus"}), (None, "reason_required"))

    def test_other_needs_comment(self):
        self.assertEqual(ns.parse_reject_reason({"reason": "other"}), (None, "comment_required"))
        self.assertEqual(ns.parse_reject_reason({"reason": "other", "comment": "   "}), (None, "comment_required"))
        reason, err = ns.parse_reject_reason({"reason": "other", "comment": "  скрин  с другой  страницы "})
        self.assertIsNone(err)
        self.assertEqual(reason["text"], "скрин с другой страницы")

    def test_text_with_and_without_comment(self):
        reason, _ = ns.parse_reject_reason({"reason": "amount_mismatch"})
        self.assertEqual((reason["code"], reason["label"], reason["text"]), ("amount_mismatch", "Сумма не сходится", "Сумма не сходится"))
        reason, _ = ns.parse_reject_reason({"reason": "duplicate", "comment": "уже внёс Влад"})
        self.assertEqual(reason["text"], "Дубль: уже внёс Влад")

    def test_all_codes(self):
        self.assertEqual(set(ns.REJECT_REASONS), {"no_screen", "amount_mismatch", "duplicate", "wrong_model", "other"})

    def test_bot_body(self):
        body = ns._rejected_body({"model": "Alex1", "type": "Crypto", "subtype": "TG Wallet", "amount": 1200}, "Дубль")
        self.assertEqual(body, "Администратор отклонил платеж: Alex1 · Crypto · TG Wallet · $1 200.00\nПричина: Дубль")
        self.assertEqual(ns._rejected_body({}, "Нет скрина"), "Администратор отклонил платеж.\nПричина: Нет скрина")
        body = ns._rejected_body({"model": "Alex3", "type": "kpi", "subtype": "Новый закреп 80+"}, "Дубль")
        self.assertEqual(body, "Администратор отклонил платеж: Alex3 · KPI · Новый закреп 80+\nПричина: Дубль")


if __name__ == "__main__":
    unittest.main()
