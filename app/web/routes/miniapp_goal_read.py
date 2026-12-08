"""Read-only goal routes extracted from api_miniapp monolith."""

from flask import request

from app.services.goal_service import (
    get_agency_goal_history_payload,
    get_agency_goal_payload,
    get_team_goal_progress_payload,
)


def register_miniapp_goal_read_routes(
    bp,
    require_auth,
    jsonify_fn,
    to_str_fn,
    can_edit_agency_goal_fn,
    maybe_auto_fix_expired_goal_fn,
):
    @bp.route("/agency-goal", methods=["GET"])
    @require_auth
    def get_agency_goal():
        selected_period = request.args.get("period") or None
        payload, status = get_agency_goal_payload(
            can_edit=bool(can_edit_agency_goal_fn()),
            selected_period=selected_period,
        )
        return jsonify_fn(payload, status)

    @bp.route("/agency-goal/history", methods=["GET"])
    @require_auth
    def agency_goal_history():
        payload, status = get_agency_goal_history_payload(can_edit=bool(can_edit_agency_goal_fn()))
        return jsonify_fn(payload, status)

    @bp.route("/team-goal/progress", methods=["GET"])
    @require_auth
    def get_team_goal_progress():
        maybe_auto_fix_expired_goal_fn()
        payload, status = get_team_goal_progress_payload(to_str_fn=to_str_fn)
        return jsonify_fn(payload, status)
