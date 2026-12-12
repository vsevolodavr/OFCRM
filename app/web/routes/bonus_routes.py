"""Spec item 9: bonus system API (tiger points, fixations, shift KPI, agency settings)."""

from flask import g, request

from app.services import bonus_service
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_admin, require_admin_permission, require_auth


def register_bonus_routes(bp):
    @bp.route("/bonus/me", methods=["GET"])
    @require_auth
    def bonus_me_route():
        if not g.operator_id or g.is_admin:
            return jsonify_safe({"ok": False, "error": "not_operator"}, 403)
        payload, status = bonus_service.my_payload(g.operator_id)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/operators/<operator_id>", methods=["GET"])
    @require_admin
    def bonus_operator_route(operator_id):
        payload, status = bonus_service.operator_payload(operator_id)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/shift-kpi", methods=["GET"])
    @require_auth
    def bonus_shift_state_route():
        if not g.operator_id or g.is_admin:
            return jsonify_safe({"ok": True, "shift_id": None, "can_fix": False, "missed": []}, 200)
        st = bonus_service.shift_kpi_state(g.operator_id)
        st["missed"] = bonus_service.missed_shift_kpis(g.operator_id)
        return jsonify_safe(st, 200)

    @bp.route("/bonus/shift-kpi/fix", methods=["POST"])
    @require_auth
    def bonus_shift_fix_route():
        if not g.operator_id or g.is_admin:
            return jsonify_safe({"ok": False, "error": "not_operator"}, 403)
        d = request.get_json(silent=True) or {}
        payload, status = bonus_service.fix_shift_kpi_payload(g.operator_id, g.user_id, d.get("shift_id"))
        return jsonify_safe(payload, status)

    @bp.route("/bonus/fixations", methods=["GET"])
    @require_admin
    def bonus_fixations_route():
        mine = (request.args.get("scope") or "mine").strip() != "all"
        payload, status = bonus_service.fixations_payload(g.scope, mine=mine)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/fixations/<fix_id>/decide", methods=["POST"])
    @require_admin
    def bonus_fixation_decide_route(fix_id):
        d = request.get_json(silent=True) or {}
        payload, status = bonus_service.decide_fixation_payload(fix_id, d.get("decision"), d.get("comment"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/fans/<path:fan>", methods=["GET"])
    @require_admin
    def bonus_fan_route(fan):
        payload, status = bonus_service.fan_history_payload(fan)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/rules", methods=["GET"])
    @require_admin
    def bonus_rules_route():
        return jsonify_safe({"ok": True, "rules": bonus_service.rules()}, 200)

    @bp.route("/bonus/rules", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def bonus_rules_save_route():
        payload, status = bonus_service.update_rules_payload(request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/bonus/operators/<operator_id>/scheme", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def bonus_operator_scheme_get_route(operator_id):
        payload, status = bonus_service.operator_scheme_payload(operator_id)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/operators/<operator_id>/scheme", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def bonus_operator_scheme_set_route(operator_id):
        d = request.get_json(silent=True) or {}
        payload, status = bonus_service.set_operator_scheme_payload(operator_id, bool(d.get("tigers")), bool(d.get("fixes")), g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/teams/<team_id>/bonus-scheme", methods=["POST"])
    @require_admin
    def bonus_team_scheme_route(team_id):
        scope = g.scope
        if not scope.is_owner and str(team_id) not in {str(x) for x in scope.editable_team_ids}:
            return jsonify_safe({"ok": False, "error": "forbidden"}, 403)
        d = request.get_json(silent=True) or {}
        payload, status = bonus_service.set_team_scheme_payload(team_id, d.get("scheme"), g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/bonus/team-now", methods=["GET"])
    @require_admin
    def bonus_team_now_route():
        which = "previous" if request.args.get("period") == "previous" else "current"
        mine = (request.args.get("scope") or "mine").strip() != "all"
        payload, status = bonus_service.team_now_payload(g.scope, which, mine)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/team-now.csv", methods=["GET"])
    @require_admin
    def bonus_team_now_csv_route():
        from flask import Response

        which = "previous" if request.args.get("period") == "previous" else "current"
        mine = (request.args.get("scope") or "all").strip() != "all"
        body, name = bonus_service.period_csv(g.scope, which, mine)
        return Response(body, mimetype="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})

    @bp.route("/bonus/team-now/send-csv", methods=["POST"])
    @require_admin
    def bonus_team_now_send_csv_route():
        d = request.get_json(silent=True) or {}
        which = "previous" if d.get("period") == "previous" else "current"
        mine = (d.get("scope") or "all") != "all"
        payload, status = bonus_service.send_csv_to_chat(g.scope, g.user_id, which, mine)
        return jsonify_safe(payload, status)

    @bp.route("/bonus/periods/reopen", methods=["POST"])
    @require_admin
    def bonus_period_reopen_route():
        d = request.get_json(silent=True) or {}
        payload, status = bonus_service.reopen_period_payload(d.get("period_from"), d.get("reason"), g.scope)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/bonus/periods/close", methods=["POST"])
    @require_admin
    def bonus_period_close_route():
        d = request.get_json(silent=True) or {}
        payload, status = bonus_service.close_period_payload(d.get("period_from"), g.scope)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    bonus_service.start_reminder_worker()


def _clear_payroll_cache():
    try:
        from app.web.routes.payroll_routes import _clear_payroll_cache as clear

        clear()
    except Exception:
        pass
