"""Thin Mini App API blueprint wiring."""

from flask import Blueprint

from app.web.routes.admin_user_routes import register_admin_user_routes
from app.web.routes.bonus_routes import register_bonus_routes
from app.web.routes.auth_routes import register_auth_routes
from app.web.routes.bootstrap_routes import register_bootstrap_routes
from app.web.routes.expense_routes import register_expense_routes
from app.web.routes.goal_routes import register_goal_routes
from app.web.routes.income_routes import register_income_routes
from app.web.routes.leaderboard_routes import register_leaderboard_routes
from app.web.routes.model_routes import register_model_routes
from app.web.routes.role_routes import register_role_routes
from app.web.routes.notification_routes import register_notification_routes
from app.web.routes.notification_rule_routes import register_notification_rule_routes
from app.web.routes.operator_routes import register_operator_routes
from app.web.routes.payroll_routes import register_payroll_routes
from app.web.routes.profile_routes import register_profile_routes
from app.web.routes.screen_routes import register_screen_routes
from app.web.routes.requisite_routes import register_requisite_routes
from app.web.routes.activity_routes import register_activity_routes
from app.web.routes.insight_best_check_routes import register_insight_best_check_routes
from app.web.routes.risk_routes import register_risk_routes
from app.web.routes.shift_routes import register_shift_routes
from app.web.routes.stage4_analytics_routes import register_stage4_analytics_routes
from app.web.routes.team_routes import register_team_routes

api_miniapp = Blueprint("api_miniapp", __name__, url_prefix="/api/miniapp")

register_auth_routes(api_miniapp)
register_bootstrap_routes(api_miniapp)
register_screen_routes(api_miniapp)
register_operator_routes(api_miniapp)
register_model_routes(api_miniapp)
register_role_routes(api_miniapp)
register_requisite_routes(api_miniapp)
register_income_routes(api_miniapp)
register_expense_routes(api_miniapp)
register_goal_routes(api_miniapp)
register_leaderboard_routes(api_miniapp)
register_activity_routes(api_miniapp)
register_insight_best_check_routes(api_miniapp)
register_risk_routes(api_miniapp)
register_stage4_analytics_routes(api_miniapp)
register_payroll_routes(api_miniapp)
register_profile_routes(api_miniapp)
register_shift_routes(api_miniapp)
register_team_routes(api_miniapp)
register_notification_routes(api_miniapp)
register_notification_rule_routes(api_miniapp)
register_admin_user_routes(api_miniapp)
register_bonus_routes(api_miniapp)
