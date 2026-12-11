"""Spec item 26: money settings log (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.services import expense_category_service as cats
from app.services import model_service as models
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

    def test_page_changes_and_new_platform_are_logged(self):
        payload, _ = models.create_model_payload({"name": PREFIX + "page"}, None)
        mid = str(payload["model"]["id"])
        payload, status = models.update_model_payload(mid, {"platform_name": PREFIX + "Plat", "group_name": PREFIX + "Sasha"})
        self.assertEqual(status, 200, payload)
        svc.record_model_changes(payload["changes"], None)
        self.assertEqual(_rows(), [
            ("page_group", PREFIX + "page", "", PREFIX + "Sasha"),
            ("page_platform", PREFIX + "page", "OnlyFans", PREFIX + "Plat"),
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
