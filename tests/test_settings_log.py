"""Spec item 26: money settings log (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.services import expense_category_service as cats
from app.services import model_group_service as groups
from app.services import model_service as models
from app.services import platform_service as platforms
from app.services import settings_log_service as svc

PREFIX = "AUTO_TEST_log_"


def _cleanup():
    pg_exec("DELETE FROM miniapp_settings_log WHERE subject LIKE %s OR after_value LIKE %s", (PREFIX + "%", PREFIX + "%"))
    pg_exec("DELETE FROM miniapp_expense_categories WHERE name LIKE %s", (PREFIX + "%",))
    pg_exec("DELETE FROM models WHERE name LIKE %s", (PREFIX + "%",))
    pg_exec("DELETE FROM miniapp_model_groups WHERE name LIKE %s", (PREFIX + "%",))
    pg_exec("DELETE FROM miniapp_platforms WHERE name LIKE %s", (PREFIX + "%",))


def _rows():
    entries = svc.list_log_payload()[0]["entries"]
    return [(e["setting"], e["subject"], e["before_value"], e["after_value"])
            for e in entries if PREFIX in (e["subject"] + e["after_value"])]


class SettingsLogTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_category_lifecycle_is_logged(self):
        payload, _ = cats.create_category_payload({"name": PREFIX + "A"}, None)
        svc.record_category_changes([payload["change"]], None)
        cid = payload["category"]["id"]
        payload, _ = cats.update_category_payload(cid, {"name": PREFIX + "B"}, None)
        svc.record_category_changes(payload["changes"], None)
        payload, _ = cats.update_category_payload(cid, {"archived": True}, None)
        svc.record_category_changes(payload["changes"], None)
        payload, _ = cats.delete_category_payload(cid)
        svc.record_category_changes(payload["changes"], None)
        self.assertEqual(_rows(), [
            ("expense_category_delete", PREFIX + "B", PREFIX + "B", ""),
            ("expense_category_archive", PREFIX + "B", PREFIX + "B", PREFIX + "B"),
            ("expense_category_rename", PREFIX + "A", PREFIX + "A", PREFIX + "B"),
            ("expense_category_create", PREFIX + "A", "", PREFIX + "A"),
        ])

    def test_platform_and_group_changes_are_logged(self):
        payload, _ = platforms.create_platform_payload({"name": PREFIX + "Plat"}, None)
        svc.record_changes(payload["changes"], None)
        payload, _ = platforms.update_platform_payload(payload["platform"]["id"], {"name": PREFIX + "Plat2"})
        svc.record_changes(payload["changes"], None)
        payload, _ = models.create_model_payload({"name": PREFIX + "page"}, None)
        mid = str(payload["model"]["id"])
        payload, _ = groups.create_group_payload({"name": PREFIX + "Sasha", "model_ids": [mid]}, None)
        svc.record_changes(payload["changes"], None)
        self.assertEqual(_rows(), [
            # a new page gets the default 25%: it becomes the model's %, the page % does not change
            ("page_model_percent", PREFIX + "Sasha", "", "25%"),
            ("page_group", PREFIX + "page", "", PREFIX + "Sasha"),
            ("platform_rename", PREFIX + "Plat", PREFIX + "Plat", PREFIX + "Plat2"),
            ("platform_create", PREFIX + "Plat", "", PREFIX + "Plat"),
        ])

    def test_filter_by_group(self):
        svc.record("expense_category_create", PREFIX + "x", "", PREFIX + "x", None)
        svc.record("page_group", PREFIX + "y", "", PREFIX + "g", None)
        got = [e["setting"] for e in svc.list_log_payload("page")[0]["entries"] if PREFIX in e["subject"]]
        self.assertEqual(got, ["page_group"])
        # unknown group = no filter
        self.assertEqual(len([e for e in svc.list_log_payload("bogus")[0]["entries"] if PREFIX in e["subject"]]), 2)

    def test_log_failure_does_not_raise(self):
        svc.record("expense_category_create", PREFIX + "z", "", "", "not-a-uuid")
        self.assertIsNone(pg_one("SELECT 1 AS x FROM miniapp_settings_log WHERE subject=%s", (PREFIX + "z",)))


if __name__ == "__main__":
    unittest.main()
