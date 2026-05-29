from __future__ import annotations

from datetime import date

from app.repositories import risk_repo


def _team_scope_ids(scope, team_id: str | None):
    if getattr(scope, "can_view_all_teams", False):
        return [str(team_id)] if team_id else None
    visible = [str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())]
    if team_id:
        return [str(team_id)] if str(team_id) in set(visible) else []
    return visible


def risk_summary_payload(scope, team_id: str | None = None):
    team_ids = _team_scope_ids(scope, team_id)
    if team_ids == []:
        return {"ok": False, "error": "forbidden"}, 403
    today = date.today()
    last_kpi = risk_repo.operators_last_kpi_date(team_ids)
    progress_rows = risk_repo.operators_goal_progress(team_ids)
    progress_by_op = {str(r.get("operator_id")): r for r in progress_rows}
    items = []
    for row in last_kpi:
        op_id = str(row.get("operator_id") or "")
        name = row.get("operator_name") or "Operator"
        kpi_date = row.get("last_kpi_date")
        sale_date = row.get("last_sale_date")
        days_no_kpi = (today - kpi_date).days if kpi_date else 999
        days_no_sales = (today - sale_date).days if sale_date else 999
        p = progress_by_op.get(op_id) or {}
        target = float(p.get("target_amount") or 0)
        done = float(p.get("done_amount") or 0)
        close_to_goal = target > 0 and done < target and (target - done) <= max(50.0, target * 0.1)
        flags = []
        if days_no_kpi >= 3:
            flags.append({"type": "no_kpi_n_days", "severity": "red", "value": days_no_kpi, "title": f"{days_no_kpi} дн. без KPI"})
        if days_no_sales >= 1:
            severity = "orange" if days_no_sales < 3 else "red"
            flags.append({"type": "no_sales_days", "severity": severity, "value": days_no_sales, "title": f"{days_no_sales} дн. без продаж"})
        if close_to_goal:
            flags.append(
                {
                    "type": "close_to_goal",
                    "severity": "green",
                    "value": round(target - done, 2),
                    "title": f"До цели осталось ${round(target - done, 2)}",
                }
            )
        if not flags:
            continue
        items.append(
            {
                "operator_id": op_id,
                "operator_name": name,
                "telegram_id": int(p.get("telegram_id") or 0) or None,
                "team_id": str(p.get("team_id")) if p.get("team_id") else None,
                "team_name": p.get("team_name") or "",
                "target_amount": round(target, 2),
                "done_amount": round(done, 2),
                "flags": flags,
            }
        )
    return {"ok": True, "items": items}, 200

