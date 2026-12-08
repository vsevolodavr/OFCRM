"""Dashboard screen access: admins/teamleads yes, operators no."""

from unittest.mock import patch

from app.services.access import AccessScope
from app.services.miniapp_view_models import dashboard_screen_payload


def _scope(**overrides):
    base = dict(
        user_id="u1",
        telegram_id=123456,
        role="teamlead",
        operator_id=None,
        is_owner=False,
        is_admin=True,
        is_teamlead=True,
        own_team_ids=(),
        visible_team_ids=("team-1",),
        editable_team_ids=("team-1",),
        can_view_all_teams=False,
        can_edit_all_teams=False,
    )
    base.update(overrides)
    return AccessScope(**base)


class TestDashboardAccess:
    def test_teamlead_admin_can_open_dashboard(self):
        scope = _scope()
        with patch(
            "app.services.miniapp_view_models._build_dashboard_payload",
            return_value={"ok": True, "screen": "dashboard", "radar": {}, "snapshot": {}, "waterfall": {}},
        ):
            payload, status, _ = dashboard_screen_payload(scope, use_cache=False)
        assert status == 200
        assert payload["ok"] is True

    def test_owner_admin_can_open_dashboard(self):
        scope = _scope(
            is_owner=True,
            role="owner",
            can_view_all_teams=True,
            can_edit_all_teams=True,
        )
        with patch(
            "app.services.miniapp_view_models._build_dashboard_payload",
            return_value={"ok": True, "screen": "dashboard", "radar": {}, "snapshot": {}, "waterfall": {}},
        ):
            payload, status, _ = dashboard_screen_payload(scope, use_cache=False)
        assert status == 200
        assert payload["ok"] is True

    def test_operator_forbidden_dashboard(self):
        scope = _scope(
            role="operator",
            is_admin=False,
            is_teamlead=False,
            is_owner=False,
        )
        payload, status, _ = dashboard_screen_payload(scope, use_cache=False)
        assert status == 403
        assert payload.get("error") == "forbidden"
