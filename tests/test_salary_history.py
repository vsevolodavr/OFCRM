"""Owner, 2026-12-16: chatter pay + role pay of the same person, one salary history of the agency."""

from datetime import datetime, timezone
from unittest import mock

from app.services import payout_extras_service as px
from app.services import role_payroll_service as rp


def test_period_key_is_the_same_for_any_timezone():
    a = datetime(2026, 11, 30, 22, 0, tzinfo=timezone.utc)
    assert rp.period_key(a) == rp.period_key("2026-12-01T00:00:00+02:00") == rp.period_key(a.isoformat())


def _info(status="pending", amount=650.82):
    key = rp.period_key(datetime(2026, 11, 30, 22, 0, tzinfo=timezone.utc))
    return {"role_name": "Тимлидер", "person_id": "p1", "periods": {key: {
        "period_from": key, "amount": amount, "status": status, "role_name": "Тимлидер", "person_id": "p1"}}}


def test_paying_the_chatter_period_pays_the_role_of_the_same_period():
    with mock.patch.object(rp, "role_pay_for_operator", return_value=_info()), \
            mock.patch.object(rp, "pay_payload", return_value=({"ok": True}, 200)) as pay:
        item = rp.pay_with_operator_payout("op1", datetime(2026, 11, 30, 22, 0, tzinfo=timezone.utc), "u1")
    assert item and item["amount"] == 650.82
    pay.assert_called_once()
    assert pay.call_args[0][0] == "p1"


def test_role_already_paid_or_other_period_is_not_paid_again():
    with mock.patch.object(rp, "role_pay_for_operator", return_value=_info(status="paid")), \
            mock.patch.object(rp, "pay_payload") as pay:
        assert rp.pay_with_operator_payout("op1", datetime(2026, 11, 30, 22, 0, tzinfo=timezone.utc), "u1") is None
    with mock.patch.object(rp, "role_pay_for_operator", return_value=_info()), \
            mock.patch.object(rp, "pay_payload") as pay2:
        assert rp.pay_with_operator_payout("op1", datetime(2026, 11, 15, 22, 0, tzinfo=timezone.utc), "u1") is None
    pay.assert_not_called()
    pay2.assert_not_called()


def test_payout_message_adds_the_role_to_the_amount_to_pay():
    calc = {"salary_amount": 614.20, "commission_amount": 21.50, "commission_pct": 3.5, "payable_amount": 592.70,
            "extras": []}
    text = px.build_payout_message(name="Владос", period="1-15.12", revenue=2457, by_source=[], percents=[],
                                   calc=calc, old_bonus=0, requisites="", role=("Тимлидер", 650.82))
    assert "Роль «Тимлидер»: +" in text
    assert "К выплате: " + px.fmt_money(1243.52) in text
    plain = px.build_payout_message(name="A", period="p", revenue=1, by_source=[], percents=[], calc=calc,
                                    old_bonus=0, requisites="")
    assert "Роль" not in plain and "К выплате: " + px.fmt_money(592.70) in plain


def test_agency_history_totals_add_up():
    from app.services.payroll_history_service import all_history_payload

    d, status = all_history_payload()
    assert status == 200 and d["ok"]
    s = sum(p["total"] for p in d["periods"])
    assert abs(s - d["totals"]["all"]) < 0.05
    keys = [p["key"] for p in d["periods"]]
    assert keys == sorted(keys, reverse=True)
