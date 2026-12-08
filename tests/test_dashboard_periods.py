from types import SimpleNamespace
from unittest.mock import patch
from datetime import date

from app.services.miniapp_view_models import (
    _current_dashboard_period_kind,
    _analytics_finance_totals,
    _dashboard_expense_breakdown,
    _dashboard_agency_health,
    _dashboard_forecast,
    _elapsed_aligned_previous_period,
    _health_plan_score,
    _period_label_ru,
    _radar_previous_period,
)


def test_current_dashboard_period_switches_at_midmonth():
    assert _current_dashboard_period_kind(date(2026, 9, 7)) == "first_half"
    assert _current_dashboard_period_kind(date(2026, 9, 15)) == "first_half"
    assert _current_dashboard_period_kind(date(2026, 9, 16)) == "second_half"
    assert _current_dashboard_period_kind(date(2026, 9, 20)) == "second_half"


def test_radar_second_half_uses_first_half_same_month():
    assert _radar_previous_period("second_half", "2026-08-16", "2026-08-31") == (
        "2026-08-01",
        "2026-08-15",
    )


def test_radar_first_half_uses_previous_month_second_half():
    assert _radar_previous_period("first_half", "2026-08-01", "2026-08-15") == (
        "2026-07-16",
        "2026-07-31",
    )


def test_elapsed_aligned_first_half_matches_same_days_last_month():
    assert _elapsed_aligned_previous_period(
        "first_half", "2026-09-01", "2026-09-15", "2026-09-09"
    ) == ("2026-08-01", "2026-08-09", "2026-08-15")


def test_elapsed_aligned_second_half_matches_same_days_last_month():
    assert _elapsed_aligned_previous_period(
        "second_half", "2026-09-16", "2026-09-30", "2026-09-20"
    ) == ("2026-08-16", "2026-08-20", "2026-08-31")


def test_elapsed_aligned_completed_first_half_uses_full_previous():
    assert _elapsed_aligned_previous_period(
        "first_half", "2026-09-01", "2026-09-15", "2026-09-15"
    ) == ("2026-08-01", "2026-08-15", "2026-08-15")


def test_elapsed_aligned_month_caps_at_shorter_previous_month():
    assert _elapsed_aligned_previous_period(
        "month", "2026-03-01", "2026-03-31", "2026-03-31"
    ) == ("2026-02-01", "2026-02-28", "2026-02-28")


def test_period_label_ru_same_month():
    assert _period_label_ru("2026-09-01", "2026-09-30") == "Сентябрь 2026"


def test_period_label_ru_cross_month():
    assert _period_label_ru("2026-08-16", "2026-09-09") == "16.08.2026 – 09.09.2026"


def test_forecast_projects_selected_period():
    result = _dashboard_forecast(
        200,
        {"goal_amount": 400},
        margin_percent=20,
        period_from="2026-08-16",
        period_to="2026-08-31",
        data_to="2026-08-20",
    )
    assert result["projected"] == 640
    assert result["days_left"] == 11
    assert result["daily_needed"] == 18


def test_forecast_has_no_days_left_after_period_completion():
    result = _dashboard_forecast(
        400,
        {"goal_amount": 400},
        margin_percent=20,
        period_from="2026-08-16",
        period_to="2026-08-31",
        data_to="2026-08-31",
    )
    assert result["days_left"] == 0
    assert result["daily_needed"] == 0


def test_finance_totals_calculate_payroll_for_requested_period():
    scope = SimpleNamespace(is_admin=True)
    with patch(
        "app.services.miniapp_view_models.operator_period_calc",
        return_value={"base_amount": 100},
    ) as operator_calc, patch(
        "app.services.miniapp_view_models.model_period_calc",
        return_value={"total_amount": 50},
    ) as model_calc, patch(
        "app.services.miniapp_view_models.income_repo.expense_totals",
        return_value={"total_amount": 25, "ad_amount": 5},
    ) as expense_totals:
        result = _analytics_finance_totals(
            scope,
            "2026-08-16",
            "2026-08-31",
            operator_payload={"operators": [{"operator_id": "op-1"}]},
            model_payload={"models": [{"model_id": "model-1"}]},
        )

    assert result["payroll_total"] == 150
    assert result["expense_total"] == 25
    assert result["ad_expense_total"] == 5
    operator_calc.assert_called_once()
    model_calc.assert_called_once()
    assert "COALESCE(occurred_at, created_at)" in expense_totals.call_args.args[0]


def test_dashboard_expense_breakdown_groups_models_and_other():
    with patch(
        "app.services.miniapp_view_models.income_repo.list_expenses",
        return_value=[
            {
                "id": "e1",
                "amount": 100,
                "expense_type": "Реклама",
                "model_name": "Anna",
                "comment": "ads",
                "social_source": "",
                "occurred_at": "2026-08-10",
            },
            {
                "id": "e2",
                "amount": 50,
                "expense_type": "Прочее",
                "model_name": "",
                "comment": "tools",
                "social_source": "",
                "occurred_at": "2026-08-12",
            },
            {
                "id": "e3",
                "amount": 25,
                "expense_type": "Реклама",
                "model_name": "",
                "comment": "promo",
                "social_source": "Instagram",
                "occurred_at": "2026-08-15",
            },
        ],
    ):
        result = _dashboard_expense_breakdown("2026-08-01", "2026-08-15")

    assert result["operating_total"] == 175
    assert result["models"]["total"] == 100
    assert result["other"]["total"] == 75
    assert result["models"]["groups"][0]["label"] == "Anna"
    assert result["other"]["groups"][0]["label"] == "Прочее"
    assert len(result["models"]["groups"][0]["items"]) == 1
    assert len(result["other"]["groups"]) == 2


def test_health_plan_score_uses_transparent_thresholds():
    assert _health_plan_score(100)["score"] == 100
    assert _health_plan_score(95)["score"] == 90
    assert _health_plan_score(85)["score"] == 75
    assert _health_plan_score(72)["score"] == 55
    assert _health_plan_score(50)["status"] == "risk"


def test_agency_health_excludes_margin_from_overall_score():
    result = _dashboard_agency_health(
        approved_amount=900,
        goal_amount=1000,
        margin_percent=10,
        team_health={
            "teams": [{"name": "Alpha", "target": 1000, "total": 900, "pct": 90, "score": 90, "status": "good", "tone": "green"}],
            "operators": [{"name": "Anna", "team_name": "Alpha", "pct": 90, "score": 90, "status": "good", "tone": "green"}],
        },
        current_model_rows=[
            {"model_id": "m1", "model_name": "Anna", "model_is_active": True, "amount": 900},
        ],
        previous_model_rows=[
            {"model_id": "m1", "model_name": "Anna", "model_is_active": True, "amount": 900},
        ],
    )

    assert result["margin"]["included_in_score"] is False
    assert result["margin"]["status"] == "risk"
    assert result["score"] == 93
    assert result["models"]["items"][0]["delta_percent"] == 0


def test_agency_health_lists_only_attention_operators_and_models():
    result = _dashboard_agency_health(
        approved_amount=500,
        goal_amount=1000,
        margin_percent=30,
        team_health={
            "teams": [],
            "operators": [
                {"name": "Anna", "team_name": "Alpha", "pct": 60, "score": 35, "status": "risk", "tone": "red"},
                {"name": "Diana", "team_name": "Alpha", "pct": 100, "score": 100, "status": "good", "tone": "green"},
            ],
        },
        current_model_rows=[
            {"model_id": "m1", "model_name": "Anna", "model_is_active": True, "amount": 700},
        ],
        previous_model_rows=[
            {"model_id": "m1", "model_name": "Anna", "model_is_active": True, "amount": 1000},
        ],
    )

    assert [row["name"] for row in result["team"]["operators"]] == ["Anna"]
    assert result["models"]["attention_count"] == 1
    assert result["models"]["items"][0]["status"] == "risk"
