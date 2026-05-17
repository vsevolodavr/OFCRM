from flask import g, request

from app.services.goal_service import (
    build_team_goal_snapshot,
    ensure_agency_goal_row,
    fix_agency_goal_payload,
    fix_team_goal_payload,
    get_kpi_goals_payload,
    persist_team_goal_snapshot,
    get_team_goal_history_payload,
    get_team_goal_payload,
    save_kpi_goals_payload,
    upsert_agency_goal_payload,
    upsert_team_goal_payload,
)
from app.services.runtime_support_service import to_str
from app.web.miniapp_auth import require_admin, require_auth
from app.web.common.responses import jsonify_safe


def register_goal_routes(bp):
    def _can_edit_agency_goal():
        return bool(getattr(getattr(g, "scope", None), "is_owner", False))

    @bp.route("/team-goal", methods=["GET"])
    @require_auth
    def get_team_goal_route():
        payload, status = get_team_goal_payload()
        return jsonify_safe(payload, status)

    @bp.route("/team-goal", methods=["POST"])
    @require_admin
    def upsert_team_goal_route():
        payload, status = upsert_team_goal_payload(request.get_json(silent=True) or {}, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/agency-goal", methods=["POST"])
    @require_auth
    def upsert_agency_goal_route():
        if not _can_edit_agency_goal():
            return jsonify_safe({"ok": False, "error": "forbidden"}, 403)
        payload, status = upsert_agency_goal_payload(
            request.get_json(silent=True) or {},
            g.user_id,
            ensure_agency_goal_row_fn=ensure_agency_goal_row,
        )
        return jsonify_safe(payload, status)

    @bp.route("/agency-goal/fix", methods=["POST"])
    @require_auth
    def fix_agency_goal_route():
        if not _can_edit_agency_goal():
            return jsonify_safe({"ok": False, "error": "forbidden"}, 403)
        payload, status = fix_agency_goal_payload(g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/team-goal/fix", methods=["POST"])
    @require_admin
    def fix_team_goal_route():
        payload, status = fix_team_goal_payload(
            g.user_id,
            build_snapshot_fn=build_team_goal_snapshot,
            persist_snapshot_fn=persist_team_goal_snapshot,
        )
        return jsonify_safe(payload, status)

    @bp.route("/team-goal/history", methods=["GET"])
    @require_admin
    def list_team_goal_history_route():
        payload, status = get_team_goal_history_payload()
        return jsonify_safe(payload, status)

    @bp.route("/kpi-goals", methods=["GET"])
    @require_auth
    def list_kpi_goals_route():
        payload, status = get_kpi_goals_payload(bool(g.is_admin), g.operator_id)
        return jsonify_safe(payload, status)

    @bp.route("/kpi-goals", methods=["POST"])
    @require_admin
    def save_kpi_goals_route():
        payload, status = save_kpi_goals_payload(request.get_json(silent=True) or {}, g.user_id, to_str)
        return jsonify_safe(payload, status)
