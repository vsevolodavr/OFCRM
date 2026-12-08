import unittest
from unittest.mock import patch

from app.web.web import app


class WebObservabilityTests(unittest.TestCase):
    def setUp(self):
        app.config.update(TESTING=True)
        self.client = app.test_client()

    def test_health_is_local_and_includes_safe_timing_headers(self):
        response = self.client.get("/health?token=must-not-be-logged")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["ok"], True)
        self.assertRegex(response.headers.get("X-Request-ID", ""), r"^[0-9a-f]{16}$")
        self.assertIn("request;dur=", response.headers.get("Server-Timing", ""))

    def test_ready_returns_service_unavailable_when_database_is_down(self):
        with patch("app.web.web.pg_one", side_effect=RuntimeError("db down")):
            response = self.client.get("/ready")

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.get_json(), {
            "ok": False,
            "service": "of_web",
            "database": False,
        })

    def test_ready_returns_ok_when_database_is_available(self):
        with patch("app.web.web.pg_one", return_value={"ok": 1}):
            response = self.client.get("/ready")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {
            "ok": True,
            "service": "of_web",
            "database": True,
        })


if __name__ == "__main__":
    unittest.main()
