import unittest
from unittest.mock import patch

from app.services.admin_bot_message_service import format_admin_bot_message


class AdminBotLateIncomeMessageTests(unittest.TestCase):
    def test_variant_a_pending_late_income_card(self):
        payload = {
            "kind": "payment_request",
            "late_income": True,
            "require_action": True,
            "late_income_occurred_at": "2026-06-08T09:56:00+00:00",
            "operator_display_name": "Катя",
            "operator_username": "Katreen_R",
            "model": "Alex3",
            "type": "alt",
            "subtype": "Карта",
            "amount": 60,
            "note": "card_comment:Андре",
            "requisite": {"payment_type": "card", "value": "4441111400641837"},
        }
        text = format_admin_bot_message(payload)
        self.assertIn("Долет · на подтверждении", text)
        self.assertIn("Оператор: Катя @Katreen_R", text)
        self.assertIn("Модель: Alex3", text)
        self.assertIn("Сумма: $60 · Карта", text)
        self.assertIn("Когда был доход: 08.06.2026, 12:56", text)
        self.assertIn("Карта: 4441 1114 0064 1837", text)
        self.assertIn("Комментарий: Андре", text)
        self.assertNotIn("Дата долета:", text)
        self.assertNotIn("Тип: Карта", text)

    def test_variant_d_late_income_info(self):
        payload = {
            "kind": "late_income_info",
            "late_income": True,
            "require_action": False,
            "late_income_occurred_at": "2026-06-08T12:30:00+00:00",
            "operator_display_name": "Катя",
            "model": "Alex3",
            "type": "standard",
            "subtype": "",
            "amount": 160,
        }
        text = format_admin_bot_message(payload)
        self.assertIn("Долет зафиксирован", text)
        self.assertIn("Alex3 · OnlyFans · $160", text)
        self.assertIn("🕐 08.06.2026, 15:30", text)

    @patch("app.services.admin_bot_message_service.get_operator_active_goal_state")
    def test_variant_a_includes_goal_without_current_entry(self, goal_mock):
        goal_mock.return_value = {"target_amount": 5000, "period_total": 2481.8}
        payload = {
            "entry_id": "entry-1",
            "kind": "payment_request",
            "late_income": True,
            "require_action": True,
            "late_income_occurred_at": "2026-06-08T09:56:00+00:00",
            "operator_display_name": "Катя",
            "model": "Alex3",
            "type": "alt",
            "subtype": "Карта",
            "amount": 60,
            "requisite": {"payment_type": "card", "value": "4441111400641837"},
        }
        text = format_admin_bot_message(payload, operator_id="op-1")
        self.assertIn("Цель периода: $2481.80 / $5000 (50%)", text)
        goal_mock.assert_called_once_with("op-1", exclude_entry_id="entry-1")


if __name__ == "__main__":
    unittest.main()
