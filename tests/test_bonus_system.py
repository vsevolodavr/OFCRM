"""Spec item 9: tiger points, Tiger Bonus, fixation bonus and how they go into the payout."""

from datetime import datetime, timezone
from unittest import mock

from app.services import bonus_service as b
from app.services import payout_extras_service as px

TIGER = b.DEFAULT_RULES["tiger_levels"]
FIX = b.DEFAULT_RULES["fix_levels"]
NO_FLAG = {"no_commission": False}


def test_tiger_bonus_thresholds_take_the_highest_reached():
    assert b.level_bonus(0, TIGER) == 0
    assert b.level_bonus(6, TIGER) == 0
    assert b.level_bonus(7, TIGER) == 20
    assert b.level_bonus(9, TIGER) == 20
    assert b.level_bonus(10, TIGER) == 40
    assert b.level_bonus(13, TIGER) == 40
    assert b.level_bonus(14, TIGER) == 70
    assert b.level_bonus(17, TIGER) == 70
    assert b.level_bonus(18, TIGER) == 100
    assert b.level_bonus(40, TIGER) == 100  # maximum


def test_fixation_bonus_thresholds():
    assert b.level_bonus(2, FIX) == 0
    assert b.level_bonus(3, FIX) == 20
    assert b.level_bonus(4, FIX) == 20
    assert b.level_bonus(5, FIX) == 40
    assert b.level_bonus(9, FIX) == 40


def test_example_from_spec_12_tigers_and_4_fixations_give_60():
    assert b.level_bonus(12, TIGER) + b.level_bonus(4, FIX) == 60


def test_next_level_line_of_the_profile():
    # «12 тигриков · до +$70 осталось 2 · до максимума +$100 осталось 6»
    nxt = b.next_level(12, TIGER)
    assert nxt == {"need": 14, "amount": 70.0, "left": 2}
    assert max(a for a, _ in TIGER) - 12 == 6
    assert b.next_level(18, TIGER) is None


def test_levels_are_parsed_from_the_settings_text():
    assert b.parse_levels("7:20, 10:40; 14:70\n18:100") == [[7, 20.0], [10, 40.0], [14, 70.0], [18, 100.0]]
    assert b.parse_levels("5=$40, 3:20") == [[3, 20.0], [5, 40.0]]


def test_fan_is_stored_lowercase_without_at():
    assert b.normalize_fan("@JackVegas ") == "jackvegas"
    assert b.normalize_fan("https://onlyfans.com/u7158667") == "u7158667"
    assert b.normalize_fan("https://onlyfans.com/my/chats/chat/7291482") == "7291482"
    assert b.fan_from_note("OF:https://onlyfans.com/u408931053 | TG:@cesif912") == "u408931053"
    assert b.fan_from_note("TG:@Cesif912") == "cesif912"


def test_bonuses_are_added_before_commission():
    # salary $300 + Tiger Bonus $40 + fixation bonus $20 = $360; commission 3.5% = $12.60; to pay $347.40
    payload = {"kpi_tiger_bonus": 40, "kpi_fix_bonus": 20}
    c = px.calc_payout(300, 0, payload, operator_id="x", flag=NO_FLAG, pct=3.5)
    assert c["kpi_bonus"] == 60.0
    assert c["accrued_amount"] == 360.0
    assert c["commission_amount"] == 12.6
    assert c["payable_amount"] == 347.4


def test_bonus_comes_from_the_period_and_is_frozen_on_pay():
    period = (datetime(2026, 12, 16, tzinfo=timezone.utc), datetime(2026, 12, 31, tzinfo=timezone.utc))
    with mock.patch.object(b, "payroll_bonus", return_value={"tiger": 70.0, "fix": 40.0}):
        c = px.calc_payout(500, 0, {}, operator_id="x", flag=NO_FLAG, pct=0, period=period)
    assert c["kpi_tiger_bonus"] == 70.0 and c["kpi_fix_bonus"] == 40.0
    assert c["payable_amount"] == 610.0
    frozen = px.freeze_on_pay({}, c)
    # after pay the period numbers never change the payout again
    with mock.patch.object(b, "payroll_bonus", return_value={"tiger": 100.0, "fix": 40.0}):
        again = px.calc_payout(500, 0, frozen, operator_id="x", period=period)
    assert again["kpi_tiger_bonus"] == 70.0
    assert again["payable_amount"] == 610.0


def test_adjustment_rows_get_no_second_bonus():
    period = (datetime(2026, 12, 16, tzinfo=timezone.utc), datetime(2026, 12, 31, tzinfo=timezone.utc))
    with mock.patch.object(b, "payroll_bonus", return_value={"tiger": 70.0, "fix": 0.0}):
        c = px.calc_payout(50, 0, {"period_kind": "semimonthly_adjustment"}, operator_id="x", flag=NO_FLAG,
                           pct=0, period=period)
    assert c["kpi_bonus"] == 0


def test_no_bonus_before_the_release_period():
    start = datetime(2026, 12, 15, 22, 0, tzinfo=timezone.utc)
    with mock.patch.object(b, "bonus_from", return_value=start):
        out = b.payroll_bonus("x", datetime(2026, 11, 30, 22, 0, tzinfo=timezone.utc), start)
    assert out == {"tiger": 0.0, "fix": 0.0}


def test_payout_message_lists_the_bonuses():
    calc = px.calc_payout(300, 0, {"kpi_tiger_bonus": 40, "kpi_fix_bonus": 20}, operator_id="x", flag=NO_FLAG, pct=0)
    text = px.build_payout_message(name="Костя", period="16-31.12.2026", revenue=1500, by_source=[("OnlyFans", 1500)],
                                   percents=[0.2], calc=calc, old_bonus=0, requisites="")
    assert "Tiger Bonus: +$40" in text
    assert "Бонус за закрепы: +$20" in text
    assert "К выплате: $360" in text
