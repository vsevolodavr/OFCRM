"""Spec item 11: a payment can be split with an operator of any team (always on)."""

from app.services import income_split_service as s
from app.services import payout_extras_service as px


def _call(partner="b"):
    return s.create_split_income_entries(
        primary_operator_id="a", partner_operator_id=partner, model_id="m", model_name="M",
        entry_type="standard", entry_subtype="", total_amount=100.0, meta_base={}, screen_token=None,
        actor_user_id="u", insert_admin_notification_fn=None, notify_admins_bot_fn=lambda *a, **k: None,
        operator_telegram_info_fn=lambda oid: {"display_name": oid},
    )


def test_partner_must_be_an_active_agency_operator(monkeypatch):
    monkeypatch.setattr(s, "list_agency_split_candidates", lambda op: [{"operator_id": "c"}])
    body, status = _call("b")
    assert status == 404 and body["error"] == "split_partner_not_found"


def test_split_with_other_teams_is_always_on():
    assert px.split_any_team_enabled() is True
