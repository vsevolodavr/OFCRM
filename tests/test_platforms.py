"""Spec item 2: income platforms managed like requisites (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.services import platform_service as svc

P = "AUTO_TEST_plat_"


def _cleanup():
    pg_exec("DELETE FROM income_entries WHERE entry_type='standard' AND entry_subtype LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_platforms WHERE name LIKE %s", (P + "%",))


def _entry(subtype):
    """A copy of any existing income entry with this platform name (deleted in cleanup)."""
    pg_exec(
        """INSERT INTO income_entries (operator_id, model_id, entry_type, entry_subtype, amount, status, occurred_at)
           SELECT operator_id, model_id, 'standard', %s, 1, 'rejected', occurred_at FROM income_entries LIMIT 1""",
        (subtype,),
    )


def _by_name(name):
    return next((p for p in svc.list_platforms_payload()[0]["platforms"] if p["name"] == name), None)


class PlatformTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_defaults_onlyfans_first_and_system(self):
        names = [p["name"] for p in svc.active_platforms()]
        self.assertEqual(names[0], "OnlyFans")
        self.assertIn("Fansly", names)
        self.assertTrue(svc.active_platforms()[0]["is_system"])

    def test_income_platform_resolution(self):
        self.assertEqual(svc.resolve_income_platform(""), ("", None))
        self.assertEqual(svc.resolve_income_platform("onlyfans"), ("", None))
        self.assertEqual(svc.resolve_income_platform("fansly"), ("Fansly", None))
        self.assertEqual(svc.resolve_income_platform(P + "nope"), (None, "platform_not_found"))

    def test_create_duplicate_rename_moves_entries(self):
        payload, status = svc.create_platform_payload({"name": P + "A"}, None)
        self.assertEqual(status, 200, payload)
        self.assertEqual(svc.create_platform_payload({"name": (P + "a").upper()}, None)[1], 409)
        _entry(P + "A")
        pid = payload["platform"]["id"]
        payload, status = svc.update_platform_payload(pid, {"name": P + "B"})
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["changes"][0]["entries"], 1)
        n = pg_one("SELECT count(*)::int AS n FROM income_entries WHERE entry_subtype=%s", (P + "B",))["n"]
        self.assertEqual(n, 1)
        self.assertEqual(_by_name(P + "B")["entries_count"], 1)

    def test_onlyfans_is_protected(self):
        of = _by_name("OnlyFans")
        self.assertEqual(svc.update_platform_payload(of["id"], {"name": "OF2"})[1], 400)
        self.assertEqual(svc.delete_platform_payload(of["id"])[1], 400)
        fansly = _by_name("Fansly")
        self.assertEqual(svc.update_platform_payload(fansly["id"], {"name": "onlyfans"})[1], 400)

    def test_delete_without_entries_removes_with_entries_archives(self):
        a = svc.create_platform_payload({"name": P + "empty"}, None)[0]["platform"]["id"]
        payload, _ = svc.delete_platform_payload(a)
        self.assertFalse(payload["archived"])
        self.assertIsNone(_by_name(P + "empty"))
        b = svc.create_platform_payload({"name": P + "used"}, None)[0]["platform"]["id"]
        _entry(P + "used")
        payload, _ = svc.delete_platform_payload(b)
        self.assertTrue(payload["archived"])
        self.assertTrue(_by_name(P + "used")["archived"])
        self.assertNotIn(P + "used", [p["name"] for p in svc.active_platforms()])
        self.assertEqual(svc.resolve_income_platform(P + "used")[1], "platform_not_found")
        # returned from the archive
        self.assertEqual(svc.update_platform_payload(b, {"archived": False})[1], 200)
        self.assertIn(P + "used", [p["name"] for p in svc.active_platforms()])


if __name__ == "__main__":
    unittest.main()
