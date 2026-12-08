from flask import g, request

from app.services.team_service import (
    close_team_goal_payload,
    disband_team_payload,
    reorder_teams_payload,
    save_team_goal_payload,
    save_team_payload,
    team_goal_history_payload,
    team_archive_payload,
    team_roster_events_payload,
    teams_overview_payload,
    update_agency_settings_payload,
)
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_team_routes(bp):
    @bp.route("/team-dashboard", methods=["GET"])
    @require_auth
    def team_dashboard_route():
        payload, status = teams_overview_payload(g.scope)
        return jsonify_safe(payload, status)

    @bp.route("/teams", methods=["POST"])
    @require_auth
    def save_team_route():
        payload, status = save_team_payload(request.get_json(silent=True) or {}, g.scope, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/teams/reorder", methods=["PUT"])
    @require_auth
    def reorder_teams_route():
        payload, status = reorder_teams_payload(request.get_json(silent=True) or {}, g.scope, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/teams/<team_id>/goal", methods=["PUT"])
    @require_auth
    def save_team_goal_route(team_id):
        payload, status = save_team_goal_payload(team_id, request.get_json(silent=True) or {}, g.scope, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/teams/<team_id>/goal/close", methods=["POST"])
    @require_auth
    def close_team_goal_route(team_id):
        payload, status = close_team_goal_payload(team_id, g.scope, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/teams/<team_id>/goal/history", methods=["GET"])
    @require_auth
    def team_goal_history_route(team_id):
        payload, status = team_goal_history_payload(team_id, g.scope)
        return jsonify_safe(payload, status)

    @bp.route("/teams/<team_id>/disband", methods=["POST"])
    @require_auth
    def disband_team_route(team_id):
        payload, status = disband_team_payload(team_id, request.get_json(silent=True) or {}, g.scope, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/teams/archive", methods=["GET"])
    @require_auth
    def team_archive_route():
        payload, status = team_archive_payload(g.scope)
        return jsonify_safe(payload, status)

    @bp.route("/teams/roster-events", methods=["GET"])
    @require_auth
    def team_roster_events_route():
        payload, status = team_roster_events_payload(g.scope)
        return jsonify_safe(payload, status)

    @bp.route("/agency-settings", methods=["PUT"])
    @require_auth
    def update_agency_settings_route():
        payload, status = update_agency_settings_payload(request.get_json(silent=True) or {}, g.scope, g.user_id)
        return jsonify_safe(payload, status)
