from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from app.repositories import leaderboard_repo


def _period_bounds(period: str):
    now = datetime.now(timezone.utc)
    today = now.date()
    p = (period or "day").strip().lower()
    if p in ("day", "24h", "sutki"):
        start = now - timedelta(hours=24)
        return "day", start.isoformat(), now.isoformat(), "timestamp"
    if p == "week":
        start = today - timedelta(days=today.weekday())
        return p, start.isoformat(), today.isoformat(), "date"
    if p == "month":
        start = today.replace(day=1)
        return p, start.isoformat(), today.isoformat(), "date"
    start = now - timedelta(hours=24)
    return "day", start.isoformat(), now.isoformat(), "timestamp"


def _visible_team_ids(scope, scope_type: str, team_id: str | None):
    if scope_type == "team":
        if team_id:
            if getattr(scope, "can_view_all_teams", False):
                return [str(team_id)]
            visible = {str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())}
            return [str(team_id)] if str(team_id) in visible else []
        if getattr(scope, "can_view_all_teams", False):
            return None
        return [str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())]
    return None


def leaderboard_payload(scope, period: str, scope_type: str, team_id: str | None = None):
    period_key, date_from, date_to, range_kind = _period_bounds(period)
    team_ids = _visible_team_ids(scope, scope_type, team_id)
    if scope_type == "team" and team_ids == []:
        return {"ok": False, "error": "forbidden"}, 403
    rows = leaderboard_repo.period_income_rows(date_from, date_to, team_ids, range_kind=range_kind)
    ranked = []
    for idx, row in enumerate(rows, start=1):
        amount = float(row.get("amount_total") or 0)
        shifts_worked = int(row.get("shifts_worked") or 0)
        amount_per_shift = round(amount / shifts_worked, 2) if shifts_worked > 0 else 0.0
        ranked.append(
            {
                "rank": idx,
                "operator_id": str(row.get("operator_id") or ""),
                "name": row.get("operator_name") or "Operator",
                "telegram_id": int(row.get("telegram_id") or 0) or None,
                "team_id": str(row.get("team_id")) if row.get("team_id") else None,
                "team_name": row.get("team_name") or "",
                "amount": round(amount, 2),
                "standard_amount": round(float(row.get("standard_amount") or 0), 2),
                "alt_amount": round(float(row.get("alt_amount") or 0), 2),
                "kpi_count": int(row.get("kpi_count") or 0),
                "best_check": round(float(row.get("best_check") or 0), 2),
                "shifts_worked": shifts_worked,
                "amount_per_shift": amount_per_shift,
            }
        )
    top3_cutoff = ranked[2]["amount"] if len(ranked) >= 3 else 0.0
    for i, item in enumerate(ranked):
        next_amount = ranked[i - 1]["amount"] if i > 0 else item["amount"]
        item["gap_to_next_rank"] = round(max(0.0, next_amount - item["amount"]), 2) if i > 0 else 0.0
        item["gap_to_top3"] = round(max(0.0, top3_cutoff - item["amount"]), 2)
    return {
        "ok": True,
        "period": period_key,
        "scope": scope_type,
        "date_from": date_from,
        "date_to": date_to,
        "items": ranked,
    }, 200

