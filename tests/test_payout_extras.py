"""Spec items 4 and 24: commission, manual bonuses, deductions and the payout message."""

from app.services import payout_extras_service as px

NO_FLAG = {"no_commission": False}


def test_commission_example_from_spec_item_4():
    # ЗП $250 + бонус $50 = $300; комиссия 3,5% = $10,50; к выплате $289,50
    payload = {"extras": [{"id": "b1", "kind": "bonus", "amount": 50, "note": "план"}]}
    c = px.calc_payout(250, 0, payload, operator_id="x", flag=NO_FLAG, pct=3.5)
    assert c["accrued_amount"] == 300.0
    assert c["commission_amount"] == 10.5
    assert c["payable_amount"] == 289.5


def test_no_commission_person_gets_everything():
    payload = {"extras": [{"id": "b1", "kind": "bonus", "amount": 50, "note": "план"}]}
    c = px.calc_payout(250, 0, payload, operator_id="x", flag={"no_commission": True}, pct=3.5)
    assert c["commission_amount"] == 0
    assert c["payable_amount"] == 300.0


def test_deduction_after_commission_example_from_spec_item_24():
    # Зарплата $251,75; комиссия 3,5% = $8,81; вычет $50 (не влияет на комиссию); к выплате $192,94
    payload = {"extras": [{"id": "d1", "kind": "deduction", "amount": 50, "note": "долг Артуру"}]}
    c = px.calc_payout(251.75, 0, payload, operator_id="x", flag=NO_FLAG, pct=3.5)
    assert c["commission_amount"] == 8.81
    assert c["deductions_amount"] == 50.0
    assert c["payable_amount"] == 192.94


def test_defaults_change_nothing():
    c = px.calc_payout(123.45, 10, {}, operator_id="x", flag=NO_FLAG, pct=0)
    assert c["commission_amount"] == 0
    assert c["payable_amount"] == 133.45


def test_old_bonus_counts_in_commission_base():
    c = px.calc_payout(200, 100, {}, operator_id="x", flag=NO_FLAG, pct=3.5)
    assert c["accrued_amount"] == 300.0
    assert c["commission_amount"] == 10.5


def test_paid_payout_keeps_its_frozen_percent():
    calc = px.calc_payout(100, 0, {}, operator_id="x", flag=NO_FLAG, pct=3.5)
    frozen = px.freeze_on_pay({}, calc)
    # settings changed later (10%) do not touch the paid payout
    again = px.calc_payout(100, 0, frozen, operator_id="x", flag=NO_FLAG, pct=10)
    assert again["commission_pct"] == 3.5
    assert again["commission_amount"] == 3.5
    assert again["payable_amount"] == 96.5


def test_frozen_no_commission_flag_is_kept():
    calc = px.calc_payout(100, 0, {}, operator_id="x", flag={"no_commission": True}, pct=3.5)
    frozen = px.freeze_on_pay({}, calc)
    again = px.calc_payout(100, 0, frozen, operator_id="x", flag=NO_FLAG, pct=3.5)
    assert again["commission_amount"] == 0


def test_rounding_half_up_to_cents():
    # 0.5 cent rounds up: 100.10 x 3.5% = 3.5035 -> 3.50 ; 14.30 x 3.5% = 0.5005 -> 0.50 ; 1.30 x 3.5% = 0.0455 -> 0.05
    assert px.calc_payout(100.10, 0, {}, operator_id="x", flag=NO_FLAG, pct=3.5)["commission_amount"] == 3.5
    assert px.calc_payout(1.30, 0, {}, operator_id="x", flag=NO_FLAG, pct=3.5)["commission_amount"] == 0.05


def test_money_format():
    assert px.fmt_money(1222.1) == "$1 222,10"
    assert px.fmt_money(8.81) == "$8,81"
    assert px.fmt_money(1007) == "$1 007,00"
    assert px.fmt_pct(3.5) == "3,5"
    assert px.fmt_pct(25) == "25"


def test_message_matches_spec_example():
    calc = px.calc_payout(251.75, 0, {}, operator_id="x", flag=NO_FLAG, pct=3.5)
    text = px.build_payout_message(
        name="Саша",
        period="16-30.11.2026",
        revenue=1007,
        by_source=[("OnlyFans", 342), ("Crypto", 665)],
        percents=[0.25],
        calc=calc,
        old_bonus=0,
        requisites="USDT TRC20: TAcdPzEDn1kRFCzA89p6DuTMNLPVC5Go9h",
    )
    assert text == "\n".join([
        "Привет, Саша! 👋",
        "Завтра выплачиваю зарплату за период 16-30.11.2026.",
        "",
        "Всего внесено: $1 007,00",
        "OnlyFans: $342,00 | Crypto: $665,00",
        "Процент: 25%",
        "Зарплата: $251,75",
        "Комиссия 3,5%: −$8,81",
        "К выплате: $242,94",
        "",
        "Реквизиты:",
        "USDT TRC20: TAcdPzEDn1kRFCzA89p6DuTMNLPVC5Go9h",
        "",
        "Если всё верно, поставь «+» ✅",
    ])


def test_message_lines_for_bonuses_and_deductions_only_when_present():
    payload = {"extras": [
        {"id": "b", "kind": "bonus", "amount": 20, "note": "лучший день"},
        {"id": "d", "kind": "deduction", "amount": 50, "note": "долг Артуру"},
    ]}
    calc = px.calc_payout(100, 0, payload, operator_id="x", flag={"no_commission": True}, pct=3.5)
    text = px.build_payout_message(name="A", period="01-15.12.2026", revenue=400, by_source=[("OnlyFans", 400)],
                                   percents=[0.25], calc=calc, old_bonus=0, requisites="")
    assert "Бонус (лучший день): +$20,00" in text
    assert "Вычет (долг Артуру): −$50,00" in text
    assert "Комиссия" not in text
    assert "Реквизиты" not in text
    assert "К выплате: $70,00" in text


def test_reconcile_amount_ignores_commission_and_extras(monkeypatch):
    """The salary reconciliation must not see commission/deductions as unpaid salary (no bogus top-up)."""
    from app.services import payroll_service as ps

    monkeypatch.setattr(px, "commission_pct", lambda: 3.5)
    monkeypatch.setattr(px, "operator_flag", lambda _id: {"no_commission": False})
    pending = {"operator_id": "o", "base_amount": 200, "bonus_amount": 0, "total_amount": 143.0,
               "payload_json": {"status": "pending", "extras": [{"id": "d", "kind": "deduction", "amount": 50, "note": "x"}]}}
    assert ps._payout_row_amount(pending) == 200.0
    paid = {"operator_id": "o", "base_amount": 200, "bonus_amount": 0, "total_amount": 143.0,
            "payload_json": {"status": "paid", "commission_pct": 3.5, "commission_amount": 7.0,
                             "deductions_amount": 50.0, "manual_bonus_amount": 0}}
    assert ps._payout_row_amount(paid) == 200.0
    old_paid = {"operator_id": "o", "base_amount": 200, "bonus_amount": 0, "total_amount": 200.0,
                "payload_json": {"status": "paid"}}
    assert ps._payout_row_amount(old_paid) == 200.0


def test_reconcile_amount_unchanged_without_items_4_24(monkeypatch):
    from app.services import payroll_service as ps

    monkeypatch.setattr(px, "commission_pct", lambda: 0.0)
    monkeypatch.setattr(px, "operator_flag", lambda _id: {"no_commission": False})
    legacy = {"operator_id": "o", "base_amount": 100, "bonus_amount": 0, "total_amount": 120.0,
              "payload_json": {"status": "pending"}}
    assert ps._payout_row_amount(legacy) == 120.0
