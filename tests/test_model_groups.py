"""Spec item 17: pages grouped under one model (person) (integration on ofbot_test)."""

import unittest

from app.db.pg import pg_exec, pg_one
from app.services import model_group_service as svc
from app.services import model_service

P = "AUTO_TEST_grp_"


def _cleanup():
    pg_exec("DELETE FROM miniapp_expenses WHERE comment LIKE %s", (P + "%",))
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
        self.assertEqual([c["setting"] for c in payload["changes"] if c["setting"] == "page_group"], ["page_group"] * 3)
        # Pages share a % already: it becomes the group % and no page % changes.
        self.assertNotIn("page_percent", [c["setting"] for c in payload["changes"]])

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


def _pct(mid):
    row = pg_one("SELECT payout_percent::float AS p FROM miniapp_model_payout_settings WHERE model_id=%s", (mid,))
    return None if not row else row["p"]


def _set_pct(mid, pct):
    pg_exec("""INSERT INTO miniapp_model_payout_settings (model_id, payout_percent, updated_at, created_at)
               VALUES (%s, %s, now(), now())
               ON CONFLICT (model_id) DO UPDATE SET payout_percent=EXCLUDED.payout_percent""", (mid, pct))


class ModelGroupPercentTests(unittest.TestCase):
    """Owner: one payout % per model (group); pages stay payroll units and get the group %."""

    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_common_page_percent_becomes_group_percent(self):
        a, b = _page("p1"), _page("p2")
        _set_pct(a, 0.3)
        _set_pct(b, 0.3)
        payload, status = svc.create_group_payload({"name": P + "Jane", "model_ids": [a, b]}, None)
        self.assertEqual(status, 200, payload)
        self.assertAlmostEqual(_group_pct("Jane"), 0.3)
        self.assertEqual((_pct(a), _pct(b)), (0.3, 0.3))

    def test_different_page_percents_leave_group_percent_empty_and_pages_unchanged(self):
        a, b = _page("q1"), _page("q2")
        _set_pct(a, 0.25)
        _set_pct(b, 0.3)
        svc.create_group_payload({"name": P + "Mix", "model_ids": [a, b]}, None)
        self.assertIsNone(_group_pct("Mix"))
        self.assertEqual((_pct(a), _pct(b)), (0.25, 0.3))

    def test_group_percent_is_copied_to_all_pages_and_logged(self):
        a, b = _page("r1"), _page("r2")
        _set_pct(a, 0.25)
        _set_pct(b, 0.3)
        svc.create_group_payload({"name": P + "Set", "model_ids": [a, b]}, None)
        gid = _group("Set")["id"]
        payload, status = svc.update_group_payload(gid, {"payout_percent": 0.2}, None)
        self.assertEqual(status, 200, payload)
        self.assertEqual((_pct(a), _pct(b)), (0.2, 0.2))
        self.assertAlmostEqual(_group_pct("Set"), 0.2)
        settings = [(c["setting"], c["before"], c["after"]) for c in payload["changes"]]
        self.assertIn(("page_model_percent", "", "20%"), settings)
        self.assertEqual(sorted(s for s in settings if s[0] == "page_percent"),
                         [("page_percent", "25%", "20%"), ("page_percent", "30%", "20%")])

    def test_page_joining_group_gets_group_percent(self):
        a, b = _page("s1"), _page("s2")
        _set_pct(a, 0.25)
        _set_pct(b, 0.3)
        svc.create_group_payload({"name": P + "Join", "model_ids": [a]}, None)
        gid = _group("Join")["id"]
        svc.update_group_payload(gid, {"model_ids": [a, b]}, None)
        self.assertEqual(_pct(b), 0.25)

    def test_percent_needs_payroll_access_and_valid_value(self):
        a, b = _page("t1"), _page("t2")
        _set_pct(a, 0.25)
        _set_pct(b, 0.3)
        svc.create_group_payload({"name": P + "Acc", "model_ids": [a]}, None)
        gid = _group("Acc")["id"]
        self.assertEqual(svc.update_group_payload(gid, {"payout_percent": 0.2}, None, can_set_percent=False)[1], 403)
        # adding a page whose % would change is refused too, nothing is saved
        self.assertEqual(svc.update_group_payload(gid, {"model_ids": [a, b]}, None, can_set_percent=False)[1], 403)
        self.assertEqual(_member_names("Acc"), [P + "t1"])
        self.assertEqual(_pct(b), 0.3)
        self.assertEqual(svc.update_group_payload(gid, {"payout_percent": 1.5}, None)[1], 400)
        self.assertEqual(svc.update_group_payload(gid, {"payout_percent": "x"}, None)[1], 400)

    def test_percents_hidden_without_payroll_access(self):
        a = _page("u1")
        _set_pct(a, 0.25)
        svc.create_group_payload({"name": P + "Hid", "model_ids": [a]}, None)
        payload, _ = svc.list_groups_payload(with_percents=False)
        g = next(x for x in payload["groups"] if x["name"] == P + "Hid")
        self.assertNotIn("payout_percent", g)
        self.assertNotIn("page_percents", payload)
        self.assertEqual(svc.list_groups_payload(with_percents=True)[0]["page_percents"][a], 0.25)


class ModelGroupExpenseTests(unittest.TestCase):
    """Expenses on a model (group) are shown with it and never change the payout."""

    def setUp(self):
        _cleanup()

    def tearDown(self):
        _cleanup()

    def test_expense_on_group_and_old_page_expense_belong_to_group(self):
        import uuid
        from app.services import income_service
        a = _page("e1")
        _set_pct(a, 0.25)
        svc.create_group_payload({"name": P + "Exp", "model_ids": [a]}, None)
        gid = _group("Exp")["id"]
        p1, s1 = income_service.create_expense_payload(
            {"amount": 100, "type": "SFS", "model_group_id": gid, "comment": P + "g"}, str(uuid.uuid4()), None)
        self.assertEqual(s1, 200, p1)
        self.assertEqual(p1["expense"]["model_name"], P + "Exp")
        income_service.create_expense_payload(
            {"amount": 50, "type": "SFS", "model": P + "e1", "comment": P + "p"}, str(uuid.uuid4()), None)
        rows = [r for r in income_service.list_expenses_payload("")[0]["expenses"] if str(r.get("comment") or "").startswith(P)]
        self.assertEqual({r["model_group_name"] for r in rows}, {P + "Exp"})
        self.assertEqual(sum(float(r["amount"]) for r in rows), 150.0)
        # Rename of the model renames its expenses; payout % untouched by expenses.
        svc.update_group_payload(gid, {"name": P + "Exp2"}, None)
        rows = [r for r in income_service.list_expenses_payload("")[0]["expenses"] if str(r.get("comment") or "").startswith(P)]
        self.assertEqual({r["model_group_name"] for r in rows}, {P + "Exp2"})
        self.assertEqual(_pct(a), 0.25)
        bad = income_service.create_expense_payload(
            {"amount": 1, "model_group_id": "00000000-0000-0000-0000-000000000000", "comment": P + "x"}, str(uuid.uuid4()), None)
        self.assertEqual(bad[1], 400)


def _group_pct(name):
    g = next((x for x in svc.list_groups_payload(True)[0]["groups"] if x["name"] == P + name), None)
    return g and g.get("payout_percent")
