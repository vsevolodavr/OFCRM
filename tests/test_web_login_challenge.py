import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from app.web.web import app
from app.services.web_login_challenge_service import (
    _expired,
    _hash_token,
    approve_challenge,
    claim_challenge,
    deny_challenge,
)


class WebLoginChallengeTests(unittest.TestCase):
    def test_internal_approve_requires_shared_secret(self):
        app.config.update(TESTING=True)
        response = app.test_client().post(
            "/internal/web-login/approve",
            json={"token": "token", "id": 123},
        )
        self.assertEqual(response.status_code, 401)

    def test_tokens_are_stored_as_one_way_hashes(self):
        self.assertNotEqual(_hash_token("challenge"), "challenge")
        self.assertEqual(_hash_token("challenge"), _hash_token("challenge"))

    def test_expiry_is_checked_in_utc(self):
        now = datetime.now(timezone.utc)
        self.assertFalse(_expired({"expires_at": now + timedelta(seconds=1)}))
        self.assertTrue(_expired({"expires_at": now - timedelta(seconds=1)}))

    @patch("app.services.web_login_challenge_service.pg_one")
    @patch("app.services.web_login_challenge_service.pg_exec")
    def test_expired_pending_challenge_is_transitioned_to_expired(self, pg_exec, pg_one):
        pg_one.return_value = {
            "id": "challenge-id",
            "status": "pending",
            "expires_at": datetime.now(timezone.utc) - timedelta(minutes=1),
        }

        from app.services.web_login_challenge_service import get_challenge

        result = get_challenge("raw-token")

        self.assertEqual(result["status"], "expired")
        pg_exec.assert_called_once()
        self.assertIn("status='expired'", pg_exec.call_args.args[0])

    def test_approve_rejects_missing_telegram_identity(self):
        self.assertEqual(approve_challenge("token", {}), (False, "invalid_telegram_id"))

    @patch("app.services.web_login_challenge_service.pg_exec")
    def test_deny_is_one_shot(self, pg_exec):
        pg_exec.return_value = {"id": "challenge-id"}
        self.assertEqual(deny_challenge("token"), (True, ""))
        pg_exec.return_value = None
        self.assertEqual(deny_challenge("token"), (False, "challenge_not_pending"))

    @patch("app.services.web_login_challenge_service.pg_exec")
    @patch("app.services.web_login_challenge_service.pg_conn")
    def test_claim_is_atomic_and_replay_returns_no_identity(self, pg_conn, pg_exec):
        class Connection:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        pg_conn.return_value = Connection()
        pg_exec.return_value = {"telegram_id": 123}
        self.assertEqual(claim_challenge("token"), {"telegram_id": 123})
        self.assertIn("status='approved'", pg_exec.call_args.args[0])
        pg_exec.return_value = None
        self.assertIsNone(claim_challenge("token"))


if __name__ == "__main__":
    unittest.main()
