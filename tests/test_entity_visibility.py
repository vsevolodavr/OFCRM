from unittest.mock import patch

from app.services.model_service import get_deactivated_models_payload, get_models_payload
from app.services.operator_service import deactivate_operator_payload, get_operators_payload


def test_active_models_payload_excludes_archived_rows_at_repository_boundary():
    with patch(
        "app.services.model_service.get_models_sorted",
        return_value=[{"id": "active", "is_active": True}],
    ) as list_models:
        payload, status = get_models_payload()

    assert status == 200
    assert payload["models"] == [{"id": "active", "is_active": True}]
    list_models.assert_called_once_with()


def test_deactivated_models_payload_is_explicit_archive_path():
    with patch(
        "app.services.model_service.get_models_sorted",
        return_value=[
            {"id": "active", "is_active": True},
            {"id": "deleted", "is_active": False},
        ],
    ) as list_models:
        payload, status = get_deactivated_models_payload()

    assert status == 200
    assert payload["models"] == [{"id": "deleted", "is_active": False}]
    list_models.assert_called_once_with(include_inactive=True)


def test_historical_model_aggregation_keeps_inactive_dimension_rows():
    with patch("app.repositories.income_repo.pg_fetch", return_value=[]) as fetch:
        from app.repositories.income_repo import income_totals_by_model

        income_totals_by_model("WHERE ie.status='approved'", ())

    query = fetch.call_args.args[0]
    assert "m.is_active AS model_is_active" in query
    assert "WHERE m.is_active" not in query


def test_active_operators_payload_uses_active_repository_boundary():
    with patch(
        "app.services.operator_service.get_active_operators_with_user",
        return_value=[{"id": "active", "is_active": True}],
    ) as list_ops:
        payload, status = get_operators_payload()

    assert status == 200
    assert payload["operators"] == [{"id": "active", "is_active": True}]
    list_ops.assert_called_once_with()


def test_deactivate_operator_releases_memberships_and_returns_operator():
    archived = {"id": "op-1", "is_active": False, "user_id": "user-1"}
    with patch(
        "app.services.operator_service.deactivate_operator_by_id",
        return_value=archived,
    ) as deactivate:
        with patch(
            "app.services.operator_service.teams_repo.release_operator_memberships"
        ) as release:
            with patch(
                "app.services.operator_service.find_active_operator_by_user_id",
                return_value=None,
            ):
                with patch(
                    "app.services.operator_service.disable_operator_app_user"
                ) as disable_user:
                    payload, status = deactivate_operator_payload("op-1", str)

    assert status == 200
    assert payload["ok"] is True
    assert payload["operator"] == archived
    deactivate.assert_called_once_with("op-1")
    release.assert_called_once_with("op-1")
    disable_user.assert_called_once_with("user-1")


def test_deactivate_operator_missing_returns_not_found():
    with patch(
        "app.services.operator_service.deactivate_operator_by_id",
        return_value=None,
    ):
        with patch(
            "app.services.operator_service.teams_repo.release_operator_memberships"
        ) as release:
            payload, status = deactivate_operator_payload("missing", str)

    assert status == 404
    assert payload["error"] == "not_found"
    release.assert_not_called()


def test_operator_write_invalidates_project_and_team_dashboard_snapshots():
    from app.web.snapshot_cache import _prefixes_for_write_path

    prefixes = _prefixes_for_write_path("/api/miniapp/operators/abc")
    for needle in (
        "/api/miniapp/bootstrap",
        "/api/miniapp/operators",
        "/api/miniapp/team-dashboard",
        "/api/miniapp/screens/project",
        "/api/miniapp/screens/stats",
        "/api/miniapp/screens/dashboard",
        "/api/miniapp/screens/income",
    ):
        assert needle in prefixes
