"""Spec item 17: pages grouped under one model (person) (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec
from app.services import model_group_service as svc
from app.services import model_service

P = "AUTO_TEST_grp_"


def _cleanup():
    pg_exec("DELETE FROM models WHERE name LIKE %s", (P + "%",))
    pg_exec("DELETE FROM miniapp_model_groups WHERE name LIKE %s", (P + "%",))


def _page(name):
    payload, status = model_service.create_model_payload({"name": P + name}, None)
    assert status == 200, payload
    return str(payload["model"]["id"])


def _group(name):
    return next((g for g in svc.list_groups_payload()[0]["groups"] if g["name"] == P + name), None)


def _member_names(name):
    g = _group(name)
    return sorted(m["name"] for m in g["models"]) if g else None


def _page_row(mid):
    return next(m for m in model_service.get_models_payload()[0]["models"] if str(m["id"]) == mid)


class ModelGroupTests(unittest.TestCase):
    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_create_group_from_existing_pages(self):
        a, b, c = _page("a1"), _page("a2"), _page("a3")
        payload, status = svc.create_group_payload({"name": P + "Sasha", "model_ids": [a, b, c]}, None)
        self.assertEqual(status, 200, payload)
        self.assertEqual(_member_names("Sasha"), [P + "a1", P + "a2", P + "a3"])
        self.assertEqual(_page_row(a)["group_name"], P + "Sasha")
        self.assertEqual([c["setting"] for c in payload["changes"]], ["page_group"] * 3)

    def test_requires_name_and_pages_unique_name(self):
        a = _page("b1")
        self.assertEqual(svc.create_group_payload({"name": "", "model_ids": [a]}, None)[1], 400)
        self.assertEqual(svc.create_group_payload({"name": P + "X", "model_ids": []}, None)[1], 400)
        svc.create_group_payload({"name": P + "X", "model_ids": [a]}, None)
        self.assertEqual(svc.create_group_payload({"name": P + "X", "model_ids": [a]}, None)[1], 409)

    def test_move_page_between_groups_and_set_members(self):
        a, b = _page("c1"), _page("c2")
        svc.create_group_payload({"name": P + "One", "model_ids": [a, b]}, None)
        payload, _ = svc.create_group_payload({"name": P + "Two", "model_ids": [b]}, None)
        self.assertEqual(payload["changes"][0]["before"], P + "One")
        self.assertEqual(_member_names("One"), [P + "c1"])
        g = _group("One")
        svc.update_group_payload(g["id"], {"name": P + "Uno", "model_ids": []})
        # empty group is removed, page unbound
        self.assertIsNone(_group("Uno"))
        self.assertIsNone(_page_row(a)["group_name"])

    def test_delete_group_keeps_pages(self):
        a = _page("d1")
        svc.create_group_payload({"name": P + "Del", "model_ids": [a]}, None)
        payload, status = svc.delete_group_payload(_group("Del")["id"])
        self.assertEqual(status, 200)
        self.assertIsNone(_group("Del"))
        self.assertIsNone(_page_row(a)["group_name"])
        self.assertEqual(payload["changes"][0]["setting"], "page_model_delete")

    def test_unknown_page_rejected(self):
        a = _page("e1")
        bad = "00000000-0000-0000-0000-000000000000"
        self.assertEqual(svc.create_group_payload({"name": P + "Bad", "model_ids": [a, bad]}, None)[1], 400)
        self.assertIsNone(_group("Bad"))


if __name__ == "__main__":
    unittest.main()
