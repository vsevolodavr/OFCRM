"""Spec item 6: expense categories in settings (integration, runs on ofbot_test)."""

import unittest
from uuid import uuid4

from app.db.pg import pg_exec, pg_one
from app.services import expense_category_service as svc
from app.services.income_service import create_expense_payload

PREFIX = "AUTO_TEST_cat_"


def _cleanup():
    pg_exec("DELETE FROM miniapp_expenses WHERE expense_type LIKE %s", (PREFIX + "%",))
    pg_exec("DELETE FROM miniapp_expense_categories WHERE name LIKE %s", (PREFIX + "%",))


def _cat(name):
    return pg_one("SELECT id::text AS id, name, archived_at FROM miniapp_expense_categories WHERE name=%s", (name,))


def _expenses(name):
    return int(pg_one("SELECT count(*)::int AS n FROM miniapp_expenses WHERE expense_type=%s", (name,))["n"])


def _add_expense(category, amount=10):
    payload, status = create_expense_payload(
        {"amount": amount, "type": category, "comment": "AUTO_TEST"}, str(uuid4()), None
    )
    assert status == 200, payload


class ExpenseCategoriesTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_typed_category_joins_list_and_rename_moves_old_expenses(self):
        _add_expense(PREFIX + "a")
        _add_expense(PREFIX + "a")
        cat = _cat(PREFIX + "a")
        self.assertIsNotNone(cat)
        payload, status = svc.update_category_payload(cat["id"], {"name": PREFIX + "b"}, None)
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["changes"][0], {"action": "rename", "before": PREFIX + "a", "after": PREFIX + "b", "expenses": 2})
        self.assertEqual(_expenses(PREFIX + "a"), 0)
        self.assertEqual(_expenses(PREFIX + "b"), 2)

    def test_rename_onto_existing_needs_merge(self):
        _add_expense(PREFIX + "x")
        _add_expense(PREFIX + "y")
        x = _cat(PREFIX + "x")
        payload, status = svc.update_category_payload(x["id"], {"name": PREFIX + "y"}, None)
        self.assertEqual(status, 409)
        self.assertEqual(payload["error"], "name_taken")
        self.assertEqual(_expenses(PREFIX + "x"), 1)
        payload, status = svc.update_category_payload(x["id"], {"name": PREFIX + "y", "merge": True}, None)
        self.assertEqual(status, 200, payload)
        self.assertIsNone(_cat(PREFIX + "x"))
        self.assertEqual(_expenses(PREFIX + "y"), 2)

    def test_archive_hides_from_active_but_keeps_expenses(self):
        _add_expense(PREFIX + "arch")
        c = _cat(PREFIX + "arch")
        svc.update_category_payload(c["id"], {"archived": True}, None)
        listed, _ = svc.list_categories_payload()
        row = next(r for r in listed["categories"] if r["name"] == PREFIX + "arch")
        self.assertTrue(row["archived"])
        self.assertEqual(row["expenses_count"], 1)
        self.assertEqual(_expenses(PREFIX + "arch"), 1)
        # list order: archived after active
        names = [r["name"] for r in listed["categories"]]
        self.assertTrue(all(not r["archived"] for r in listed["categories"][: names.index(PREFIX + "arch")]))

    def test_delete_only_without_expenses(self):
        payload, status = svc.create_category_payload({"name": PREFIX + "empty"}, None)
        self.assertEqual(status, 200, payload)
        _add_expense(PREFIX + "used")
        used = _cat(PREFIX + "used")
        payload, status = svc.delete_category_payload(used["id"])
        self.assertEqual((status, payload["error"]), (409, "has_expenses"))
        payload, status = svc.delete_category_payload(_cat(PREFIX + "empty")["id"])
        self.assertEqual(status, 200, payload)
        self.assertIsNone(_cat(PREFIX + "empty"))

    def test_create_duplicate_and_blank(self):
        self.assertEqual(svc.create_category_payload({"name": "  "}, None)[1], 400)
        svc.create_category_payload({"name": PREFIX + "dup"}, None)
        payload, status = svc.create_category_payload({"name": "  " + PREFIX + "dup "}, None)
        self.assertEqual((status, payload["error"]), (409, "name_taken"))

    def test_reorder(self):
        a = svc.create_category_payload({"name": PREFIX + "1"}, None)[0]["category"]["id"]
        b = svc.create_category_payload({"name": PREFIX + "2"}, None)[0]["category"]["id"]
        svc.reorder_categories_payload({"ids": [b, a]})
        sa = pg_one("SELECT sort_order FROM miniapp_expense_categories WHERE id::text=%s", (a,))["sort_order"]
        sb = pg_one("SELECT sort_order FROM miniapp_expense_categories WHERE id::text=%s", (b,))["sort_order"]
        self.assertLess(sb, sa)


if __name__ == "__main__":
    unittest.main()
