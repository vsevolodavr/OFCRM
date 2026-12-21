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


# ---- Vlad 2026-12-12: per-chatter «Считать тигриков» / «Считать закрепы» and late payments (долеты)

def test_scheme_from_the_two_checkboxes():
    assert b.scheme_from_flags(True, True) == "tiger"
    assert b.scheme_from_flags(False, True) == "king"
    assert b.scheme_from_flags(True, False) == "tiger_only"
    assert b.scheme_from_flags(False, False) == "none"
    for s, flags in b.SCHEME_FLAGS.items():
        assert b.scheme_from_flags(*flags) == s


def test_own_choice_wins_over_the_team_scheme():
    b.clear_cache()
    pf = datetime(2026, 12, 1, tzinfo=timezone.utc)
    with mock.patch.object(b, "operator_override", return_value={"count_tigers": False, "count_fixes": True}), \
         mock.patch.object(b, "team_scheme", return_value="tiger"), mock.patch.object(b, "operator_team_at", return_value="t1"):
        assert b.operator_scheme("op-own", pf) == "king"
    b.clear_cache()
    with mock.patch.object(b, "operator_override", return_value=None), \
         mock.patch.object(b, "team_scheme", return_value="tiger"), mock.patch.object(b, "operator_team_at", return_value="t1"):
        assert b.operator_scheme("op-own", pf) == "tiger"
    b.clear_cache()


def _summary(scheme, start=None):
    """4 shift dates with 250+ (8 tigers) and 3 confirmed fixations (+3 tigers): 11 tigers, 3 fixations."""
    b.clear_cache()
    at = datetime(2026, 12, 5, 12, tzinfo=timezone.utc)
    rows = [{"id": f"s{i}", "entry_subtype": "S250", "status": "approved", "occurred_at": at, "counted_at": at,
             "meta_json": {"shift_date": f"2026-12-0{i + 1}"}} for i in range(4)]
    rows += [{"id": f"f{i}", "entry_subtype": "FC", "status": "approved", "occurred_at": at, "counted_at": at, "meta_json": {}}
             for i in range(3)]
    period = {"from": datetime(2026, 12, 1, tzinfo=timezone.utc), "to": datetime(2026, 12, 15, tzinfo=timezone.utc), "label": ""}
    with mock.patch.object(b, "operator_scheme", return_value=scheme), \
         mock.patch.object(b, "rules", return_value=json_rules()), \
         mock.patch.object(b, "_kind_map", return_value={"S250": "shift250", "FC": "fix_confirm"}), \
         mock.patch.object(b, "pg_fetch", return_value=rows), mock.patch.object(b, "pg_one", return_value={"n": 0}), \
         mock.patch.object(b, "_tz", return_value=timezone.utc), \
         mock.patch.object(b, "bonus_from", return_value=start):
        return b.period_summary("op", period)


def test_periods_before_bonus_start_count_nothing():
    """Owner, 2026-12-21: bonuses start with the period of bonus_from; 1-15.12 shows no tigers and no bonus."""
    s = _summary("tiger", start=datetime(2026, 12, 16, tzinfo=timezone.utc))
    assert (s["tigers"], s["confirmed_fixations"], s["tiger_bonus"], s["fix_bonus"], s["pending"]) == (0, 0, 0.0, 0.0, [])
    s = _summary("tiger", start=datetime(2026, 12, 1, tzinfo=timezone.utc))
    assert s["tigers"] == 11


def json_rules():
    import json
    return json.loads(json.dumps(b.DEFAULT_RULES))


def test_tigers_and_fixations_count_per_checkbox():
    both = _summary("tiger")
    assert (both["tigers"], both["confirmed_fixations"], both["tiger_bonus"], both["fix_bonus"]) == (11, 3, 40.0, 20.0)
    only_fix = _summary("king")
    assert (only_fix["tiger_bonus"], only_fix["fix_bonus"], only_fix["bonus_total"]) == (0.0, 20.0, 20.0)
    only_tigers = _summary("tiger_only")
    assert (only_tigers["tigers"], only_tigers["tiger_bonus"], only_tigers["fix_bonus"], only_tigers["bonus_total"]) == (11, 40.0, 0.0, 40.0)
    assert only_tigers["tiger_on"] and not only_tigers["fix_on"]
    nothing = _summary("none")
    assert nothing["bonus_total"] == 0.0


def _auto(shift, state, released=None):
    calls = []
    with mock.patch.object(b, "_shift_for", return_value=shift), mock.patch.object(b, "shift_kpi_state", return_value=state), \
         mock.patch.object(b, "_bonus_released_at", return_value=released), mock.patch.object(b, "pg_one", return_value={"uid": "u1"}), \
         mock.patch.object(b, "_fix_shift", side_effect=lambda *a: (calls.append(a) or ({"ok": True}, 200))), \
         mock.patch.object(b, "_notify_operator") as note, mock.patch.object(b, "_tz", return_value=timezone.utc):
        b.auto_fix_shift_at("op", datetime(2026, 12, 11, 21, tzinfo=timezone.utc))
    return calls, note


def test_late_payment_counts_its_closed_shift_by_itself():
    shift = {"id": "sh", "started_at": datetime(2026, 12, 11, 14, tzinfo=timezone.utc),
             "ended_at": datetime(2026, 12, 12, 2, tzinfo=timezone.utc)}
    calls, note = _auto(shift, {"can_fix": True, "level": 250, "fixed": 0, "total": 312.06},
                        released=datetime(2026, 12, 11, 23, tzinfo=timezone.utc))
    assert len(calls) == 1 and calls[0][1] == "u1"
    assert note.call_args[0][1] == "Смена 11.12 засчитана: 250+" and "+2 🐯" in note.call_args[0][2]
    # 100+ was fixed already: 250+ adds one tiger
    _, note = _auto(shift, {"can_fix": True, "level": 250, "fixed": 100, "total": 260.0})
    assert "+1 🐯" in note.call_args[0][2]


def test_auto_count_leaves_open_old_and_unreached_shifts_alone():
    open_shift = {"id": "sh", "started_at": datetime(2026, 12, 12, 14, tzinfo=timezone.utc), "ended_at": None}
    assert _auto(open_shift, {"can_fix": True, "level": 100, "fixed": 0, "total": 120})[0] == []
    before_release = {"id": "sh", "started_at": datetime(2026, 12, 10, 14, tzinfo=timezone.utc),
                      "ended_at": datetime(2026, 12, 11, 2, tzinfo=timezone.utc)}
    assert _auto(before_release, {"can_fix": True, "level": 100, "fixed": 0, "total": 120},
                 released=datetime(2026, 12, 11, 23, tzinfo=timezone.utc))[0] == []
    closed = {"id": "sh", "started_at": datetime(2026, 12, 11, 14, tzinfo=timezone.utc),
              "ended_at": datetime(2026, 12, 12, 2, tzinfo=timezone.utc)}
    assert _auto(closed, {"can_fix": False, "level": 0, "fixed": 0, "total": 80})[0] == []


def test_late_payments_count_in_the_shift_only_when_approved():
    with mock.patch.object(b, "pg_one", return_value={"total": 0}) as q:
        b.shift_total("op", {"started_at": datetime(2026, 12, 11, tzinfo=timezone.utc), "ended_at": datetime(2026, 12, 12, tzinfo=timezone.utc)})
    sql = q.call_args_list[0][0][0]
    assert "late_income" in sql and "status IN ('approved','cancel_requested')" in sql


def test_old_closed_shift_cannot_be_fixed():
    now = datetime(2026, 12, 13, 12, tzinfo=timezone.utc)
    old = {"id": "sh", "status": "closed", "started_at": datetime(2026, 12, 1, 16, tzinfo=timezone.utc),
           "ended_at": datetime(2026, 12, 2, 2, tzinfo=timezone.utc)}
    with mock.patch.object(b, "_now", return_value=now), mock.patch.object(b, "rules", return_value=json_rules()), \
         mock.patch.object(b, "_bonus_released_at", return_value=None), mock.patch.object(b, "pg_one", return_value=old):
        payload, status = b.fix_shift_kpi_payload("op", "u", "sh")
    assert status == 409 and payload["error"] == "shift_too_old"


def test_shifts_before_the_bonus_release_are_not_offered():
    now = datetime(2026, 12, 13, 12, tzinfo=timezone.utc)
    released = datetime(2026, 12, 11, 23, 5, tzinfo=timezone.utc)
    with mock.patch.object(b, "_now", return_value=now), mock.patch.object(b, "rules", return_value=json_rules()), \
         mock.patch.object(b, "_bonus_released_at", return_value=released):
        assert b._shift_fix_window_start() == released


# ---------------------------------------------------------------- several teamleads per team

def test_team_lead_ids_reads_the_list_and_the_old_single_field():
    from app.repositories.teams_repo import team_lead_ids, _team_payload_dict

    assert team_lead_ids({"teamlead_user_id": "a"}) == ["a"]
    assert team_lead_ids({"teamlead_user_id": "a", "teamlead_user_ids": ["a", "b", "b", ""]}) == ["a", "b"]
    assert team_lead_ids({}) == []
    payload = _team_payload_dict(True, "", teamlead_user_ids=["b", "c"])
    assert payload["teamlead_user_id"] == "b" and payload["teamlead_user_ids"] == ["b", "c"]


def test_every_teamlead_of_a_tiger_team_can_approve_its_chatters():
    entry = {"entry_subtype": "x", "operator_id": "op1"}
    team = {"payload_json": {"teamlead_user_id": "lead1", "teamlead_user_ids": ["lead1", "lead2"]}}

    def one(sql, params=(), conn=None):
        return {"telegram_id": 1} if "app_users" in sql else team

    with mock.patch.object(b, "kind_of", return_value="fix_confirm"), \
            mock.patch.object(b, "operator_team_at", return_value="t1"), \
            mock.patch.object(b, "team_scheme", return_value="tiger"), \
            mock.patch.object(b, "pg_one", side_effect=one):
        assert b.approver_error(entry, "lead1") is None
        assert b.approver_error(entry, "lead2") is None
        assert b.approver_error(entry, "stranger") == "not_your_chatter"


def test_fixation_row_can_be_decided_by_any_teamlead_of_the_team():
    row = {"scheme": "tiger", "lead_uids": ["lead1", "lead2"]}
    scope = mock.Mock(is_owner=False, user_id="lead2")
    assert b.can_decide_row(row, scope)
    scope.user_id = "other"
    assert not b.can_decide_row(row, scope)


# ---------------------------------------------------------------- roles audit: King Head, own entries, queue

def _one_with(team):
    def one(sql, params=(), conn=None):
        if "FROM operators" in sql:
            return None
        return {"telegram_id": 1} if "app_users" in sql else team
    return one


def test_king_events_are_approved_by_the_king_teamlead_and_owners_only():
    entry = {"entry_subtype": "x", "operator_id": "op1"}
    team = {"payload_json": {"teamlead_user_ids": ["head"]}}
    with mock.patch.object(b, "kind_of", return_value="fix_confirm"), \
            mock.patch.object(b, "operator_team_at", return_value="t1"), \
            mock.patch.object(b, "team_scheme", return_value="king"), \
            mock.patch.object(b, "pg_one", side_effect=_one_with(team)):
        assert b.approver_error(entry, "head") is None
        assert b.approver_error(entry, "tiger_lead") == "not_your_chatter"
    with mock.patch.object(b, "kind_of", return_value="fix_confirm"), \
            mock.patch.object(b, "operator_team_at", return_value="t1"), \
            mock.patch.object(b, "team_scheme", return_value="king"), \
            mock.patch.object(b, "pg_one", side_effect=_one_with({"payload_json": {}})):
        assert b.approver_error(entry, "anyone") == "king_events_owner_only"


def test_owner_approves_any_bonus_event():
    from app.services.access import OWNER_TELEGRAM_IDS

    owner_tg = next(iter(OWNER_TELEGRAM_IDS))
    team = {"payload_json": {"teamlead_user_ids": ["head"]}}

    def one(sql, params=(), conn=None):
        return {"telegram_id": owner_tg} if "app_users" in sql else team

    with mock.patch.object(b, "kind_of", return_value="fix_confirm"), \
            mock.patch.object(b, "operator_team_at", return_value="t1"), \
            mock.patch.object(b, "team_scheme", return_value="king"), \
            mock.patch.object(b, "pg_one", side_effect=one):
        assert b.approver_error({"entry_subtype": "x", "operator_id": "op1"}, "owner") is None


def test_nobody_but_an_owner_decides_his_own_entries():
    def one(sql, params=(), conn=None):
        if "FROM operators" in sql:
            return {"ok": 1} if params == ("op1", "lead") else None
        return {"telegram_id": 1}

    with mock.patch.object(b, "pg_one", side_effect=one):
        assert b.own_entry_error("op1", "lead") == "own_entry"
        assert b.own_entry_error("op2", "lead") is None
        assert b.own_entry_error(None, "lead") is None


def test_fixation_row_of_the_teamlead_himself_is_not_his_to_decide():
    row = {"scheme": "tiger", "lead_uids": ["lead1", "lead2"], "op_uid": "lead1"}
    scope = mock.Mock(is_owner=False, user_id="lead1")
    assert not b.can_decide_row(row, scope)
    scope.user_id = "lead2"
    assert b.can_decide_row(row, scope)
    king = {"scheme": "king", "lead_uids": ["head"], "op_uid": ""}
    assert not b.can_decide_row(king, scope)
    scope.user_id = "head"
    assert b.can_decide_row(king, scope)


def test_queue_hides_other_teams_bonus_events_and_own_entries():
    rows = [
        {"id": "own", "operator_id": "me_op", "op_user": "lead", "entry_type": "standard", "entry_subtype": "", "cancel": ""},
        {"id": "mine", "operator_id": "op_a", "op_user": "x", "entry_type": "kpi", "entry_subtype": "s", "cancel": ""},
        {"id": "other", "operator_id": "op_b", "op_user": "y", "entry_type": "kpi", "entry_subtype": "s", "cancel": ""},
        {"id": "cancel", "operator_id": "op_b", "op_user": "y", "entry_type": "kpi", "entry_subtype": "s", "cancel": "true"},
    ]
    teams = {"op_a": "ta", "op_b": "tb"}
    errs = {"ta": None, "tb": "not_your_chatter"}
    with mock.patch.object(b, "is_owner_user", return_value=False), \
            mock.patch.object(b, "pg_fetch", return_value=rows), \
            mock.patch.object(b, "kind_of", return_value="fix_confirm"), \
            mock.patch.object(b, "operator_team_at", side_effect=lambda op: teams[op]), \
            mock.patch.object(b, "_team_lead_error", side_effect=lambda t, u: errs[t]):
        assert b.hidden_queue_ids("lead") == ["own", "other"]
    with mock.patch.object(b, "is_owner_user", return_value=True):
        assert b.hidden_queue_ids("owner") == []
