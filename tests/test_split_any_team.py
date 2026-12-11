"""Spec item 11: splitting a payment with an operator of another team (owner switch, off by default)."""

from app.services import income_split_service as s
from app.services import payout_extras_service as px


def _call(partner="b"):
    return s.create_split_income_entries(
        primary_operator_id="a", partner_operator_id=partner, model_id="m", model_name="M",
        entry_type="standard", entry_subtype="", total_amount=100.0, meta_base={}, screen_token=None,
        actor_user_id="u", insert_admin_notification_fn=None, notify_admins_bot_fn=lambda *a, **k: None,
        operator_telegram_info_fn=lambda oid: {"display_name": oid},
    )


def test_other_team_refused_when_switch_off(monkeypatch):
    monkeypatch.setattr(px, "split_any_team_enabled", lambda: False)
    monkeypatch.setattr(s, "_same_primary_team", lambda a, b: False)
    body, status = _call()
    assert status == 403 and body["error"] == "split_partner_not_in_team"


def test_other_team_allowed_when_switch_on_but_partner_must_exist(monkeypatch):
    monkeypatch.setattr(px, "split_any_team_enabled", lambda: True)
    monkeypatch.setattr(s, "list_agency_split_candidates", lambda op: [{"operator_id": "c"}])
    body, status = _call("b")
    assert status == 404 and body["error"] == "split_partner_not_found"
