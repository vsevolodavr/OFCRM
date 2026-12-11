"""Spec items 2 + 17: page platform and grouping pages under a model (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.services import model_service as svc

PREFIX = "AUTO_TEST_page_"


def _cleanup():
    pg_exec("DELETE FROM models WHERE name LIKE %s", (PREFIX + "%",))
    pg_exec("DELETE FROM miniapp_model_groups WHERE name LIKE %s", (PREFIX + "%",))
    pg_exec("DELETE FROM miniapp_platforms WHERE name LIKE %s", (PREFIX + "%",))


def _model(name):
    payload, status = svc.create_model_payload({"name": name}, None)
    assert status == 200, payload
    return str(payload["model"]["id"])


def _settings(model_id):
    return pg_one(
        """SELECT pl.name AS platform, g.name AS grp FROM miniapp_model_page_settings s
           LEFT JOIN miniapp_platforms pl ON pl.id=s.platform_id LEFT JOIN miniapp_model_groups g ON g.id=s.group_id
           WHERE s.model_id=%s""",
        (model_id,),
    ) or {}


class PageSettingsTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_default_platform_and_listing(self):
        mid = _model(PREFIX + "p1")
        row = next(m for m in svc.get_models_payload()[0]["models"] if str(m["id"]) == mid)
        self.assertEqual(row["platform_name"], "OnlyFans")
        self.assertIsNone(row["group_name"])

    def test_platform_change_is_reported(self):
        mid = _model(PREFIX + "p2")
        payload, status = svc.update_model_payload(mid, {"platform_name": "Fansly"})
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["changes"], [{"setting": "page_platform", "subject": PREFIX + "p2", "before": "OnlyFans", "after": "Fansly"}])
        self.assertEqual(_settings(mid)["platform"], "Fansly")
        # same value again: no change recorded
        self.assertEqual(svc.update_model_payload(mid, {"platform_name": "Fansly"})[0]["changes"], [])

    def test_new_platform_created_once(self):
        a = _model(PREFIX + "p3")
        b = _model(PREFIX + "p4")
        svc.update_model_payload(a, {"platform_name": PREFIX + "Plat"})
        svc.update_model_payload(b, {"platform_name": PREFIX + "plat"})  # case-insensitive match
        n = pg_one("SELECT count(*)::int AS n FROM miniapp_platforms WHERE lower(name)=lower(%s)", (PREFIX + "plat",))["n"]
        self.assertEqual(n, 1)
        self.assertEqual(_settings(b)["platform"], PREFIX + "Plat")

    def test_group_bind_move_unbind_keeps_platform(self):
        a = _model(PREFIX + "g1")
        svc.update_model_payload(a, {"platform_name": "Fansly", "group_name": PREFIX + "Sasha"})
        self.assertEqual(_settings(a), {"platform": "Fansly", "grp": PREFIX + "Sasha"})
        payload, _ = svc.update_model_payload(a, {"group_name": PREFIX + "Diana"})
        self.assertEqual(payload["changes"][0]["before"], PREFIX + "Sasha")
        self.assertEqual(payload["changes"][0]["after"], PREFIX + "Diana")
        # empty group removed automatically
        self.assertIsNone(pg_one("SELECT 1 AS x FROM miniapp_model_groups WHERE name=%s", (PREFIX + "Sasha",)))
        svc.update_model_payload(a, {"group_id": ""})
        self.assertEqual(_settings(a), {"platform": "Fansly", "grp": None})

    def test_unknown_ids_rejected(self):
        a = _model(PREFIX + "x1")
        self.assertEqual(svc.update_model_payload(a, {"group_id": "00000000-0000-0000-0000-000000000000"})[1], 400)
        self.assertEqual(svc.update_model_payload(a, {"platform_id": "00000000-0000-0000-0000-000000000000"})[1], 400)

    def test_only_page_settings_is_valid_update(self):
        a = _model(PREFIX + "x2")
        payload, status = svc.update_model_payload(a, {"group_name": PREFIX + "G"})
        self.assertEqual(status, 200, payload)
        self.assertEqual(svc.update_model_payload(a, {})[1], 400)


if __name__ == "__main__":
    unittest.main()
