from __future__ import annotations

from datetime import date, timedelta

from app.repositories import insight_best_check_repo


def _month_bounds(offset: int = 0):
    today = date.today()
    y, m = today.year, today.month + offset
    while m < 1:
        m += 12
        y -= 1
    while m > 12:
        m -= 12
        y += 1
    start = date(y, m, 1)
    if offset == 0:
        end = today
    else:
        next_m = m + 1
        next_y = y
        if next_m > 12:
            next_m = 1
            next_y += 1
        end = date(next_y, next_m, 1) - timedelta(days=1)
    return start.isoformat(), end.isoformat()


def _visible_team_ids(scope, team_id: str | None):
    if getattr(scope, "can_view_all_teams", False):
        return [str(team_id)] if team_id else None
    visible = [str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())]
    if team_id:
        return [str(team_id)] if str(team_id) in set(visible) else []
    return visible


def _row_payload(row, kind: str, scope: str):
    if not row:
        return None
    return {
        "kind": kind,
        "scope": scope,
        "operator_id": str(row.get("operator_id") or ""),
        "operator_name": row.get("operator_name") or "Operator",
        "telegram_id": int(row.get("telegram_id") or 0) or None,
        "team_id": str(row.get("team_id")) if row.get("team_id") else None,
        "team_name": row.get("team_name") or "",
        "amount": round(float(row.get("amount") or 0), 2),
        "occurred_at": str(row.get("occurred_at") or ""),
        "income_entry_id": str(row.get("income_entry_id") or "") or None,
    }


def best_check_payload(scope, team_id: str | None = None, scopes: list[str] | None = None):
    want = scopes or ["team", "agency"]
    items = []
    for sc in want:
        team_ids = None if sc == "agency" else _visible_team_ids(scope, team_id)
        if team_ids == []:
            continue
        all_from, all_to = "1970-01-01", date.today().isoformat()
        month_from, month_to = _month_bounds(0)
        prev_from, prev_to = _month_bounds(-1)

        for kind, df, dt in (
            ("alltime", all_from, all_to),
            ("month", month_from, month_to),
            ("prev_month", prev_from, prev_to),
        ):
            row = insight_best_check_repo.best_check_holder(df, dt, team_ids)
            payload = _row_payload(row, kind, sc)
            if payload:
                items.append(payload)
    return {"ok": True, "items": items}, 200
