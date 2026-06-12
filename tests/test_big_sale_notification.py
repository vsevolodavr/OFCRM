import unittest

from app.services.activity_service import big_sale_event_type_for_amount


class BigSaleEventTypeTests(unittest.TestCase):
    def test_returns_highest_threshold_only(self):
        self.assertIsNone(big_sale_event_type_for_amount(499))
        self.assertEqual(big_sale_event_type_for_amount(500), "big_sale_500_plus")
        self.assertEqual(big_sale_event_type_for_amount(699), "big_sale_500_plus")
        self.assertEqual(big_sale_event_type_for_amount(700), "big_sale_700_plus")
        self.assertEqual(big_sale_event_type_for_amount(1207), "big_sale_1000_plus")
        self.assertEqual(big_sale_event_type_for_amount(1499), "big_sale_1000_plus")
        self.assertEqual(big_sale_event_type_for_amount(1999), "big_sale_1500_plus")
        self.assertEqual(big_sale_event_type_for_amount(2500), "big_sale_2000_plus")


if __name__ == "__main__":
    unittest.main()
