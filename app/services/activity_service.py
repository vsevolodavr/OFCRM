from __future__ import annotations

import json

from app.repositories import activity_repo

BIG_SALE_EVENT_THRESHOLDS = (
    (2000, "big_sale_2000_plus"),
    (1500, "big_sale_1500_plus"),
    (1000, "big_sale_1000_plus"),
    (700, "big_sale_700_plus"),
    (500, "big_sale_500_plus"),
)

ACHIEVEMENT_EVENT_TYPES = {
    "kpi_goal_hit",
    "kpi_day_3_plus",
    "big_sale_500_plus",
    "big_sale_700_plus",
    "big_sale_1000_plus",
    "big_sale_1500_plus",
    "big_sale_2000_plus",
    "team_goal_hit",
    "agency_goal_hit",
    "best_check_alltime_team",
    "best_check_alltime_agency",
    "best_check_month_team",
    "best_check_month_agency",
    "best_check_prev_month_team",
    "best_check_prev_month_agency",
}


def big_sale_event_type_for_amount(amount) -> str | None:
    try:
        value = float(amount or 0)
    except (TypeError, ValueError):
        return None
    for threshold, event_type in BIG_SALE_EVENT_THRESHOLDS:
        if value >= threshold:
            return event_type
    return None


def _activity_team_ids(scope, team_id: str | None, scope_type: str):
    scope_type = (scope_type or "team").strip().lower()
    if scope_type == "agency":
        if getattr(scope, "can_view_all_teams", False):
            return None
        role = str(getattr(scope, "role", "") or "")
        if role == "operator":
            return None
        return [str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())]
    if getattr(scope, "can_view_all_teams", False):
        return [str(team_id)] if team_id else None
    visible = [str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())]
    if team_id and str(team_id) not in set(visible):
        return []
    return [str(team_id)] if team_id else visible


def list_activity_feed_payload(
    scope,
    team_id: str | None = None,
    limit: int = 50,
    only_achievements: bool = True,
    scope_type: str = "team",
    since=None,
):
    team_ids = _activity_team_ids(scope, team_id, scope_type)
    if team_ids == []:
        return {"ok": False, "error": "forbidden"}, 403
    rows = activity_repo.list_feed(limit=limit, team_ids=team_ids, since=since)
    items = []
    for r in rows:
        event_type = r.get("event_type") or ""
        if only_achievements and event_type not in ACHIEVEMENT_EVENT_TYPES:
            continue
        items.append(
            {
                "id": str(r.get("id")),
                "event_type": event_type,
                "team_id": str(r.get("team_id")) if r.get("team_id") else None,
                "team_name": r.get("team_name") or "",
                "operator_id": str(r.get("operator_id")) if r.get("operator_id") else None,
                "operator_name": r.get("operator_name") or "",
                "income_entry_id": str(r.get("income_entry_id")) if r.get("income_entry_id") else None,
                "amount": round(float(r.get("amount") or 0), 2),
                "kpi_count": int(r.get("kpi_count") or 0),
                "payload": r.get("payload_json") or {},
                "created_at": (r.get("created_at").isoformat() if r.get("created_at") else ""),
            }
        )
    return {"ok": True, "items": items}, 200


def add_activity_event(
    event_type: str,
    *,
    team_id: str | None = None,
    operator_id: str | None = None,
    income_entry_id: str | None = None,
    amount: float | None = None,
    kpi_count: int | None = None,
    payload: dict | None = None,
    dedupe_key: str | None = None,
    conn=None,
):
    row = activity_repo.add_event(
        event_type,
        team_id=team_id,
        operator_id=operator_id,
        income_entry_id=income_entry_id,
        amount=amount,
        kpi_count=kpi_count,
        payload_json=json.dumps(payload or {}),
        dedupe_key=dedupe_key,
        conn=conn,
    )
    if row and row.get("id") and conn is None:
        try:
            from app.services.notification_rules_service import dispatch_event

            dispatch_event(str(row["id"]))
        except Exception:
            pass
    return row
