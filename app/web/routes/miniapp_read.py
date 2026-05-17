"""Read-only Mini App routes extracted from api_miniapp monolith."""


def register_miniapp_read_routes(
    bp,
    require_auth,
    jsonify_fn,
    pg_fetch,
    g_obj,
    session_obj,
):
    @bp.route("/me")
    @require_auth
    def me():
        return jsonify_fn(
            {
                "ok": True,
                "tg_id": g_obj.tg_id,
                "is_admin": g_obj.is_admin,
                "display_name": session_obj.get("ma_display_name"),
                "operator_id": g_obj.operator_id,
                "scope": g_obj.scope.to_dict(),
            }
        )

    @bp.route("/teams", methods=["GET"])
    @require_auth
    def list_teams():
        scope = getattr(g_obj, "scope", None)
        if not scope:
            return jsonify_fn({"ok": False, "error": "forbidden"}, 403)

        if scope.can_view_all_teams:
            rows = pg_fetch(
                """SELECT t.id, t.name, t.color, t.is_active, t.sort_order,
                          COUNT(tm.operator_id) FILTER (WHERE tm.is_active=true AND tm.left_at IS NULL) AS active_members
                   FROM miniapp_teams t
                   LEFT JOIN miniapp_team_members tm ON tm.team_id=t.id
                   WHERE t.is_active=true
                   GROUP BY t.id
                   ORDER BY t.sort_order, t.name"""
            )
            return jsonify_fn({"ok": True, "teams": rows})

        visible_team_ids = list(scope.visible_team_ids or [])
        if not visible_team_ids:
            return jsonify_fn({"ok": True, "teams": []})

        rows = pg_fetch(
            """SELECT t.id, t.name, t.color, t.is_active, t.sort_order,
                      COUNT(tm.operator_id) FILTER (WHERE tm.is_active=true AND tm.left_at IS NULL) AS active_members
               FROM miniapp_teams t
               JOIN miniapp_team_members mine
                 ON mine.team_id=t.id
                AND mine.operator_id=%s
                AND mine.is_active=true
                AND mine.left_at IS NULL
               LEFT JOIN miniapp_team_members tm ON tm.team_id=t.id
               WHERE t.is_active=true
               GROUP BY t.id
               ORDER BY t.sort_order, t.name""",
            (scope.operator_id,),
        )
        return jsonify_fn({"ok": True, "teams": rows})
