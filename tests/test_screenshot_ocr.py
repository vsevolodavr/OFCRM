import unittest

from app.services.screenshot_ocr import (
    amounts_from_rows,
    choose_net,
    extract_json_object,
)


class ScreenshotOcrLogicTests(unittest.TestCase):
    def test_choose_net_prefers_validated_net(self):
        self.assertEqual(choose_net([30], [6], [24]), 24.0)

    def test_choose_net_computes_from_amount_fee(self):
        self.assertEqual(choose_net([30], [6], []), 24.0)

    def test_choose_net_accepts_net_only(self):
        self.assertEqual(choose_net([], [], [40]), 40.0)

    def test_choose_net_rejects_implausible_fee(self):
        self.assertIsNone(choose_net([100], [80], []))

    def test_rows_extract_net_list_like_paddle(self):
        rows = [
            {"amount": 30, "fee": 6, "net": 24},
            {"amount": 25, "fee": 5, "net": 20},
            {"amount": 21, "fee": 4.2, "net": 16.8},
            {"kind": "total", "amount": 76, "fee": 15.2, "net": 60.8},
        ]
        self.assertEqual(amounts_from_rows(rows), [24.0, 20.0, 16.8])

    def test_extract_json_from_fence(self):
        payload = extract_json_object('```json\n{"ok": true, "rows": []}\n```')
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["rows"], [])


if __name__ == "__main__":
    unittest.main()
