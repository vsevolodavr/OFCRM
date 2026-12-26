"""Owner, 2026-12-26: shift 100+/250+ counts by the money of the day, also when the chatter forgot
«Начать смену», forgot to close the shift, or sent a payment after the shift was closed."""

from datetime import date, datetime, timedelta, timezone
from unittest import mock

from app.services import bonus_service as b

KYIV = timezone(timedelta(hours=2))
NOW = datetime(2026, 12, 26, 15, tzinfo=KYIV)


def at(day, hour, minute=0):
    return datetime(2026, 12, day, hour, minute, tzinfo=KYIV)


def shift(sid, start, end=None):
    return {"id": sid, "started_at": start, "ended_at": end}


def pay(when, amount, model="m1"):
    return {"occurred_at": when, "amount": amount, "model_id": model}


def money(day, shifts, pays, now=NOW):
    return b.shift_day_money(date(2026, 12, day), shifts, pays, now, 24, KYIV)


def test_day_without_a_shift_counts_its_payments():
    pays = [pay(at(25, 23), 20), pay(at(25, 23), 16), pay(at(25, 23), 168.55, "m2"), pay(at(25, 23), 51.25)]
    m = money(25, [], pays)
    assert m["total"] == 255.80 and m["shift"] is None and m["model_id"] == "m2"
    assert money(24, [], pays)["total"] == 0


def test_payment_after_the_shift_closed_is_added_to_the_shift_of_that_date():
    s = shift("a", at(24, 7, 30), at(24, 9, 32))
    m = money(24, [s], [pay(at(24, 8), 96.12), pay(at(24, 9, 37), 12)])
    assert m["total"] == 108.12 and m["shift"]["id"] == "a"


def test_night_part_of_a_shift_belongs_to_the_date_it_started():
    s = shift("a", at(24, 17), at(25, 3))
    pays = [pay(at(24, 20), 90), pay(at(25, 2), 60)]
    assert money(24, [s], pays)["total"] == 150
    assert money(25, [s], pays)["total"] == 0


def test_shift_left_open_covers_only_its_first_24_hours():
    s = shift("a", at(14, 8, 22), at(26, 8, 5))
    pays = [pay(at(14, 8, 23), 160), pay(at(15, 8), 10), pay(at(15, 9), 8), pay(at(23, 8), 191.35), pay(at(26, 8, 4), 117), pay(at(26, 9), 8)]
    got = {d: money(d, [s], pays)["total"] for d in (14, 15, 23, 26)}
    assert got == {14: 170, 15: 8, 23: 191.35, 26: 125}


def test_two_shifts_of_one_date_do_not_add_up():
    shifts = [shift("a", at(20, 0, 5), at(20, 8)), shift("b", at(20, 17), at(20, 23))]
    m = money(20, shifts, [pay(at(20, 1), 150), pay(at(20, 18), 120), pay(at(20, 12), 10)])
    assert m["total"] == 160 and m["shift"]["id"] == "a"


def test_cents_are_added_exactly():
    assert money(25, [], [pay(at(25, 1), 33.33), pay(at(25, 2), 33.33), pay(at(25, 3), 33.34)])["total"] == 100.0


def _auto(shifts, pays, existing=None, when=None, now=NOW, tiger=True, start=None):
    saved = []
    with mock.patch.object(b, "_day_shifts", return_value=shifts), mock.patch.object(b, "_day_payments", return_value=pays), \
         mock.patch.object(b, "_day_kpi_entry", return_value=existing), mock.patch.object(b, "_tz", return_value=KYIV), \
         mock.patch.object(b, "_now", return_value=now), mock.patch.object(b, "rules", return_value=dict(b.DEFAULT_RULES)), \
         mock.patch.object(b, "kind_of", side_effect=lambda v: v), mock.patch.object(b, "label_of", side_effect=lambda v: v), \
         mock.patch.object(b, "_first_shift_day", return_value=start), mock.patch.object(b, "_counts_tigers", return_value=tiger), \
         mock.patch.object(b, "pg_one", return_value={"uid": "u1"}), \
         mock.patch.object(b, "_save_day_kpi", side_effect=lambda *a: (saved.append(a) or ({"ok": True}, 200))), \
         mock.patch.object(b, "_notify_operator") as note:
        b.auto_fix_shift_at("op", when)
    return saved, note


def test_late_payments_without_a_shift_count_by_themselves():
    saved, note = _auto([], [pay(at(25, 23), 255.8)], when=at(25, 23))
    assert len(saved) == 1 and saved[0][2] == date(2026, 12, 25)
    assert note.call_args[0][1] == "Смена 25.12 засчитана: 250+"
    assert "$255.80" in note.call_args[0][2] and "+2 🐯" in note.call_args[0][2]


def test_raise_from_100_to_250_adds_one_tiger():
    _, note = _auto([], [pay(at(25, 23), 255.8)], existing={"entry_subtype": "shift100"}, when=at(25, 23))
    assert "+1 🐯" in note.call_args[0][2]


def test_same_level_is_not_counted_twice():
    assert _auto([], [pay(at(25, 23), 255.8)], existing={"entry_subtype": "shift250"}, when=at(25, 23))[0] == []


def test_below_the_threshold_nothing_is_counted():
    assert _auto([], [pay(at(25, 23), 99.99)], when=at(25, 23))[0] == []


def test_running_shift_keeps_its_own_button():
    s = shift("a", at(26, 8))
    assert _auto([s], [pay(at(26, 9), 300)], when=at(26, 9))[0] == []


def test_forgotten_open_shift_does_not_block_the_later_days():
    s = shift("a", at(14, 8))
    saved, _ = _auto([s], [pay(at(23, 8), 191.35)], when=at(23, 8))
    assert len(saved) == 1 and saved[0][2] == date(2026, 12, 23)


def test_days_before_the_bonus_start_are_not_counted():
    assert _auto([], [pay(at(14, 8), 300)], when=at(14, 8), start=date(2026, 12, 16))[0] == []


def test_message_has_no_tigers_when_the_scheme_does_not_count_them():
    _, note = _auto([], [pay(at(25, 23), 255.8)], when=at(25, 23), tiger=False)
    assert "🐯" not in note.call_args[0][2]


def test_rejecting_an_old_request_does_not_touch_a_confirmed_fixation():
    entry = {"id": "e", "operator_id": "op", "entry_type": "kpi", "entry_subtype": "fix_new"}
    for decision in ("approved", "rejected"):
        with mock.patch.object(b, "kind_of", return_value="fix_new"), \
             mock.patch.object(b, "pg_one", return_value={"id": "f", "status": "confirmed", "fan": "x", "deadline_at": NOW}), \
             mock.patch.object(b, "pg_exec") as ex, mock.patch.object(b, "_notify_operator") as note:
            b.on_entry_decided(entry, decision)
        assert not ex.called and not note.called
