"""Owner, 2026-12-11: pages belong to a platform; income form shows a platform's pages only (ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.repositories import platform_repo
from app.services import model_service, platform_service as svc

P = "AUTO_TEST_plp_"


def _cleanup():
    pg_exec("DELETE FROM models WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_platforms WHERE name LIKE %s", (P + "%",))


def _page(name):
    return str(model_service.create_model_payload({"name": P + name}, None)[0]["model"]["id"])


def _pages_of(name):
    return set(next(p for p in svc.list_platforms_payload()[0]["platforms"] if p["name"] == name)["page_ids"])


class PlatformPagesTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_new_page_is_onlyfans_and_moves(self):
        a, b = _page("a"), _page("b")
        self.assertTrue({a, b} <= _pages_of("OnlyFans"))
        plat = svc.create_platform_payload({"name": P + "X"}, None)[0]["platform"]
        payload, status = svc.set_platform_pages_payload(plat["id"], [a])
        self.assertEqual(status, 200)
        self.assertEqual([c["setting"] for c in payload["changes"]], ["page_platform"])
        self.assertEqual((payload["changes"][0]["before"], payload["changes"][0]["after"]), ("OnlyFans", P + "X"))
        self.assertEqual(_pages_of(P + "X"), {a})
        self.assertNotIn(a, _pages_of("OnlyFans"))
        # Unticked -> back to OnlyFans.
        svc.set_platform_pages_payload(plat["id"], [])
        self.assertIn(a, _pages_of("OnlyFans"))

    def test_onlyfans_list_cannot_drop_pages(self):
        a = _page("c")
        of = platform_repo.get_platform_by_name("OnlyFans")
        payload, _ = svc.set_platform_pages_payload(of["id"], [])
        self.assertIn(a, _pages_of("OnlyFans"))
        self.assertFalse([c for c in payload["changes"] if c["subject"] == P + "c"])

    def test_deleted_platform_returns_pages(self):
        a = _page("d")
        plat = svc.create_platform_payload({"name": P + "Y"}, None)[0]["platform"]
        svc.set_platform_pages_payload(plat["id"], [a])
        svc.delete_platform_payload(plat["id"])
        self.assertIn(a, _pages_of("OnlyFans"))
        self.assertIsNotNone(pg_one("SELECT 1 AS x FROM models WHERE id=%s", (a,)))


if __name__ == "__main__":
    unittest.main()
