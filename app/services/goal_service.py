"""Goal service layer for Mini App."""

import json
import re
from datetime import date, datetime, timezone, timedelta

from app.db.date_range import inclusive_date_range_bounds, occurred_at_range_clause
from app.db.pg import pg_exec, pg_fetch, pg_one
from app.repositories.goals_repo import (
    clear_team_goal_operator_targets,
    delete_kpi_goal,
    get_active_operator_by_id,
    get_active_operator_targets,
    get_agency_goal_history_rows,
    get_agency_goal_row,
    get_agency_breakdown_between,
    get_agency_total_between,
    get_kpi_goals_rows,
    get_operator_id_by_telegram,
    get_team_goal_history_rows,
    get_team_goal_settings_row,
    get_team_total_for_period,
    insert_agency_goal_history,
    reset_agency_goal_amount,
    clear_current_team_goal,
    upsert_agency_goal_settings,
    upsert_kpi_goal,
    upsert_team_goal_operator_target,
    upsert_team_goal_settings,
)
from app.repositories.income_repo import get_team_goal_daily_rows
from app.repositories.shift_repo import get_team_goal_operator_rows


def build_empty_team_goal_progress_payload():
    return {
        "ok": True,
        "team_goal": None,
        "progress": {
            "team_total": 0,
            "team_goal": 0,
            "team_pct": 0,
            "expected_by_now": 0,
            "tempo_pct": 0,
            "days_total": 0,
            "days_elapsed": 0,
            "days_left": 0,
            "daily": [],
            "best_day": None,
            "worst_day": None,
            "operators": [],
        },
    }


def _parse_goal_date(value) -> date | None:
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").date()
    except Exception:
        return None


def resolve_agency_display(date_from, date_to, today: date | None = None) -> dict:
    """Compute display slice for a single agency goal row (no DB split)."""
    today = today or datetime.now(timezone.utc).date()
    dt_from = _parse_goal_date(date_from)
    dt_to = _parse_goal_date(date_to)
    if not dt_from or not dt_to or dt_to < dt_from:
        return {
            "mode": "single",
            "display_from": str(date_from or today),
            "display_to": str(date_to or today),
        }

    day15 = date(dt_from.year, dt_from.month, 15)
    day16 = date(dt_from.year, dt_from.month, 16)
    has_split = dt_from <= day15 and dt_to >= day16
    if not has_split:
        return {
            "mode": "single",
            "display_from": dt_from.isoformat(),
            "display_to": dt_to.isoformat(),
        }
    if today < day16:
        return {
            "mode": "first_half",
            "display_from": dt_from.isoformat(),
            "display_to": min(dt_to, day15).isoformat(),
        }
    return {
        "mode": "second_half",
        "display_from": max(dt_from, day16).isoformat(),
        "display_to": dt_to.isoformat(),
    }


def _display_days_metrics(display_from: date, display_to: date, today: date) -> tuple[int, int, int]:
    days_total = max(1, (display_to - display_from).days + 1)
    if today < display_from:
        days_elapsed = 0
    elif today > display_to:
        days_elapsed = days_total
    else:
        days_elapsed = (today - display_from).days + 1
    days_left = max(0, (display_to - today).days + (1 if today <= display_to else 0))
    return days_total, days_elapsed, days_left


def _build_agency_goal_progress(row: dict | None = None) -> dict:
    row = row or get_agency_goal_row() or {}
    goal_amount = float(row.get("goal_amount") or 0)
    date_from = row.get("date_from")
    date_to = row.get("date_to")
    dt_from = _parse_goal_date(date_from) or datetime.now(timezone.utc).date()
    dt_to = _parse_goal_date(date_to) or datetime.now(timezone.utc).date()
    today = datetime.now(timezone.utc).date()

    display = resolve_agency_display(date_from, date_to, today)
    display_mode = display["mode"]
    display_from = _parse_goal_date(display["display_from"]) or dt_from
    display_to = _parse_goal_date(display["display_to"]) or dt_to

    period_end = min(today, dt_to) if today >= dt_from else dt_from
    month_total_row = get_agency_total_between(dt_from.isoformat(), period_end.isoformat())
    month_total = float((month_total_row or {}).get("total") or 0)

    if display_mode == "second_half":
        display_total = month_total
        display_goal_amount = goal_amount
        fact_label = "Факт"
        breakdown = get_agency_breakdown_between(dt_from.isoformat(), period_end.isoformat()) or {}
    else:
        display_total_row = get_agency_total_between(display["display_from"], display["display_to"])
        display_total = float((display_total_row or {}).get("total") or 0)
        full_days = max(1, (dt_to - dt_from).days + 1)
        slice_days = max(1, (display_to - display_from).days + 1)
        display_goal_amount = goal_amount * (slice_days / full_days) if goal_amount > 0 else 0
        fact_label = "Внесено"
        breakdown = get_agency_breakdown_between(display["display_from"], display["display_to"]) or {}

    days_total, days_elapsed, days_left = _display_days_metrics(display_from, display_to, today)
    pct = int(round((display_total / display_goal_amount) * 100)) if display_goal_amount > 0 else 0
    expected_by_now = (
        display_goal_amount * (days_elapsed / max(days_total, 1)) if display_goal_amount > 0 else 0
    )
    reached = goal_amount > 0 and month_total >= goal_amount
    expired = today > dt_to
    active_goal = goal_amount > 0
    if not active_goal:
        display_total = 0
        month_total = 0
        pct = 0
        breakdown = {}
    return {
        "goal_amount": goal_amount,
        "photo_url": str(row.get("photo_url") or ""),
        "total": display_total,
        "pct": pct,
        "month_total": month_total,
        "standard_amount": float((breakdown or {}).get("standard_amount") or 0),
        "alt_amount": float((breakdown or {}).get("alt_amount") or 0),
        "kpi_count": int((breakdown or {}).get("kpi_count") or 0),
        "date_from": str(date_from),
        "date_to": str(date_to),
        "display_mode": display_mode,
        "display_from": display["display_from"],
        "display_to": display["display_to"],
        "display_goal_amount": round(display_goal_amount, 2),
        "display_total": display_total,
        "fact_label": fact_label,
        "days_total": days_total,
        "days_elapsed": days_elapsed,
        "days_left": days_left,
        "expected_by_now": round(expected_by_now, 2),
        "reached": reached,
        "expired": expired,
        "can_fix": bool(goal_amount > 0 and (reached or expired)),
    }


def get_agency_goal_payload(can_edit: bool):
    row = get_agency_goal_row() or {}
    goal_amount = float(row.get("goal_amount") or 0)
    if goal_amount <= 0 and not can_edit:
        return {"ok": True, "agency_goal": None, "can_edit": False}, 200
    return {
        "ok": True,
        "can_edit": bool(can_edit),
        "agency_goal": _build_agency_goal_progress(row),
    }, 200


def get_agency_goal_history_payload(can_edit: bool):
    if not can_edit:
        return {"ok": False, "error": "forbidden"}, 403
    rows = get_agency_goal_history_rows(limit=50)
    return {"ok": True, "items": rows}, 200


def get_team_goal_progress_payload(to_str_fn):
    row = get_team_goal_settings_row()
    if not row:
        return build_empty_team_goal_progress_payload(), 200

    try:
        dt_from = datetime.strptime(str(row["date_from"]), "%Y-%m-%d").date()
        dt_to = datetime.strptime(str(row["date_to"]), "%Y-%m-%d").date()
    except Exception:
        return {"ok": False, "error": "invalid_goal_dates"}, 500
    if dt_to < dt_from:
        return {"ok": False, "error": "invalid_goal_range"}, 500

    now_d = datetime.now(timezone.utc).date()
    days_total = (dt_to - dt_from).days + 1
    if now_d < dt_from:
        days_elapsed = 0
    elif now_d > dt_to:
        days_elapsed = days_total
    else:
        days_elapsed = (now_d - dt_from).days + 1
    days_left = max(0, days_total - days_elapsed)

    team_total_row = get_team_total_for_period(str(dt_from), str(dt_to))
    team_total = float((team_total_row or {}).get("total") or 0)
    goal_amount = float(row.get("goal_amount") or 0)
    expected = goal_amount * (days_elapsed / max(days_total, 1))
    team_pct = round((team_total / goal_amount) * 100) if goal_amount > 0 else 0
    tempo_pct = round(((team_total / expected) - 1) * 100) if expected > 0 else 0

    daily_rows = get_team_goal_daily_rows(str(dt_from), str(dt_to))
    daily = []
    best_day = None
    worst_day = None
    for r in daily_rows:
        d = str(r.get("d"))
        v = float(r.get("total") or 0)
        if v <= 0:
            continue
        item = {"date": d, "amount": v}
        daily.append(item)
        if not best_day or v > float(best_day["amount"]):
            best_day = item
        if not worst_day or v < float(worst_day["amount"]):
            worst_day = item

    operator_rows = get_team_goal_operator_rows(str(dt_from), str(dt_to), str(now_d))
    operators = [
        {
            "operator_id": to_str_fn(r.get("operator_id")),
            "name": r.get("operator_name") or "Оператор",
            "telegram_id": int(r.get("telegram_id") or 0),
            "target_amount": float(r.get("target_amount") or 0),
            "total": float(r.get("total") or 0),
            "shift_days_total": int(r.get("shift_days_total") or 0),
            "shift_days_left": int(r.get("shift_days_left") or 0),
            "shift_days_worked": int(r.get("shift_days_worked") or 0),
            "shift_days_missed": int(r.get("shift_days_missed") or 0),
        }
        for r in operator_rows
    ]

    return {
        "ok": True,
        "team_goal": row,
        "progress": {
            "team_total": team_total,
            "team_goal": goal_amount,
            "team_pct": team_pct,
            "expected_by_now": expected,
            "tempo_pct": tempo_pct,
            "days_total": days_total,
            "days_elapsed": days_elapsed,
            "days_left": days_left,
            "daily": daily,
            "best_day": best_day,
            "worst_day": worst_day,
            "operators": operators,
        },
    }, 200


def get_team_goal_payload():
    row = get_team_goal_settings_row()
    if not row:
        now_dt = datetime.now(timezone.utc)
        month_start = now_dt.strftime("%Y-%m-01")
        if now_dt.month == 12:
            next_month = datetime(now_dt.year + 1, 1, 1, tzinfo=timezone.utc)
        else:
            next_month = datetime(now_dt.year, now_dt.month + 1, 1, tzinfo=timezone.utc)
        month_end = (next_month.date() - timedelta(days=1)).strftime("%Y-%m-%d")
        row = {
            "goal_amount": 0,
            "date_from": month_start,
            "date_to": month_end,
            "updated_at": None,
            "not_set": True,
        }
    targets = get_active_operator_targets()
    return {"ok": True, "team_goal": row, "operator_targets": targets}, 200


def upsert_team_goal_payload(data: dict, user_id: str):
    date_from = (data.get("date_from") or "").strip()
    date_to = (data.get("date_to") or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return {"ok": False, "error": "invalid_date_from"}, 400
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return {"ok": False, "error": "invalid_date_to"}, 400
    try:
        dt_from = datetime.strptime(date_from, "%Y-%m-%d").date()
        dt_to = datetime.strptime(date_to, "%Y-%m-%d").date()
    except Exception:
        return {"ok": False, "error": "invalid_date"}, 400
    if dt_to < dt_from:
        return {"ok": False, "error": "date_range_invalid"}, 400

    raw_targets = data.get("operator_targets")
    parsed_targets: list[tuple[str, float]] = []
    if isinstance(raw_targets, list):
        seen_ops = set()
        for item in raw_targets:
            if not isinstance(item, dict):
                return {"ok": False, "error": "invalid_operator_targets"}, 400
            operator_id = (item.get("operator_id") or "").strip()
            if not operator_id or operator_id in seen_ops:
                continue
            try:
                target_amount = float(item.get("target_amount") or 0)
            except Exception:
                return {"ok": False, "error": "invalid_operator_target_amount"}, 400
            if target_amount < 0:
                return {"ok": False, "error": "invalid_operator_target_amount"}, 400
            op_exists = get_active_operator_by_id(operator_id)
            if not op_exists:
                return {"ok": False, "error": "operator_not_found"}, 404
            seen_ops.add(operator_id)
            if target_amount > 0:
                parsed_targets.append((operator_id, round(target_amount, 2)))
        goal_amount = round(sum(v for _, v in parsed_targets), 2)
    else:
        try:
            goal_amount = float(data.get("goal_amount") or 0)
        except Exception:
            return {"ok": False, "error": "invalid_goal_amount"}, 400
    if goal_amount <= 0:
        return {"ok": False, "error": "goal_amount_must_be_positive"}, 400

    row = upsert_team_goal_settings(goal_amount, date_from, date_to, user_id)
    if isinstance(raw_targets, list):
        clear_team_goal_operator_targets()
        for operator_id, target_amount in parsed_targets:
            upsert_team_goal_operator_target(operator_id, target_amount, user_id)
    targets = get_active_operator_targets()
    return {"ok": True, "team_goal": row, "operator_targets": targets}, 200


def get_team_goal_history_payload():
    rows = get_team_goal_history_rows(limit=100)
    return {"ok": True, "items": rows}, 200


def get_kpi_goals_payload(is_admin: bool, operator_id: str | None):
    goal = get_team_goal_settings_row()
    if goal:
        date_from = str(goal.get("date_from"))
        date_to = str(goal.get("date_to"))
    else:
        now_dt = datetime.now(timezone.utc)
        date_from = now_dt.strftime("%Y-%m-01")
        next_month = datetime(
            now_dt.year + (1 if now_dt.month == 12 else 0),
            1 if now_dt.month == 12 else now_dt.month + 1,
            1,
            tzinfo=timezone.utc,
        )
        date_to = (next_month.date() - timedelta(days=1)).strftime("%Y-%m-%d")

    if not is_admin and not operator_id:
        return {"ok": False, "error": "not an operator"}, 403

    rows = get_kpi_goals_rows(date_from, date_to, None if is_admin else operator_id)
    return {"ok": True, "period": {"date_from": date_from, "date_to": date_to}, "goals": rows}, 200


def save_kpi_goals_payload(data: dict, user_id: str, to_str_fn):
    operator_id = (data.get("operator_id") or "").strip()
    if not operator_id and data.get("telegram_id"):
        resolved = get_operator_id_by_telegram(int(data.get("telegram_id")))
        operator_id = to_str_fn(resolved) if resolved else ""
    if not operator_id:
        return {"ok": False, "error": "operator_id_required"}, 400

    op_exists = get_active_operator_by_id(operator_id)
    if not op_exists:
        return {"ok": False, "error": "operator_not_found"}, 404

    goals = data.get("goals") or {}
    if not isinstance(goals, dict):
        return {"ok": False, "error": "invalid_goals"}, 400

    saved = []
    for subtype, raw_target in goals.items():
        subtype = (str(subtype or "")).strip()
        if not subtype:
            continue
        try:
            target = int(raw_target or 0)
        except Exception:
            return {"ok": False, "error": "invalid_target_count"}, 400
        if target < 0:
            return {"ok": False, "error": "invalid_target_count"}, 400
        if target == 0:
            delete_kpi_goal(operator_id, subtype)
            continue
        row = upsert_kpi_goal(operator_id, subtype, target, user_id)
        if row:
            saved.append(row)
    return {"ok": True, "goals": saved}, 200


def upsert_agency_goal_payload(data: dict, user_id: str, ensure_agency_goal_row_fn):
    try:
        goal_amount = round(float(data.get("goal_amount") or 0), 2)
    except Exception:
        return {"ok": False, "error": "invalid_goal_amount"}, 400
    if goal_amount < 0:
        return {"ok": False, "error": "invalid_goal_amount"}, 400
    date_from = (data.get("date_from") or "").strip()
    date_to = (data.get("date_to") or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return {"ok": False, "error": "invalid_date_from"}, 400
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return {"ok": False, "error": "invalid_date_to"}, 400
    try:
        dt_from = datetime.strptime(date_from, "%Y-%m-%d").date()
        dt_to = datetime.strptime(date_to, "%Y-%m-%d").date()
    except Exception:
        return {"ok": False, "error": "invalid_date"}, 400
    if dt_to < dt_from:
        return {"ok": False, "error": "date_range_invalid"}, 400
    ensure_agency_goal_row_fn()
    existing = get_agency_goal_row() or {}
    if "photo_url" in data:
        photo_url = str(data.get("photo_url") or "").strip()[:400000]
    else:
        photo_url = str(existing.get("photo_url") or "")
    row = upsert_agency_goal_settings(goal_amount, date_from, date_to, user_id, photo_url)
    return {"ok": True, "agency_goal": _build_agency_goal_progress(row), "can_edit": True}, 200


def fix_agency_goal_payload(user_id: str):
    row = get_agency_goal_row() or {}
    snap = _build_agency_goal_progress(row)
    if float(snap.get("goal_amount") or 0) <= 0:
        return {"ok": False, "error": "no_goal_set"}, 400
    reached = bool(snap.get("reached"))
    expired = bool(snap.get("expired"))
    if not (reached or expired):
        return {"ok": False, "error": "goal_not_reached_and_not_expired", "snapshot": snap}, 400
    hist = insert_agency_goal_history(
        goal_amount=snap["goal_amount"],
        date_from=snap["date_from"],
        date_to=snap["date_to"],
        total=snap.get("month_total") or snap["total"],
        pct=(
            int(round((snap.get("month_total") or snap["total"]) / snap["goal_amount"] * 100))
            if snap["goal_amount"] > 0
            else 0
        ),
        standard_amount=snap.get("standard_amount") or 0,
        alt_amount=snap.get("alt_amount") or 0,
        kpi_count=snap.get("kpi_count") or 0,
        user_id=user_id,
    )
    reset_agency_goal_amount(user_id)
    return {
        "ok": True,
        "history": hist,
        "snapshot": snap,
        "reached": reached,
        "expired": expired,
        "cleared": True,
    }, 200


def fix_team_goal_payload(user_id: str, build_snapshot_fn, persist_snapshot_fn):
    snap = build_snapshot_fn()
    if not snap:
        return {"ok": False, "error": "no_goal_set"}, 400
    try:
        dt_to = datetime.strptime(str(snap["date_to"]), "%Y-%m-%d").date()
    except Exception:
        return {"ok": False, "error": "invalid_goal_dates"}, 500
    now_d = datetime.now(timezone.utc).date()
    reached = snap["team_total"] >= snap["goal_amount"] and snap["goal_amount"] > 0
    expired = now_d > dt_to
    if not (reached or expired):
        return {"ok": False, "error": "goal_not_reached_and_not_expired", "snapshot": snap}, 400
    row = persist_snapshot_fn(snap, user_id)
    clear_current_team_goal()
    return {
        "ok": True,
        "history": row,
        "snapshot": snap,
        "reached": reached,
        "expired": expired,
        "cleared": True,
    }, 200


def ensure_agency_goal_row():
    pg_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_agency_goal_settings (
               id smallint PRIMARY KEY CHECK (id = 1),
               goal_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (goal_amount >= 0),
               date_from date NOT NULL DEFAULT date_trunc('month', now())::date,
               date_to date NOT NULL DEFAULT (date_trunc('month', now()) + interval '1 month - 1 day')::date,
               photo_url text NOT NULL DEFAULT '',
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    pg_exec("ALTER TABLE miniapp_agency_goal_settings ADD COLUMN IF NOT EXISTS photo_url text NOT NULL DEFAULT ''")
    pg_exec(
        """INSERT INTO miniapp_agency_goal_settings (id, goal_amount, date_from, date_to)
           VALUES (
             1,
             0,
             date_trunc('month', now())::date,
             (date_trunc('month', now()) + interval '1 month - 1 day')::date
           )
           ON CONFLICT (id) DO NOTHING"""
    )
    return get_agency_goal_row()


def build_team_goal_snapshot() -> dict:
    goal = pg_one(
        """SELECT goal_amount, date_from, date_to, created_at
           FROM miniapp_team_goal_settings
           WHERE id=1"""
    ) or {}
    if not goal:
        return {}
    try:
        dt_from = datetime.strptime(str(goal["date_from"]), "%Y-%m-%d").date()
        dt_to = datetime.strptime(str(goal["date_to"]), "%Y-%m-%d").date()
    except Exception:
        return {}
    goal_amount = float(goal.get("goal_amount") or 0)
    start_ts, end_ts = inclusive_date_range_bounds(str(dt_from), str(dt_to))
    range_clause = occurred_at_range_clause("ie.occurred_at")
    bare_range_clause = occurred_at_range_clause("occurred_at")
    team_total_row = pg_one(
        f"""SELECT COALESCE(SUM(amount),0) AS total
           FROM income_entries ie
           JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=ie.operator_id
            AND t.goal_id=1
            AND t.target_amount > 0
           WHERE ie.status='approved'
             AND {range_clause}""",
        (start_ts, end_ts),
    )
    team_total = float((team_total_row or {}).get("total") or 0)
    team_pct = int(round((team_total / goal_amount) * 100)) if goal_amount > 0 else 0

    now_d = datetime.now(timezone.utc).date()
    days_total = (dt_to - dt_from).days + 1
    used_to = min(now_d, dt_to)
    days_used = max(0, (used_to - dt_from).days + 1) if used_to >= dt_from else 0
    days_ahead = max(0, (dt_to - now_d).days) if team_total >= goal_amount and now_d <= dt_to else 0

    op_rows = pg_fetch(
        f"""SELECT o.id AS operator_id,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id,
                  COALESCE(t.target_amount, 0) AS target_amount,
                  COALESCE(ie.total, 0) AS total,
                  COALESCE(ie.max_day, 0) AS max_day,
                  COALESCE(ie.max_day_date, '') AS max_day_date
           FROM operators o
           JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=o.id AND t.goal_id=1
           LEFT JOIN (
             SELECT operator_id,
                    SUM(daily) AS total,
                    MAX(daily) AS max_day,
                    (ARRAY_AGG(d ORDER BY daily DESC))[1]::text AS max_day_date
             FROM (
               SELECT operator_id, occurred_at::date AS d, SUM(amount) AS daily
               FROM income_entries
               WHERE status='approved'
                 AND {bare_range_clause}
               GROUP BY operator_id, occurred_at::date
             ) per_day
             GROUP BY operator_id
           ) ie ON ie.operator_id=o.id
           WHERE o.is_active=true
           ORDER BY total DESC, operator_name ASC""",
        (start_ts, end_ts),
    )
    operators = []
    for r in op_rows:
        target = float(r.get("target_amount") or 0)
        total = float(r.get("total") or 0)
        if target > 0:
            pct = int(round((total / target) * 100))
            if total >= target * 1.0001:
                status = "overperformed"
            elif total >= target:
                status = "completed"
            else:
                status = "underperformed"
        else:
            pct = 0
            status = "no_target"
        operators.append(
            {
                "operator_id": str(r.get("operator_id") or ""),
                "name": r.get("operator_name") or "Оператор",
                "telegram_id": int(r.get("telegram_id") or 0),
                "target": round(target, 2),
                "total": round(total, 2),
                "pct": pct,
                "max_day": round(float(r.get("max_day") or 0), 2),
                "max_day_date": str(r.get("max_day_date") or ""),
                "status": status,
            }
        )
    return {
        "goal_amount": round(goal_amount, 2),
        "date_from": str(dt_from),
        "date_to": str(dt_to),
        "team_total": round(team_total, 2),
        "team_pct": team_pct,
        "days_total": days_total,
        "days_used": days_used,
        "days_ahead": days_ahead,
        "operators": operators,
    }


def persist_team_goal_snapshot(snap: dict, fixed_by_user_id) -> dict:
    existing = pg_one(
        """SELECT * FROM miniapp_team_goal_history
           WHERE date_from=%s::date AND date_to=%s::date AND goal_amount=%s
           ORDER BY fixed_at DESC LIMIT 1""",
        (snap["date_from"], snap["date_to"], snap["goal_amount"]),
    )
    if existing:
        return existing
    return pg_exec(
        """INSERT INTO miniapp_team_goal_history
           (goal_amount, date_from, date_to, team_total, team_pct,
            days_total, days_used, days_ahead, operators_json,
            fixed_by_user_id, fixed_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, now())
           RETURNING *""",
        (
            snap["goal_amount"],
            snap["date_from"],
            snap["date_to"],
            snap["team_total"],
            snap["team_pct"],
            snap["days_total"],
            snap["days_used"],
            snap["days_ahead"],
            json.dumps(snap["operators"]),
            fixed_by_user_id,
        ),
    )


def maybe_auto_fix_expired_goal():
    try:
        snap = build_team_goal_snapshot()
        if not snap:
            return
        try:
            dt_to = datetime.strptime(str(snap["date_to"]), "%Y-%m-%d").date()
        except Exception:
            return
        if datetime.now(timezone.utc).date() <= dt_to:
            return
        existing = pg_one(
            """SELECT id FROM miniapp_team_goal_history
               WHERE date_from=%s::date AND date_to=%s::date AND goal_amount=%s
               LIMIT 1""",
            (snap["date_from"], snap["date_to"], snap["goal_amount"]),
        )
        if existing:
            return
        persist_team_goal_snapshot(snap, None)
    except Exception:
        pass
