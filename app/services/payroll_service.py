"""Payroll service payloads."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
import logging
import os
from uuid import uuid4
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)

from app.db.pg import pg_conn, pg_exec, pg_fetch, pg_one
from app.repositories import payroll_repo, teams_repo


PAYROLL_TIMEZONE = os.getenv("PAYROLL_TIMEZONE", "Europe/Kyiv")


def payroll_timezone():
    try:
        return ZoneInfo(PAYROLL_TIMEZONE)
    except Exception:
        return timezone(timedelta(hours=3))


def payroll_now(dt: datetime | None = None) -> datetime:
    payroll_tz = payroll_timezone()
    now = dt or datetime.now(payroll_tz)
    if now.tzinfo is None:
        now = now.replace(tzinfo=payroll_tz)
    return now.astimezone(payroll_tz)


def parse_payroll_datetime(raw_dt: str) -> datetime | None:
    if not (raw_dt or "").strip():
        return None
    try:
        parsed = datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
    except Exception:
        return None
    payroll_tz = payroll_timezone()
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=payroll_tz)
    return parsed.astimezone(payroll_tz)


def late_income_month_bounds(now: datetime | None = None) -> dict:
    """Calendar month window for late-income factual datetime (payroll TZ)."""
    current_now = payroll_now(now)
    payroll_tz = payroll_timezone()
    month_start = datetime(current_now.year, current_now.month, 1, 0, 0, 0, tzinfo=payroll_tz)
    month_end = current_now
    month_label = current_now.strftime("%m.%Y")
    return {
        "from": month_start.astimezone(timezone.utc),
        "to": month_end.astimezone(timezone.utc),
        "month_label": month_label,
        "timezone": PAYROLL_TIMEZONE,
        "min_date": month_start.date().isoformat(),
        "max_date": month_end.date().isoformat(),
        "max_time": month_end.strftime("%H:%M"),
        "now": current_now.isoformat(),
    }


def late_income_bounds_payload() -> tuple[dict, int]:
    bounds = late_income_month_bounds()
    return {
        "ok": True,
        "min_date": "",
        "max_date": bounds["max_date"],
        "max_time": bounds["max_time"],
        "month_label": "",
        "timezone": bounds["timezone"],
        "now": bounds["now"],
    }, 200


def validate_late_income_occurred_at(raw_late_dt: str, now: datetime | None = None) -> tuple[datetime | None, str | None, dict]:
    parsed = parse_payroll_datetime(raw_late_dt)
    if parsed is None:
        return None, "invalid_late_income_datetime", {}

    current_now = payroll_now(now)
    parsed_utc = parsed.astimezone(timezone.utc)
    now_utc = current_now.astimezone(timezone.utc)
    if parsed_utc > now_utc:
        return None, "late_income_datetime_in_future", {
            "now": current_now.isoformat(),
        }

    return parsed_utc, None, {
        "timezone": PAYROLL_TIMEZONE,
        "now": current_now.isoformat(),
    }


def reconcile_operator_payroll_after_income(operator_id: str | None) -> None:
    """Refresh pending payouts and create adjustments after approved income changes."""
    op_id = str(operator_id or "").strip()
    if not op_id:
        return
    try:
        materialize_operator_payroll_periods(op_id)
        sync_operator_period_adjustments(op_id)
    except Exception:
        logger.exception("payroll reconcile failed for operator %s", op_id)


def reconcile_model_payroll_after_income(model_id: str | None) -> None:
    """Refresh pending model payouts and sync adjustments after approved income changes."""
    mid = str(model_id or "").strip()
    if not mid:
        return
    try:
        materialize_model_payroll_periods(mid)
        sync_model_period_adjustments(mid)
    except Exception:
        logger.exception("payroll reconcile failed for model %s", mid)


def reconcile_payroll_after_income_change(
    *,
    operator_ids: list[str] | set[str] | None = None,
    model_ids: list[str] | set[str] | None = None,
) -> None:
    seen_ops: set[str] = set()
    for op_id in operator_ids or ():
        key = str(op_id or "").strip()
        if not key or key in seen_ops:
            continue
        seen_ops.add(key)
        reconcile_operator_payroll_after_income(key)

    seen_models: set[str] = set()
    for mid in model_ids or ():
        key = str(mid or "").strip()
        if not key or key in seen_models:
            continue
        seen_models.add(key)
        reconcile_model_payroll_after_income(key)


def ensure_payroll_schema():
    return


DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT = payroll_repo.DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT
DEFAULT_MODEL_PAYOUT_PERCENT = payroll_repo.DEFAULT_MODEL_PAYOUT_PERCENT


def seed_operator_payroll_defaults(operator_id: str, user_id: str | None = None):
    """Assign default operator payout percents for all active models."""
    if not (operator_id or "").strip():
        return
    ensure_payroll_schema()
    payroll_repo.seed_operator_model_payout_defaults(
        str(operator_id),
        DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT,
        user_id,
    )


def seed_model_payroll_defaults(model_id: str, user_id: str | None = None):
    """Assign default model payout percent and operator percents for a new model."""
    if not (model_id or "").strip():
        return
    ensure_payroll_schema()
    payroll_repo.seed_model_payout_default(model_id, DEFAULT_MODEL_PAYOUT_PERCENT, user_id)
    payroll_repo.seed_operator_model_payout_defaults_for_model(
        model_id,
        DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT,
        user_id,
    )


def _month_last_day(year: int, month: int) -> int:
    if month == 12:
        nxt = date(year + 1, 1, 1)
    else:
        nxt = date(year, month + 1, 1)
    return (nxt - timedelta(days=1)).day


def payroll_period_for(dt: datetime | None = None) -> dict:
    payroll_tz = payroll_timezone()
    now = payroll_now(dt)
    if now.day <= 15:
        start = datetime(now.year, now.month, 1, 0, 0, 0, tzinfo=payroll_tz)
        end = datetime(now.year, now.month, 15, 23, 59, 59, tzinfo=payroll_tz)
        label = f"1-15 {now.strftime('%m.%Y')}"
        period_no = 1
    else:
        last_day = _month_last_day(now.year, now.month)
        start = datetime(now.year, now.month, 16, 0, 0, 0, tzinfo=payroll_tz)
        end = datetime(now.year, now.month, last_day, 23, 59, 59, tzinfo=payroll_tz)
        label = f"16-{last_day} {now.strftime('%m.%Y')}"
        period_no = 2
    return {
        "from": start.astimezone(timezone.utc),
        "to": end.astimezone(timezone.utc),
        "label": label,
        "period_no": period_no,
    }


def previous_payroll_periods(now: datetime | None = None, count: int = 6) -> list[dict]:
    cur = payroll_period_for(now)
    cursor = cur["from"] - timedelta(seconds=1)
    out = []
    for _ in range(count):
        p = payroll_period_for(cursor)
        out.append(p)
        cursor = p["from"] - timedelta(seconds=1)
    return list(reversed(out))


def _dedupe_payroll_periods(periods: list[dict]) -> list[dict]:
    out = []
    seen = set()
    for period in periods:
        if not period:
            continue
        key = (period.get("from"), period.get("to"))
        if key in seen:
            continue
        seen.add(key)
        out.append(period)
    return sorted(out, key=lambda p: p.get("from") or datetime.min.replace(tzinfo=timezone.utc))


def _payroll_now_utc() -> datetime:
    return payroll_now().astimezone(timezone.utc)


def _payroll_calc_bounds(period: dict) -> tuple[datetime, datetime]:
    start = period.get("from")
    end = period.get("to")
    now_utc = _payroll_now_utc()
    if end and end > now_utc:
        end = now_utc
    return start, end


def operator_income_payroll_periods(operator_id: str, *, fallback_count: int = 6) -> list[dict]:
    periods = previous_payroll_periods(count=fallback_count) + [payroll_period_for()]
    op_id = str(operator_id or "").strip()
    if not op_id:
        return _dedupe_payroll_periods(periods)
    rows = pg_fetch(
        """SELECT DISTINCT occurred_at
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at <= %s""",
        (op_id, _payroll_now_utc()),
    )
    for row in rows:
        occurred = row.get("occurred_at")
        if occurred:
            periods.append(payroll_period_for(occurred))
    return _dedupe_payroll_periods(periods)


def model_income_payroll_periods(model_id: str, *, fallback_count: int = 6) -> list[dict]:
    periods = previous_payroll_periods(count=fallback_count) + [payroll_period_for()]
    mid = str(model_id or "").strip()
    if not mid:
        return _dedupe_payroll_periods(periods)
    rows = pg_fetch(
        """SELECT DISTINCT occurred_at
           FROM income_entries
           WHERE model_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at <= %s""",
        (mid, _payroll_now_utc()),
    )
    for row in rows:
        occurred = row.get("occurred_at")
        if occurred:
            periods.append(payroll_period_for(occurred))
    return _dedupe_payroll_periods(periods)


def _payload_dict(raw) -> dict:
    if raw is None:
        return {}
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def payout_status(row: dict | None) -> str:
    if not row:
        return ""
    payload = _payload_dict(row.get("payload_json"))
    status = (payload.get("status") or "").strip()
    if status:
        return status
    return "paid" if row.get("created_by_user_id") else "pending"


def _payroll_period_payload(period: dict, status: str = "pending", extra: dict | None = None) -> dict:
    payload = {
        "period_kind": "semimonthly",
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "status": status,
    }
    if extra:
        payload.update(extra)
    return payload



def _calc_income_snapshot(calc: dict) -> dict:
    return {
        "period_standard_earned": float(calc.get("period_standard_earned") or 0),
        "period_alt_earned": float(calc.get("period_alt_earned") or 0),
    }


def _payout_income_metrics(row: dict, kind: str) -> dict:
    payload = _payload_dict(row.get("payload_json"))
    if payload.get("period_standard_earned") is not None or payload.get("period_alt_earned") is not None:
        return {
            "period_standard_earned": float(payload.get("period_standard_earned") or 0),
            "period_alt_earned": float(payload.get("period_alt_earned") or 0),
        }
    period = {
        "from": row.get("period_from"),
        "to": row.get("period_to"),
        "label": payload.get("period_label") or "",
        "period_no": payload.get("period_no") or 0,
    }
    if kind == "models":
        calc = model_period_calc(str(row.get("model_id") or ""), period)
    else:
        calc = operator_period_calc(str(row.get("operator_id") or ""), period)
    return _calc_income_snapshot(calc)


def _merge_income_snapshot(payload: dict, calc: dict) -> dict:
    out = dict(payload or {})
    out.update(_calc_income_snapshot(calc))
    return out

def _money_round(value) -> float:
    return float(Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def operator_goal_state(operator_id: str, conn=None) -> dict:
    """Team-scoped goal state for the operator's primary team."""
    return teams_repo.get_operator_active_goal_state(operator_id)


def _payout_base_amount(row: dict) -> float:
    base = float(row.get("base_amount") or 0)
    bonus = float(row.get("bonus_amount") or 0)
    total = float(row.get("total_amount") or 0)
    if base > 0:
        return _money_round(base)
    if total > 0:
        return _money_round(max(0, total - bonus))
    return 0.0



def _operator_period_calc_for_row(row: dict, op: dict | None = None) -> dict | None:
    operator_id = str(row.get("operator_id") or "").strip()
    if not operator_id:
        return None
    payload = _payload_dict(row.get("payload_json"))
    period = {
        "from": row.get("period_from"),
        "to": row.get("period_to"),
        "label": payload.get("period_label") or "",
        "period_no": payload.get("period_no") or 0,
    }
    return operator_period_calc(operator_id, period, op)


def _operator_payout_salary_base(row: dict, op: dict | None = None, calc: dict | None = None) -> float:
    """Operator payroll base (model % accrual), not gross deposited revenue."""
    operator_id = str(row.get("operator_id") or "").strip()
    if not operator_id:
        return _payout_base_amount(row)
    calc = calc if calc is not None else _operator_period_calc_for_row(row, op)
    if not calc:
        return _payout_base_amount(row)
    live_base = _money_round(float(calc.get("base_amount") or 0))
    if live_base > 0:
        return live_base
    return _payout_base_amount(row)


def _operator_payout_revenue_amount(row: dict, op: dict | None = None, calc: dict | None = None) -> float:
    """Approved deposited revenue for the payout period."""
    operator_id = str(row.get("operator_id") or "").strip()
    if not operator_id:
        return _money_round(float(row.get("revenue_amount") or 0))
    calc = calc if calc is not None else _operator_period_calc_for_row(row, op)
    if not calc:
        return _money_round(float(row.get("revenue_amount") or 0))
    live_revenue = _money_round(float(calc.get("revenue_amount") or 0))
    if live_revenue > 0:
        return live_revenue
    return _money_round(float(row.get("revenue_amount") or 0))


def _operator_payout_bonus_amount(revenue_amount: float, row: dict, payload: dict) -> float:
    bonus = _money_round(row.get("bonus_amount") or 0)
    mode = (payload.get("bonus_mode") or "").strip().lower()
    if mode != "percent":
        return bonus
    try:
        bonus_value = float(payload.get("bonus_value") or 0)
    except Exception:
        return bonus
    if bonus_value <= 0 or revenue_amount <= 0:
        return bonus
    return _money_round(revenue_amount * bonus_value)

def _decorate_payout_row(row: dict, *, for_operator: bool = False, op: dict | None = None, calc: dict | None = None) -> dict:
    if not row:
        return row
    payload = _payload_dict(row.get("payload_json"))
    if row.get("operator_id"):
        if calc is None:
            calc = _operator_period_calc_for_row(row, op)
        base = _operator_payout_salary_base(row, op, calc=calc)
        revenue = _operator_payout_revenue_amount(row, op, calc=calc)
    else:
        base = _payout_base_amount(row)
        revenue = _money_round(row.get("revenue_amount") or 0)
    bonus = _operator_payout_bonus_amount(revenue, row, payload)
    row = dict(row)
    period_kind = (payload.get("period_kind") or "semimonthly").strip()
    row["is_early"] = period_kind == "semimonthly" and bool(payload.get("early_payout"))
    row["early_batch_id"] = str(payload.get("early_batch_id") or "").strip() or None
    row["base_amount"] = base
    row["revenue_amount"] = revenue
    row["bonus_amount"] = bonus
    row["total_amount"] = _money_round(base + bonus)
    if row.get("operator_id") and not for_operator:
        # Spec items 4 + 24: manual bonuses, commission and deductions. With commission 0% and no extras
        # (the defaults) total_amount stays base + bonus. The operator's own view stays as before (bonuses
        # are hidden there); the person gets the full calculation in the "Отправить расчёт" message.
        from app.services.payout_extras_service import calc_payout

        extra = calc_payout(base, bonus, payload, operator_id=str(row.get("operator_id")),
                            period=(row.get("period_from"), row.get("period_to")))
        row.update({k: v for k, v in extra.items() if k != "salary_amount"})
        row["total_amount"] = extra["payable_amount"]
    row["operator_visible_amount"] = base
    row["display_amount"] = base if for_operator else row["total_amount"]
    row["has_bonus"] = bonus > 0
    if for_operator:
        row.pop("bonus_amount", None)
        row.pop("bonus_percent", None)
        payload = _payload_dict(row.get("payload_json"))
        if isinstance(payload, dict):
            slim = dict(payload)
            for key in ("bonus_mode", "bonus_value", "bonus_assigned_at", "bonus_assigned_by",
                        "extras", "commission_pct", "no_commission", "commission_amount", "deductions_amount",
                        "manual_bonus_amount", "accrued_amount", "payable_amount"):
                slim.pop(key, None)
            row["payload_json"] = slim
    return row


def operator_period_calc(operator_id: str, period: dict, op: dict | None = None) -> dict:
    if op is None:
        op = pg_one(
            """SELECT o.*, u.telegram_id, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
               FROM operators o
               LEFT JOIN app_users u ON u.id=o.user_id
               WHERE o.id=%s""",
            (operator_id,),
        )
    if not op:
        return {}
    calc_from, calc_to = _payroll_calc_bounds(period)
    row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS revenue
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s""",
        (operator_id, calc_from, calc_to),
    )
    revenue = float((row or {}).get("revenue") or 0)
    period_types = pg_one(
        """SELECT COALESCE(SUM(CASE WHEN entry_type='standard' THEN amount ELSE 0 END), 0) AS standard_earned,
                  COALESCE(SUM(CASE WHEN entry_type='alt' THEN amount ELSE 0 END), 0) AS alt_earned,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND occurred_at BETWEEN %s AND %s""",
        (operator_id, calc_from, calc_to),
    )
    alltime_types = pg_one(
        """SELECT COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END), 0) AS total_earned,
                  COALESCE(SUM(CASE WHEN entry_type='standard' THEN amount ELSE 0 END), 0) AS standard_earned,
                  COALESCE(SUM(CASE WHEN entry_type='alt' THEN amount ELSE 0 END), 0) AS alt_earned,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE operator_id=%s AND status='approved'""",
        (operator_id,),
    )
    goal_state = operator_goal_state(operator_id)
    pct_by_model: dict[str, float] = {}
    for setting in payroll_repo.list_operator_model_payout_settings(operator_id) or []:
        model_id = str(setting.get("model_id") or "").strip()
        pct_val = float(setting.get("payout_percent") or 0)
        if model_id and pct_val > 0:
            pct_by_model[model_id] = pct_val
    model_rows = payroll_repo.list_operator_revenue_by_model(operator_id, calc_from, calc_to)
    model_payout_details = []
    payout_total = 0.0
    for model_row in model_rows:
        model_id = str(model_row.get("model_id") or "").strip()
        if not model_id:
            continue
        model_revenue = float(model_row.get("revenue") or 0)
        if model_revenue <= 0:
            continue
        raw_pct = pct_by_model.get(model_id)
        if raw_pct is None and model_row.get("payout_percent") is not None:
            raw_pct = float(model_row.get("payout_percent") or 0)
        if raw_pct is None or raw_pct <= 0:
            continue
        pct = float(raw_pct)
        amount = model_revenue * pct
        payout_total += amount
        model_payout_details.append(
            {
                "model_id": model_id,
                "revenue_amount": model_revenue,
                "payout_percent": pct,
                "payout_amount": _money_round(amount),
                "has_override": model_id in pct_by_model,
            }
        )
    total_amount = _money_round(payout_total)
    goal_amount = float(goal_state.get("target_amount") or 0)
    goal_period_total = float(goal_state.get("period_total") or 0)
    goal_reached = goal_amount > 0 and goal_period_total >= goal_amount
    return {
        "operator_id": str(operator_id),
        "operator_name": op.get("operator_name") or "Оператор",
        "telegram_id": int(op.get("telegram_id") or 0),
        "period_from": period["from"],
        "period_to": period["to"],
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "revenue_amount": revenue,
        "period_standard_earned": float((period_types or {}).get("standard_earned") or 0),
        "period_alt_earned": float((period_types or {}).get("alt_earned") or 0),
        "period_kpi_count": int((period_types or {}).get("kpi_count") or 0),
        "alltime_earned": float((alltime_types or {}).get("total_earned") or 0),
        "alltime_standard_earned": float((alltime_types or {}).get("standard_earned") or 0),
        "alltime_alt_earned": float((alltime_types or {}).get("alt_earned") or 0),
        "alltime_kpi_count": int((alltime_types or {}).get("kpi_count") or 0),
        "base_percent": 0,
        "bonus_percent": 0,
        "base_amount": total_amount,
        "model_payout_details": model_payout_details,
        "bonus_amount": 0,
        "total_amount": total_amount,
        "operator_visible_amount": total_amount,
        "goal_amount": goal_amount,
        "goal_period_total": goal_period_total,
        "goal_reached": goal_reached,
    }


def model_period_calc(model_id: str, period: dict, model: dict | None = None) -> dict:
    if model is None:
        model = pg_one("SELECT * FROM models WHERE id=%s AND is_active=true", (model_id,))
    if not model:
        return {}
    calc_from, calc_to = _payroll_calc_bounds(period)
    setting = pg_one(
        "SELECT payout_percent FROM miniapp_model_payout_settings WHERE model_id=%s",
        (model_id,),
    )
    pct = float((setting or {}).get("payout_percent") or 0)
    row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS revenue
           FROM income_entries
           WHERE model_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s""",
        (model_id, calc_from, calc_to),
    )
    revenue = float((row or {}).get("revenue") or 0)
    period_types = pg_one(
        """SELECT COALESCE(SUM(CASE WHEN entry_type='standard' THEN amount ELSE 0 END), 0) AS standard_earned,
                  COALESCE(SUM(CASE WHEN entry_type='alt' THEN amount ELSE 0 END), 0) AS alt_earned,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE model_id=%s
             AND status='approved'
             AND occurred_at BETWEEN %s AND %s""",
        (model_id, calc_from, calc_to),
    )
    return {
        "model_id": str(model_id),
        "model_name": model.get("name") or "Модель",
        "period_from": period["from"],
        "period_to": period["to"],
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "revenue_amount": revenue,
        "period_standard_earned": float((period_types or {}).get("standard_earned") or 0),
        "period_alt_earned": float((period_types or {}).get("alt_earned") or 0),
        "period_kpi_count": int((period_types or {}).get("kpi_count") or 0),
        "payout_percent": pct,
        "total_amount": _money_round(revenue * pct),
    }


def _is_same_payroll_period(left: dict, right: dict) -> bool:
    return bool(left and right and left.get("from") == right.get("from") and left.get("to") == right.get("to"))


def _delete_autogenerated_current_payouts(kind: str, entity_id: str | None = None) -> None:
    """Remove pending current-period rows created by automatic materialization.

    Current period accruals should stay live until an admin explicitly fixes them
    via early/current payout materialization. Early payouts keep early_payout=true.
    """
    period = payroll_period_for()
    if kind == "operators":
        entity_sql = "AND (%s IS NULL OR operator_id=%s)"
        params = (period["from"], period["to"], entity_id, entity_id)
        pg_exec(
            f"""DELETE FROM miniapp_operator_payouts
               WHERE period_from=%s
                 AND period_to=%s
                 AND COALESCE(payload_json->>'status', 'pending')='pending'
                 AND COALESCE(payload_json->>'period_kind', 'semimonthly')='semimonthly'
                 AND COALESCE(payload_json->>'early_payout', 'false') <> 'true'
                 {entity_sql}""",
            params,
        )
        return

    if kind == "models":
        entity_sql = "AND (%s IS NULL OR model_id=%s)"
        params = (period["from"], period["to"], entity_id, entity_id)
        pg_exec(
            f"""DELETE FROM miniapp_model_payouts
               WHERE period_from=%s
                 AND period_to=%s
                 AND COALESCE(payload_json->>'status', 'pending')='pending'
                 AND COALESCE(payload_json->>'period_kind', 'semimonthly')='semimonthly'
                 AND COALESCE(payload_json->>'early_payout', 'false') <> 'true'
                 {entity_sql}""",
            params,
        )


def materialize_operator_payroll_periods(operator_id: str | None = None):
    _delete_autogenerated_current_payouts("operators", operator_id)
    periods = operator_income_payroll_periods(operator_id) if operator_id else previous_payroll_periods()
    current_period = payroll_period_for()
    params = []
    where_sql = "WHERE o.is_active=true"
    if operator_id:
        where_sql = "WHERE o.id=%s"
        params.append(operator_id)
    ops = pg_fetch(
        f"""SELECT o.*, u.telegram_id, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
            FROM operators o
            LEFT JOIN app_users u ON u.id=o.user_id
            {where_sql}""",
        tuple(params),
    )
    for op in ops:
        for period in periods:
            if _is_same_payroll_period(period, current_period):
                continue
            existing = pg_one(
                """SELECT id FROM miniapp_operator_payouts
                   WHERE operator_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly'
                   LIMIT 1""",
                (str(op["id"]), period["from"], period["to"]),
            )
            if existing:
                continue
            calc = operator_period_calc(str(op["id"]), period, op)
            if float(calc.get("total_amount") or 0) <= 0:
                continue
            pg_exec(
                """INSERT INTO miniapp_operator_payouts
                   (id, operator_id, period_from, period_to, revenue_amount,
                    base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
                    goal_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
                   ON CONFLICT DO NOTHING""",
                (
                    str(uuid4()),
                    str(op["id"]),
                    period["from"],
                    period["to"],
                    calc.get("revenue_amount") or 0,
                    0,
                    0,
                    calc.get("base_amount") or 0,
                    0,
                    calc.get("total_amount") or 0,
                    calc.get("goal_amount") or 0,
                    json.dumps(_payroll_period_payload(period, "pending", {"payroll_logic": "operator_model_percent", **_calc_income_snapshot(calc)})),
                ),
            )


def materialize_model_payroll_periods(model_id: str | None = None):
    _delete_autogenerated_current_payouts("models", model_id)
    periods = model_income_payroll_periods(model_id) if model_id else previous_payroll_periods()
    current_period = payroll_period_for()
    params = []
    model_filter = ""
    if model_id:
        model_filter = "AND id=%s"
        params.append(model_id)
    models = pg_fetch(
        f"SELECT * FROM models WHERE is_active=true {model_filter}",
        tuple(params),
    )
    for model in models:
        for period in periods:
            if _is_same_payroll_period(period, current_period):
                continue
            existing = pg_one(
                """SELECT id FROM miniapp_model_payouts
                   WHERE model_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly'
                   LIMIT 1""",
                (str(model["id"]), period["from"], period["to"]),
            )
            if existing:
                continue
            calc = model_period_calc(str(model["id"]), period, model)
            if float(calc.get("total_amount") or 0) <= 0:
                continue
            pg_exec(
                """INSERT INTO miniapp_model_payouts
                   (id, model_id, period_from, period_to, revenue_amount,
                    payout_percent, total_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
                   ON CONFLICT DO NOTHING""",
                (
                    str(uuid4()),
                    str(model["id"]),
                    period["from"],
                    period["to"],
                    calc.get("revenue_amount") or 0,
                    calc.get("payout_percent") or 0,
                    calc.get("total_amount") or 0,
                    json.dumps(_payroll_period_payload(period, "pending", _calc_income_snapshot(calc))),
                ),
            )


def my_operator_payroll_payload(
    operator_id: str | None,
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    operator_payout_calc_fn,
):
    if not operator_id:
        return {"ok": False, "error": "operator_not_configured"}, 403
    ensure_payroll_schema_fn()
    materialize_operator_periods_fn(operator_id)
    calc = operator_payout_calc_fn(operator_id)
    rows = payroll_repo.list_operator_payout_rows(operator_id, limit=10)
    last_payout = None
    for idx, r in enumerate(rows):
        payload = r.get("payload_json") or {}
        r["status"] = (
            "paid"
            if payload.get("status") == "paid"
            else payload.get("status") or ("paid" if r.get("created_by_user_id") else "pending")
        )
        r["period_label"] = payload.get("period_label") or ""
        rows[idx] = _decorate_payout_row(r, for_operator=True)
        if not last_payout and rows[idx].get("status") == "paid":
            last_payout = rows[idx]
    calc["last_payout"] = last_payout
    calc["operator_visible_amount"] = calc.get("base_amount") or calc.get("total_amount") or 0
    return {"ok": True, "payroll": calc, "payouts": rows}, 200


def list_operator_payroll_payload(
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    list_active_operators_fn,
    to_str_fn,
    payroll_period_for_fn,
    operator_period_calc_fn,
    *,
    lightweight: bool = False,
):
    ensure_payroll_schema_fn()
    if not lightweight:
        materialize_operator_periods_fn()
    ops = list_active_operators_fn()
    result = []
    current_period = payroll_period_for_fn()
    previous_period = previous_payroll_periods(count=1)[-1]
    for op in ops:
        op_id = to_str_fn(op["id"])
        if not lightweight:
            try:
                sync_operator_period_adjustments(op_id, op)
            except Exception:
                logger.exception("operator payroll sync failed for %s", op_id)
        calc = operator_period_calc_fn(op_id, current_period, op)
        previous_calc = operator_period_calc_fn(op_id, previous_period, op)
        live_base = float(calc.get("base_amount") or calc.get("total_amount") or 0)
        # Список зарплат показывает live-базу за текущий период (как total_amount у моделей).
        calc["accrued_base_amount"] = live_base
        last = payroll_repo.get_last_operator_payout(op_id)
        pending = payroll_repo.get_operator_pending_summary(op_id)
        previous = payroll_repo.get_operator_period_payout_summary(
            op_id,
            previous_period["from"],
            previous_period["to"],
        )
        calc["last_payout"] = last
        calc["pending_payouts_count"] = int((pending or {}).get("c") or 0)
        calc["pending_payouts_total"] = float((pending or {}).get("total") or 0)
        calc["previous_period_label"] = previous_period.get("label") or ""
        calc["previous_period_total"] = float((previous or {}).get("total") or 0)
        calc["previous_period_revenue"] = float((previous_calc or {}).get("revenue_amount") or 0)
        calc["previous_period_payouts_count"] = int((previous or {}).get("c") or 0)
        calc["previous_period_pending_count"] = int((previous or {}).get("pending_c") or 0)
        calc["previous_period_pending_total"] = float((previous or {}).get("pending_total") or 0)
        calc["is_current_period"] = True
        result.append(calc)
    return {"ok": True, "operators": result}, 200


def _stored_payout_amounts(row: dict) -> dict:
    """Amounts as saved in the payout row, before display decoration (which may recompute an old period
    with today's rules). Spec item 7 history shows these: a closed period is never recalculated."""
    def num(key):
        try:
            return float(row.get(key) or 0)
        except (TypeError, ValueError):
            return 0.0
    return {
        "stored_total_amount": num("total_amount"),
        "stored_base_amount": num("base_amount"),
        "stored_bonus_amount": num("bonus_amount"),
    }


def _attach_paid_by_names(rows: list[dict]) -> None:
    """Spec item 7: "who paid" for the payroll history. Adds paid_by_name, changes nothing else."""
    ids = set()
    for r in rows:
        payload = _payload_dict(r.get("payload_json"))
        uid = payload.get("paid_by_user_id") or (r.get("created_by_user_id") if r.get("status") == "paid" else None)
        r["_paid_by_uid"] = str(uid) if uid else ""
        if uid:
            ids.add(str(uid))
    names = {}
    if ids:
        for u in pg_fetch("SELECT id::text AS id, display_name FROM app_users WHERE id::text = ANY(%s)", (list(ids),)):
            names[u["id"]] = u.get("display_name") or ""
    for r in rows:
        uid = r.pop("_paid_by_uid", "")
        r["paid_by_name"] = names.get(uid, "") if r.get("status") == "paid" else ""


def operator_payout_history_payload(operator_id: str, ensure_payroll_schema_fn, materialize_operator_periods_fn):
    ensure_payroll_schema_fn()
    materialize_operator_periods_fn(operator_id)
    rows = payroll_repo.list_operator_payout_rows(operator_id, limit=100)
    for_operator_view = False  # admin history includes bonus breakdown
    for idx, r in enumerate(rows):
        payload = _payload_dict(r.get("payload_json"))
        r["status"] = payload.get("status") or ("paid" if r.get("created_by_user_id") else "pending")
        r["period_label"] = payload.get("period_label") or ""
        r["paid_at"] = payload.get("paid_at")
        stored = _stored_payout_amounts(r)
        rows[idx] = _decorate_payout_row(r, for_operator=for_operator_view)
        rows[idx].update(stored)
    _attach_paid_by_names(rows)
    return {"ok": True, "payouts": rows, "role_pay": _role_pay_rows(operator_id)}, 200


def _role_pay_rows(operator_id: str) -> list[dict]:
    """Role pay of the same person per period (teamlead who is also a chatter): shown and paid together with
    the chatter's payout of that period (owner, 2026-12-16)."""
    try:
        from app.services.role_payroll_service import role_pay_for_operator

        info = role_pay_for_operator(operator_id)
    except Exception:
        logger.exception("role pay for operator %s failed", operator_id)
        return []
    return sorted((info or {}).get("periods", {}).values(), key=lambda x: x["period_from"], reverse=True)


def assign_operator_payout_bonus_payload(
    operator_id: str,
    payout_id: str,
    data: dict,
    user_id: str,
    to_str_fn,
):
    payout_id = (payout_id or "").strip()
    if not payout_id:
        return {"ok": False, "error": "payout_id_required"}, 400
    mode = (data.get("bonus_mode") or "fixed").strip().lower()
    if mode not in ("percent", "fixed"):
        return {"ok": False, "error": "invalid_bonus_mode"}, 400
    try:
        bonus_value = float(data.get("bonus_value") or 0)
    except Exception:
        return {"ok": False, "error": "invalid_bonus_value"}, 400
    if bonus_value < 0:
        return {"ok": False, "error": "invalid_bonus_value"}, 400
    if mode == "percent" and (bonus_value <= 0 or bonus_value > 1):
        return {"ok": False, "error": "invalid_bonus_percent"}, 400

    with pg_conn() as conn:
        row = payroll_repo.lock_operator_payout_by_id(payout_id, operator_id, conn=conn)
        if not row:
            return {"ok": False, "error": "payout_not_found"}, 404
        payload = _payload_dict(row.get("payload_json"))
        status = payload.get("status") or ("paid" if row.get("created_by_user_id") else "pending")
        if status == "paid":
            return {"ok": False, "error": "already_paid"}, 409
        op = pg_one(
            """SELECT o.*, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
               FROM operators o
               LEFT JOIN app_users u ON u.id=o.user_id
               WHERE o.id=%s""",
            (operator_id,),
            conn=conn,
        )
        period = {
            "from": row.get("period_from"),
            "to": row.get("period_to"),
            "label": payload.get("period_label") or "",
            "period_no": payload.get("period_no") or 0,
        }
        calc = operator_period_calc(operator_id, period, op)
        base_amount = _operator_payout_salary_base(row, op)
        revenue_amount = _operator_payout_revenue_amount(row, op)
        if base_amount <= 0:
            return {"ok": False, "error": "empty_base_amount"}, 400
        if mode == "percent":
            if revenue_amount <= 0:
                return {"ok": False, "error": "empty_revenue_amount"}, 400
            bonus_amount = _money_round(revenue_amount * bonus_value)
        else:
            bonus_amount = _money_round(bonus_value)
        payload = _merge_income_snapshot(payload, calc)
        from app.services.payout_extras_service import calc_payout

        total_amount = calc_payout(base_amount, bonus_amount, payload, operator_id=str(operator_id))["payable_amount"]
        payload["bonus_mode"] = mode
        payload["bonus_value"] = bonus_value
        payload["bonus_assigned_at"] = datetime.now(timezone.utc).isoformat()
        payload["bonus_assigned_by"] = to_str_fn(user_id)
        payload["operator_visible_amount"] = base_amount
        payload["salary_base_amount"] = base_amount
        payload["bonus_revenue_amount"] = revenue_amount
        updated = payroll_repo.update_operator_payout_amounts(
            payout_id=payout_id,
            base_amount=base_amount,
            bonus_amount=bonus_amount,
            total_amount=total_amount,
            payload_json=json.dumps(payload),
            conn=conn,
        )
    decorated = _decorate_payout_row(updated, for_operator=False)
    return {"ok": True, "payout": decorated}, 200


def create_operator_payout_payload(
    operator_id: str,
    data: dict,
    user_id: str,
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    to_str_fn,
):
    ensure_payroll_schema_fn()
    materialize_operator_periods_fn(operator_id)
    payout_id = (data.get("payout_id") or "").strip()
    with pg_conn() as conn:
        if payout_id:
            row = payroll_repo.lock_operator_payout_by_id(payout_id, operator_id, conn=conn)
        else:
            row = payroll_repo.lock_first_pending_operator_payout(operator_id, conn=conn)
        if not row:
            return {"ok": False, "error": "nothing_to_pay"}, 400
        payload = row.get("payload_json") or {}
        status = payload.get("status") or ("paid" if row.get("created_by_user_id") else "pending")
        if status == "paid":
            return {"ok": False, "error": "already_paid"}, 409
        payload = _freeze_operator_payout(row, _payload_dict(payload), conn)
        payload["status"] = "paid"
        payload["paid_at"] = datetime.now(timezone.utc).isoformat()
        payload["paid_by_user_id"] = to_str_fn(user_id)
        paid = payroll_repo.mark_operator_payout_paid(
            payout_id=to_str_fn(row["id"]),
            user_id=user_id,
            payload_json=json.dumps(payload),
            conn=conn,
        )
    role_paid = None
    try:
        from app.services.role_payroll_service import pay_with_operator_payout

        role_paid = pay_with_operator_payout(operator_id, paid.get("period_from"), to_str_fn(user_id))
    except Exception:
        logger.exception("role pay together with operator payout failed for %s", operator_id)
    try:
        from app.services.runtime_support_service import insert_operator_notification, notify_operator_bot

        base_amount = _payout_base_amount(paid)
        bonus_amount = _money_round(paid.get("bonus_amount") or 0)
        period_label = (paid.get("payload_json") or {}).get("period_label") or ""
        title = "Вам начислена зарплата"
        body = f"Период {period_label}: {base_amount:.2f}$" if period_label else f"Начислено: {base_amount:.2f}$"
        if bonus_amount > 0:
            body += f" + бонус {bonus_amount:.2f}$"
        if role_paid:
            body += f" + роль «{role_paid['role_name']}» {float(role_paid['amount']):.2f}$"
        notif_payload = {
            "kind": "payroll_paid",
            "base_amount": base_amount,
            "bonus_amount": bonus_amount,
            "total_amount": _money_round(paid.get("total_amount") or 0),
            "period_label": period_label,
            "payout_id": to_str_fn(paid.get("id")),
        }
        insert_operator_notification(
            operator_id,
            title,
            body,
            notif_payload,
            related_entity_type="operator_payout",
            related_entity_id=to_str_fn(paid.get("id")),
        )
        notify_operator_bot(operator_id, title, body)
    except Exception:
        pass
    out = {"ok": True, "payout": _decorate_payout_row(paid, for_operator=False)}
    if role_paid:
        out["role_paid"] = role_paid
    return out, 200


def list_model_payroll_payload(
    ensure_payroll_schema_fn,
    materialize_model_periods_fn,
    to_str_fn,
    payroll_period_for_fn,
    model_period_calc_fn,
    *,
    lightweight: bool = False,
):
    ensure_payroll_schema_fn()
    if not lightweight:
        materialize_model_periods_fn()
    models = payroll_repo.list_active_models()
    current_period = payroll_period_for_fn()
    previous_period = previous_payroll_periods(count=1)[-1]
    result = []
    for model in models:
        model_id = to_str_fn(model["id"])
        if not lightweight:
            try:
                sync_model_period_adjustments(model_id, model)
            except Exception:
                logger.exception("model payroll sync failed for %s", model_id)
        calc = model_period_calc_fn(model_id, current_period, model)
        previous_calc = model_period_calc_fn(model_id, previous_period, model)
        last = payroll_repo.get_last_model_payout(model_id)
        pending = payroll_repo.get_model_pending_summary(model_id)
        previous = payroll_repo.get_model_period_payout_summary(
            model_id,
            previous_period["from"],
            previous_period["to"],
        )
        previous_live_total = float((previous_calc or {}).get("total_amount") or 0)
        calc["last_payout"] = last
        calc["pending_payouts_count"] = int((pending or {}).get("c") or 0)
        calc["pending_payouts_total"] = float((pending or {}).get("total") or 0)
        calc["previous_period_label"] = previous_period.get("label") or ""
        calc["previous_period_total"] = previous_live_total
        calc["previous_period_revenue"] = float((previous_calc or {}).get("revenue_amount") or 0)
        calc["previous_period_payouts_count"] = int((previous or {}).get("c") or 0)
        calc["previous_period_pending_count"] = int((previous or {}).get("pending_c") or 0)
        calc["previous_period_pending_total"] = float((previous or {}).get("pending_total") or 0)
        calc["is_current_period"] = True
        result.append(calc)
    return {"ok": True, "models": result}, 200


def update_model_payroll_payload(
    model_id: str,
    data: dict,
    user_id: str,
    ensure_payroll_schema_fn,
):
    ensure_payroll_schema_fn()
    try:
        pct = float(data.get("payout_percent") or 0)
    except Exception:
        return {"ok": False, "error": "invalid_percent"}, 400
    if pct < 0 or pct > 1:
        return {"ok": False, "error": "invalid_percent"}, 400
    row = payroll_repo.upsert_model_payout_percent(model_id, pct, user_id)
    return {"ok": True, "setting": row}, 200


def list_operator_model_settings_payload(operator_id: str | None = None):
    rows = payroll_repo.list_operator_model_payout_settings(operator_id=operator_id)
    return {"ok": True, "settings": rows}, 200


def update_operator_model_setting_payload(operator_id: str, model_id: str, data: dict, user_id: str):
    try:
        pct = float(data.get("payout_percent") or 0)
    except Exception:
        return {"ok": False, "error": "invalid_percent"}, 400
    if pct < 0 or pct > 1:
        return {"ok": False, "error": "invalid_percent"}, 400
    row = payroll_repo.upsert_operator_model_payout_percent(operator_id, model_id, pct, user_id)
    return {"ok": True, "setting": row}, 200


def model_payout_history_payload(
    model_id: str,
    ensure_payroll_schema_fn,
    materialize_model_periods_fn,
    payout_status_fn,
):
    ensure_payroll_schema_fn()
    materialize_model_periods_fn(model_id)
    rows = payroll_repo.list_model_payout_rows(model_id, limit=100)
    for r in rows:
        payload = _payload_dict(r.get("payload_json"))
        r["status"] = payout_status_fn(r)
        r["period_label"] = payload.get("period_label") or ""
        r["paid_at"] = payload.get("paid_at")
        stored = _stored_payout_amounts(r)
        _decorate_payout_row(r, for_operator=False)
        r.update(stored)
    _attach_paid_by_names(rows)
    return {"ok": True, "payouts": rows}, 200


def create_model_payout_payload(
    model_id: str,
    data: dict,
    user_id: str,
    ensure_payroll_schema_fn,
    materialize_model_periods_fn,
    to_str_fn,
    payout_status_fn,
):
    ensure_payroll_schema_fn()
    materialize_model_periods_fn(model_id)
    payout_id = (data.get("payout_id") or "").strip()
    with pg_conn() as conn:
        if payout_id:
            row = payroll_repo.lock_model_payout_by_id(payout_id, model_id, conn=conn)
        else:
            row = payroll_repo.lock_first_pending_model_payout(model_id, conn=conn)
        if not row:
            return {"ok": False, "error": "nothing_to_pay"}, 400
        if payout_status_fn(row) == "paid":
            return {"ok": False, "error": "already_paid"}, 409
        payload = row.get("payload_json") or {}
        payload["status"] = "paid"
        payload["paid_at"] = datetime.now(timezone.utc).isoformat()
        payload["paid_by_user_id"] = to_str_fn(user_id)
        paid = payroll_repo.mark_model_payout_paid(
            payout_id=to_str_fn(row["id"]),
            user_id=user_id,
            payload_json=json.dumps(payload),
            conn=conn,
        )
    return {"ok": True, "payout": paid}, 200


def _payout_row_status(row: dict) -> str:
    payload = _payload_dict(row.get("payload_json"))
    status = (payload.get("status") or "").strip()
    if status:
        return status
    return "paid" if row.get("created_by_user_id") else "pending"


def _period_group_key(period_from, period_to) -> str:
    pf = period_from.isoformat() if hasattr(period_from, "isoformat") else str(period_from or "")
    pt = period_to.isoformat() if hasattr(period_to, "isoformat") else str(period_to or "")
    return f"{pf}|{pt}"


def _serialize_bulk_payout_row(row: dict, kind: str, *, for_operator: bool = False, op: dict | None = None) -> dict:
    payload = _payload_dict(row.get("payload_json"))
    calc = _operator_period_calc_for_row(row, op) if kind == "operators" and row.get("operator_id") else None
    decorated = _decorate_payout_row(dict(row), for_operator=for_operator, op=op, calc=calc)
    entity_id = str(row.get("operator_id") or row.get("model_id") or "")
    period_kind = (payload.get("period_kind") or "semimonthly").strip()
    is_early = period_kind == "semimonthly" and bool(payload.get("early_payout"))
    early_batch_id = str(payload.get("early_batch_id") or "").strip() or None
    status = _payout_row_status(row)
    if calc is not None:
        income_metrics = _calc_income_snapshot(calc)
    else:
        income_metrics = _payout_income_metrics(row, kind)
    return {
        "payout_id": str(row.get("id") or ""),
        "entity_id": entity_id,
        "entity_name": row.get("entity_name") or ("Оператор" if kind == "operators" else "Модель"),
        "period_from": row.get("period_from"),
        "period_to": row.get("period_to"),
        "period_label": payload.get("period_label") or "",
        "period_no": payload.get("period_no") or 0,
        "period_kind": period_kind,
        "is_early": is_early,
        "early_batch_id": early_batch_id,
        "can_cancel_batch": bool(
            early_batch_id and is_early and status == "pending"
        ),
        "is_adjustment": period_kind == "semimonthly_adjustment",
        "status": status,
        "revenue_amount": float(row.get("revenue_amount") or 0),
        "period_standard_earned": income_metrics.get("period_standard_earned") or 0,
        "period_alt_earned": income_metrics.get("period_alt_earned") or 0,
        "base_amount": float(decorated.get("base_amount") or 0),
        "bonus_amount": float(decorated.get("bonus_amount") or 0),
        "total_amount": float(decorated.get("total_amount") or 0),
        "payout_percent": float(row.get("payout_percent") or 0) if kind == "models" else None,
        "kind": kind,
    }


def _group_bulk_payouts(items: list[dict]) -> list[dict]:
    groups: dict[str, dict] = {}
    for item in items:
        key = _period_group_key(item.get("period_from"), item.get("period_to"))
        if key not in groups:
            groups[key] = {
                "period_key": key,
                "period_from": item.get("period_from"),
                "period_to": item.get("period_to"),
                "period_label": item.get("period_label") or "",
                "period_no": item.get("period_no") or 0,
                "pending_total": 0.0,
                "pending_count": 0,
                "items": [],
            }
        g = groups[key]
        g["items"].append(item)
        g["pending_total"] = _money_round(float(g["pending_total"]) + float(item.get("total_amount") or 0))
        g["pending_count"] += 1
    out = list(groups.values())
    def _period_to_sort_key(group: dict) -> str:
        value = group.get("period_to")
        if value is None:
            return ""
        if hasattr(value, "isoformat"):
            return value.isoformat()
        return str(value)

    out.sort(key=_period_to_sort_key, reverse=True)
    for group in out:
        items = group.get("items") or []
        batch_ids = {str(i.get("early_batch_id") or "").strip() for i in items if i.get("early_batch_id")}
        batch_ids.discard("")
        if len(batch_ids) == 1:
            batch_id = next(iter(batch_ids))
            batch_items = [i for i in items if str(i.get("early_batch_id") or "") == batch_id]
            if len(batch_items) == len(items) and all(i.get("can_cancel_batch") for i in batch_items):
                group["early_batch_id"] = batch_id
                group["can_cancel_batch"] = True
                group["is_early_batch_group"] = True
    return out


def _payout_row_amount(row: dict) -> float:
    """Amount of a payout row for the period reconciliation (salary vs. what was paid).

    Operator payouts: before commission, deductions and manual bonuses (spec items 4/24), so those never
    look like a missing part of the salary. With commission 0% and no extras this is total_amount, as before."""
    total = _money_round(float(row.get("total_amount") or 0))
    if not row.get("operator_id"):
        return total
    payload = _payload_dict(row.get("payload_json"))
    if _payout_row_status(row) == "paid":
        if "commission_pct" not in payload:
            return total
        adj = float(payload.get("commission_amount") or 0) + float(payload.get("deductions_amount") or 0) \
            - float(payload.get("manual_bonus_amount") or 0) \
            - float(payload.get("kpi_tiger_bonus") or 0) - float(payload.get("kpi_fix_bonus") or 0)
        return _money_round(total + adj)
    from app.services.payout_extras_service import calc_payout

    c = calc_payout(float(row.get("base_amount") or 0), float(row.get("bonus_amount") or 0), payload,
                    operator_id=str(row.get("operator_id")), period=(row.get("period_from"), row.get("period_to")))
    if not c["extras"] and c["commission_amount"] <= 0 and c["kpi_bonus"] <= 0:
        return total  # nothing of items 4/24 on this row: exactly as before
    # Every writer of a pending operator row stores base + bonus as the gross amount.
    return _money_round(float(row.get("base_amount") or 0) + float(row.get("bonus_amount") or 0))


def _partition_period_payout_rows(rows: list[dict]) -> dict:
    paid_total = 0.0
    pending_main: list[dict] = []
    pending_adjustments: list[dict] = []
    for row in rows or []:
        payload = _payload_dict(row.get("payload_json"))
        kind = (payload.get("period_kind") or "semimonthly").strip()
        status = _payout_row_status(row)
        amount = _payout_row_amount(row)
        if status == "paid":
            paid_total += amount
        elif kind == "semimonthly_adjustment":
            if status == "pending":
                pending_adjustments.append(row)
        elif kind in ("semimonthly", ""):
            if status == "pending":
                pending_main.append(row)
    return {
        "paid_total": _money_round(paid_total),
        "pending_main": pending_main,
        "pending_adjustments": pending_adjustments,
    }


def _pending_rows_total(rows: list[dict]) -> float:
    return _money_round(sum(_payout_row_amount(row) for row in rows or []))


def _delete_pending_payout_row(table: str, row_id: str) -> None:
    if table not in ("miniapp_operator_payouts", "miniapp_model_payouts"):
        return
    pg_exec(
        f"""DELETE FROM {table}
           WHERE id=%s
             AND COALESCE(payload_json->>'status', 'pending') = 'pending'""",
        (str(row_id),),
    )


def _update_operator_adjustment_row(adj: dict, desired_total: float, calc: dict) -> None:
    desired_total = _money_round(desired_total)
    bonus = _money_round(adj.get("bonus_amount") or 0)
    new_base = _money_round(max(0, desired_total - bonus))
    total = _money_round(new_base + bonus)
    payload = _merge_income_snapshot(_payload_dict(adj.get("payload_json")), calc)
    payload["period_kind"] = "semimonthly_adjustment"
    payload["status"] = "pending"
    pg_exec(
        """UPDATE miniapp_operator_payouts
           SET base_amount=%s, bonus_amount=%s, total_amount=%s, revenue_amount=%s, payload_json=%s::jsonb
           WHERE id=%s""",
        (
            new_base,
            bonus,
            total,
            calc.get("revenue_amount") or 0,
            json.dumps(payload),
            str(adj["id"]),
        ),
    )


def _insert_operator_adjustment_row(operator_id: str, period: dict, calc: dict, amount: float) -> None:
    amount = _money_round(amount)
    if amount <= 0:
        return
    pg_exec(
        """INSERT INTO miniapp_operator_payouts
           (id, operator_id, period_from, period_to, revenue_amount,
            base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
            goal_amount, created_by_user_id, payload_json)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
           ON CONFLICT DO NOTHING""",
        (
            str(uuid4()),
            str(operator_id),
            period["from"],
            period["to"],
            calc.get("revenue_amount") or 0,
            0,
            0,
            amount,
            0,
            amount,
            calc.get("goal_amount") or 0,
            json.dumps(
                _payroll_period_payload(
                    period,
                    "pending",
                    {
                        "payroll_logic": "operator_model_percent",
                        "period_kind": "semimonthly_adjustment",
                        **_calc_income_snapshot(calc),
                    },
                )
            ),
        ),
    )


def _update_model_adjustment_row(adj: dict, desired_total: float, calc: dict) -> None:
    desired_total = _money_round(desired_total)
    payload = _merge_income_snapshot(_payload_dict(adj.get("payload_json")), calc)
    payload["period_kind"] = "semimonthly_adjustment"
    payload["status"] = "pending"
    pg_exec(
        """UPDATE miniapp_model_payouts
           SET revenue_amount=%s, payout_percent=%s, total_amount=%s, payload_json=%s::jsonb
           WHERE id=%s""",
        (
            calc.get("revenue_amount") or 0,
            calc.get("payout_percent") or 0,
            desired_total,
            json.dumps(payload),
            str(adj["id"]),
        ),
    )


def _insert_model_adjustment_row(model_id: str, period: dict, calc: dict, amount: float) -> None:
    amount = _money_round(amount)
    if amount <= 0:
        return
    pg_exec(
        """INSERT INTO miniapp_model_payouts
           (id, model_id, period_from, period_to, revenue_amount,
            payout_percent, total_amount, created_by_user_id, payload_json)
           VALUES (%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
           ON CONFLICT DO NOTHING""",
        (
            str(uuid4()),
            str(model_id),
            period["from"],
            period["to"],
            calc.get("revenue_amount") or 0,
            calc.get("payout_percent") or 0,
            amount,
            json.dumps(
                _payroll_period_payload(
                    period,
                    "pending",
                    {"period_kind": "semimonthly_adjustment", **_calc_income_snapshot(calc)},
                )
            ),
        ),
    )


def _reconcile_period_adjustment_rows(
    *,
    target: float,
    rows: list[dict],
    table: str,
    refresh_pending_main,
    apply_adjustment,
    refetch_rows=None,
) -> None:
    target = _money_round(target)
    parts = _partition_period_payout_rows(rows)
    for main_row in parts["pending_main"]:
        try:
            refresh_pending_main(main_row)
        except Exception:
            logger.exception("failed to refresh pending payout row %s", main_row.get("id"))

    if refetch_rows:
        rows = refetch_rows()
    parts = _partition_period_payout_rows(rows)
    pending_main_total = _pending_rows_total(parts["pending_main"])
    paid_total = parts["paid_total"]
    pending_adjustments = parts["pending_adjustments"]

    if target <= 0:
        for row in parts["pending_main"] + pending_adjustments:
            _delete_pending_payout_row(table, str(row["id"]))
        return

    if paid_total <= 0:
        for row in pending_adjustments:
            _delete_pending_payout_row(table, str(row["id"]))
        return

    desired_adj = _money_round(max(0, target - paid_total - pending_main_total))
    for extra in pending_adjustments[1:]:
        _delete_pending_payout_row(table, str(extra["id"]))

    primary = pending_adjustments[0] if pending_adjustments else None
    if desired_adj <= 0:
        if primary:
            _delete_pending_payout_row(table, str(primary["id"]))
        return

    apply_adjustment(primary, desired_adj)


def _flag_cache(op: dict | None, row: dict) -> dict:
    from app.services.payout_extras_service import operator_flag

    return operator_flag(str(row.get("operator_id") or (op or {}).get("id") or ""))


def _freeze_operator_payout(row: dict, payload: dict, conn) -> dict:
    """Spec item 4: the commission % (and amounts) are stored with the payout when it is paid."""
    from app.services.payout_extras_service import calc_payout, freeze_on_pay

    decorated = _decorate_payout_row(dict(row, payload_json=payload))
    calc = calc_payout(
        float(decorated.get("base_amount") or 0),
        float(decorated.get("bonus_amount") or 0),
        payload,
        operator_id=str(row.get("operator_id") or ""),
        period=(row.get("period_from"), row.get("period_to")),
    )
    payload = freeze_on_pay(payload, calc)
    pg_exec(
        "UPDATE miniapp_operator_payouts SET total_amount=%s WHERE id=%s",
        (calc["payable_amount"], str(row["id"])),
        conn=conn,
    )
    return payload


def _refresh_pending_operator_payout_row(row: dict, op: dict) -> None:
    payload = _payload_dict(row.get("payload_json"))
    if _payout_row_status(row) != "pending":
        return
    period = {
        "from": row.get("period_from"),
        "to": row.get("period_to"),
        "label": payload.get("period_label") or "",
        "period_no": payload.get("period_no") or 0,
    }
    calc = operator_period_calc(str(row["operator_id"]), period, op)
    new_base = _money_round(float(calc.get("base_amount") or 0))
    new_revenue = _money_round(float(calc.get("revenue_amount") or 0))
    if payload.get("period_kind") == "semimonthly_adjustment":
        return
    bonus = _operator_payout_bonus_amount(new_revenue, row, payload)
    total = _money_round(new_base + bonus)
    from app.services.payout_extras_service import calc_payout, extras_of

    if total <= 0 and not extras_of(payload):
        _delete_pending_payout_row("miniapp_operator_payouts", str(row["id"]))
        return
    total = calc_payout(new_base, bonus, payload, operator_id=str(row["operator_id"]), flag=_flag_cache(op, row),
                        period=(row.get("period_from"), row.get("period_to")))["payable_amount"]
    payload = _merge_income_snapshot(payload, calc)
    pg_exec(
        """UPDATE miniapp_operator_payouts
           SET base_amount=%s, bonus_amount=%s, total_amount=%s, revenue_amount=%s, payload_json=%s::jsonb
           WHERE id=%s""",
        (
            new_base,
            bonus,
            total,
            new_revenue,
            json.dumps(payload),
            str(row["id"]),
        ),
    )


def sync_operator_period_adjustments(operator_id: str, op: dict | None = None):
    """Sync pending adjustment rows when approved income changes after payout was paid."""
    if op is None:
        op = pg_one(
            """SELECT o.*, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
               FROM operators o
               LEFT JOIN app_users u ON u.id=o.user_id
               WHERE o.id=%s""",
            (operator_id,),
        )
    if not op:
        return
    op_id = str(operator_id)
    periods = operator_income_payroll_periods(op_id)
    for period in periods:
        calc = operator_period_calc(op_id, period, op)
        target = float(calc.get("total_amount") or 0)
        rows = payroll_repo.list_operator_payouts_for_period(op_id, period["from"], period["to"])

        def _refresh_main(main_row: dict) -> None:
            _refresh_pending_operator_payout_row(main_row, op)

        def _apply_adjustment(primary_row: dict | None, desired_total: float) -> None:
            if primary_row:
                _update_operator_adjustment_row(primary_row, desired_total, calc)
            else:
                _insert_operator_adjustment_row(op_id, period, calc, desired_total)

        _reconcile_period_adjustment_rows(
            target=target,
            rows=rows,
            table="miniapp_operator_payouts",
            refresh_pending_main=_refresh_main,
            apply_adjustment=_apply_adjustment,
            refetch_rows=lambda: payroll_repo.list_operator_payouts_for_period(
                op_id, period["from"], period["to"]
            ),
        )


def _refresh_pending_model_payout_row(row: dict, model: dict) -> None:
    payload = _payload_dict(row.get("payload_json"))
    if _payout_row_status(row) != "pending":
        return
    if (payload.get("period_kind") or "").strip() == "semimonthly_adjustment":
        return
    period = {
        "from": row.get("period_from"),
        "to": row.get("period_to"),
        "label": payload.get("period_label") or "",
        "period_no": payload.get("period_no") or 0,
    }
    calc = model_period_calc(str(row["model_id"]), period, model)
    total = float(calc.get("total_amount") or 0)
    if total <= 0:
        _delete_pending_payout_row("miniapp_model_payouts", str(row["id"]))
        return
    payload["status"] = "pending"
    payload = _merge_income_snapshot(payload, calc)
    pg_exec(
        """UPDATE miniapp_model_payouts
           SET revenue_amount=%s, payout_percent=%s, total_amount=%s, payload_json=%s::jsonb
           WHERE id=%s""",
        (
            calc.get("revenue_amount") or 0,
            calc.get("payout_percent") or 0,
            total,
            json.dumps(payload),
            str(row["id"]),
        ),
    )


def sync_model_period_adjustments(model_id: str, model: dict | None = None):
    """Sync pending model adjustment rows when approved income changes after payout was paid."""
    if model is None:
        model = pg_one("SELECT * FROM models WHERE id=%s AND is_active=true", (model_id,))
    if not model:
        return
    mid = str(model_id)
    periods = model_income_payroll_periods(mid)
    for period in periods:
        calc = model_period_calc(mid, period, model)
        target = float(calc.get("total_amount") or 0)
        rows = payroll_repo.list_model_payouts_for_period(mid, period["from"], period["to"])

        def _refresh_main(main_row: dict) -> None:
            _refresh_pending_model_payout_row(main_row, model)

        def _apply_adjustment(primary_row: dict | None, desired_total: float) -> None:
            if primary_row:
                _update_model_adjustment_row(primary_row, desired_total, calc)
            else:
                _insert_model_adjustment_row(mid, period, calc, desired_total)

        _reconcile_period_adjustment_rows(
            target=target,
            rows=rows,
            table="miniapp_model_payouts",
            refresh_pending_main=_refresh_main,
            apply_adjustment=_apply_adjustment,
            refetch_rows=lambda: payroll_repo.list_model_payouts_for_period(
                mid, period["from"], period["to"]
            ),
        )


def _notify_operator_paid(paid: dict, to_str_fn):
    try:
        from app.services.runtime_support_service import insert_operator_notification, notify_operator_bot

        operator_id = str(paid.get("operator_id") or "")
        base_amount = _payout_base_amount(paid)
        bonus_amount = _money_round(paid.get("bonus_amount") or 0)
        period_label = (paid.get("payload_json") or {}).get("period_label") or ""
        title = "Вам начислена зарплата"
        body = f"Период {period_label}: {base_amount:.2f}$" if period_label else f"Начислено: {base_amount:.2f}$"
        if bonus_amount > 0:
            body += f" + бонус {bonus_amount:.2f}$"
        insert_operator_notification(
            operator_id,
            title,
            body,
            {
                "kind": "payroll_paid",
                "base_amount": base_amount,
                "bonus_amount": bonus_amount,
                "total_amount": _money_round(paid.get("total_amount") or 0),
                "period_label": period_label,
                "payout_id": to_str_fn(paid.get("id")),
            },
            related_entity_type="operator_payout",
            related_entity_id=to_str_fn(paid.get("id")),
        )
        notify_operator_bot(operator_id, title, body)
    except Exception:
        pass


def list_bulk_payroll_payload(
    kind: str,
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    materialize_model_periods_fn,
    *,
    lite: bool = False,
):
    try:
        return _list_bulk_payroll_payload_impl(
            kind,
            ensure_payroll_schema_fn,
            materialize_operator_periods_fn,
            materialize_model_periods_fn,
            lite=lite,
        )
    except Exception:
        import logging

        logging.getLogger(__name__).exception("list_bulk_payroll_payload failed")
        return {"ok": False, "error": "bulk_internal_error"}, 500


def _list_bulk_payroll_payload_impl(
    kind: str,
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    materialize_model_periods_fn,
    *,
    lite: bool = False,
):
    kind = (kind or "operators").strip().lower()
    if kind not in ("operators", "models"):
        return {"ok": False, "error": "invalid_kind"}, 400
    ensure_payroll_schema_fn()
    current_period = payroll_period_for()
    current_key = _period_group_key(current_period["from"], current_period["to"])

    if kind == "operators":
        if not lite:
            _delete_autogenerated_current_payouts("operators")
        if not lite:
            materialize_operator_periods_fn()
        ops = pg_fetch(
            """SELECT o.*, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
               FROM operators o
               LEFT JOIN app_users u ON u.id=o.user_id
               WHERE o.is_active=true"""
        )
        if not lite:
            for op in ops:
                try:
                    sync_operator_period_adjustments(str(op["id"]), op)
                except Exception:
                    continue
        rows = payroll_repo.list_all_pending_operator_payouts()
        items = []
        for r in rows:
            try:
                items.append(_serialize_bulk_payout_row(r, "operators"))
            except Exception:
                continue
        early_candidates = []
        for op in ops:
            op_id = str(op["id"])
            pending_current = payroll_repo.get_operator_pending_payout_for_period(
                op_id, current_period["from"], current_period["to"], "semimonthly"
            )
            if pending_current:
                continue
            calc = operator_period_calc(op_id, current_period, op)
            live_total = float(calc.get("total_amount") or 0)
            if live_total <= 0:
                continue
            early_candidates.append(
                {
                    "entity_id": op_id,
                    "entity_name": op.get("operator_name") or "Оператор",
                    "period_label": current_period.get("label") or "",
                    "period_from": current_period["from"],
                    "period_to": current_period["to"],
                    "revenue_amount": float(calc.get("revenue_amount") or 0),
                    "period_standard_earned": float(calc.get("period_standard_earned") or 0),
                    "period_alt_earned": float(calc.get("period_alt_earned") or 0),
                    "base_amount": float(calc.get("base_amount") or 0),
                    "bonus_amount": 0,
                    "total_amount": live_total,
                    "is_early_preview": True,
                    "payout_id": "",
                }
            )
    else:
        if not lite:
            _delete_autogenerated_current_payouts("models")
            materialize_model_periods_fn()
        models = payroll_repo.list_active_models()
        if not lite:
            for model in models:
                try:
                    sync_model_period_adjustments(str(model["id"]), model)
                except Exception:
                    continue
        rows = payroll_repo.list_all_pending_model_payouts()
        items = []
        for r in rows:
            try:
                items.append(_serialize_bulk_payout_row(r, "models"))
            except Exception:
                continue
        early_candidates = []
        for model in models:
            model_id = str(model["id"])
            pending_current = payroll_repo.get_model_pending_payout_for_period(
                model_id, current_period["from"], current_period["to"], "semimonthly"
            )
            if pending_current:
                continue
            calc = model_period_calc(model_id, current_period, model)
            live_total = float(calc.get("total_amount") or 0)
            if live_total <= 0:
                continue
            early_candidates.append(
                {
                    "entity_id": model_id,
                    "entity_name": model.get("name") or "Модель",
                    "period_label": current_period.get("label") or "",
                    "period_from": current_period["from"],
                    "period_to": current_period["to"],
                    "revenue_amount": float(calc.get("revenue_amount") or 0),
                    "period_standard_earned": float(calc.get("period_standard_earned") or 0),
                    "period_alt_earned": float(calc.get("period_alt_earned") or 0),
                    "payout_percent": float(calc.get("payout_percent") or 0),
                    "base_amount": live_total,
                    "bonus_amount": 0,
                    "total_amount": live_total,
                    "is_early_preview": True,
                    "payout_id": "",
                }
            )

    groups = _group_bulk_payouts(items)
    total_pending = _money_round(sum(float(i.get("total_amount") or 0) for i in items))
    return {
        "ok": True,
        "kind": kind,
        "current_period": {
            "period_key": current_key,
            "period_label": current_period.get("label") or "",
            "period_from": current_period["from"],
            "period_to": current_period["to"],
        },
        "groups": groups,
        "early_candidates": early_candidates,
        "total_pending": total_pending,
        "pending_count": len(items),
    }, 200


def bulk_pay_payouts_payload(
    kind: str,
    data: dict,
    user_id: str,
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    materialize_model_periods_fn,
    to_str_fn,
    payout_status_fn=None,
):
    kind = (kind or data.get("kind") or "operators").strip().lower()
    payout_ids = data.get("payout_ids") or []
    if not isinstance(payout_ids, list) or not payout_ids:
        return {"ok": False, "error": "payout_ids_required"}, 400
    payout_ids = [str(x).strip() for x in payout_ids if str(x).strip()]
    if not payout_ids:
        return {"ok": False, "error": "payout_ids_required"}, 400

    ensure_payroll_schema_fn()
    paid_rows = []
    errors = []
    with pg_conn() as conn:
        for payout_id in payout_ids:
            try:
                if kind == "operators":
                    row = payroll_repo.lock_operator_payout_by_id_only(payout_id, conn=conn)
                    if not row:
                        errors.append({"payout_id": payout_id, "error": "payout_not_found"})
                        continue
                    payload = _payload_dict(row.get("payload_json"))
                    if _payout_row_status(row) == "paid":
                        errors.append({"payout_id": payout_id, "error": "already_paid"})
                        continue
                    payload = _freeze_operator_payout(row, payload, conn)
                    payload["status"] = "paid"
                    payload["paid_at"] = datetime.now(timezone.utc).isoformat()
                    payload["paid_by_user_id"] = to_str_fn(user_id)
                    paid = payroll_repo.mark_operator_payout_paid(
                        payout_id=payout_id,
                        user_id=user_id,
                        payload_json=json.dumps(payload),
                        conn=conn,
                    )
                    paid_rows.append(paid)
                else:
                    row = payroll_repo.lock_model_payout_by_id_only(payout_id, conn=conn)
                    if not row:
                        errors.append({"payout_id": payout_id, "error": "payout_not_found"})
                        continue
                    if payout_status_fn and payout_status_fn(row) == "paid":
                        errors.append({"payout_id": payout_id, "error": "already_paid"})
                        continue
                    payload = _payload_dict(row.get("payload_json"))
                    if _payout_row_status(row) == "paid":
                        errors.append({"payout_id": payout_id, "error": "already_paid"})
                        continue
                    payload["status"] = "paid"
                    payload["paid_at"] = datetime.now(timezone.utc).isoformat()
                    payload["paid_by_user_id"] = to_str_fn(user_id)
                    paid = payroll_repo.mark_model_payout_paid(
                        payout_id=payout_id,
                        user_id=user_id,
                        payload_json=json.dumps(payload),
                        conn=conn,
                    )
                    paid_rows.append(paid)
            except Exception:
                errors.append({"payout_id": payout_id, "error": "pay_failed"})

    if kind == "operators":
        materialize_operator_periods_fn()
        for paid in paid_rows:
            try:  # the chatter's role pay of the same period is paid with it (owner, 2026-12-16)
                from app.services.role_payroll_service import pay_with_operator_payout

                pay_with_operator_payout(to_str_fn(paid.get("operator_id")), paid.get("period_from"), to_str_fn(user_id))
            except Exception:
                logger.exception("role pay together with bulk operator payout failed")
            _notify_operator_paid(paid, to_str_fn)
    else:
        materialize_model_periods_fn()

    return {
        "ok": len(paid_rows) > 0,
        "paid_count": len(paid_rows),
        "error_count": len(errors),
        "errors": errors,
        "paid_payout_ids": [to_str_fn(r.get("id")) for r in paid_rows if r],
    }, 200 if paid_rows else 400


def materialize_current_period_payout_payload(
    kind: str,
    data: dict,
    user_id: str,
    ensure_payroll_schema_fn,
    to_str_fn,
):
    kind = (kind or data.get("kind") or "operators").strip().lower()
    entity_id = (data.get("entity_id") or data.get("operator_id") or data.get("model_id") or "").strip()
    if not entity_id:
        return {"ok": False, "error": "entity_id_required"}, 400
    ensure_payroll_schema_fn()
    period = payroll_period_for()
    mark_early = {"early_payout": True, "materialized_at": datetime.now(timezone.utc).isoformat()}

    if kind == "operators":
        op = pg_one(
            """SELECT o.*, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
               FROM operators o
               LEFT JOIN app_users u ON u.id=o.user_id
               WHERE o.id=%s AND o.is_active=true""",
            (entity_id,),
        )
        if not op:
            return {"ok": False, "error": "operator_not_found"}, 404
        existing = payroll_repo.get_operator_pending_payout_for_period(
            entity_id, period["from"], period["to"], "semimonthly"
        )
        if existing:
            payload = existing.get("payload_json") or {}
            payload.update(mark_early)
            payload["status"] = "pending"
            updated = pg_exec(
                """UPDATE miniapp_operator_payouts
                   SET payload_json=%s::jsonb WHERE id=%s RETURNING *""",
                (json.dumps(payload), str(existing["id"])),
            )
            row = dict(updated or existing)
            row["entity_name"] = op.get("operator_name")
            return {"ok": True, "payout": _serialize_bulk_payout_row(row, "operators")}, 200
        calc = operator_period_calc(entity_id, period, op)
        total = float(calc.get("total_amount") or 0)
        if total <= 0:
            return {"ok": False, "error": "nothing_to_pay"}, 400
        inserted = pg_exec(
            """INSERT INTO miniapp_operator_payouts
               (id, operator_id, period_from, period_to, revenue_amount,
                base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
                goal_amount, created_by_user_id, payload_json)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
               RETURNING *""",
            (
                str(uuid4()),
                entity_id,
                period["from"],
                period["to"],
                calc.get("revenue_amount") or 0,
                0,
                0,
                calc.get("base_amount") or 0,
                0,
                total,
                calc.get("goal_amount") or 0,
                json.dumps(
                    _payroll_period_payload(
                        period,
                        "pending",
                        {"payroll_logic": "operator_model_percent", **_calc_income_snapshot(calc), **mark_early},
                    )
                ),
            ),
        )
        if not inserted:
            return {"ok": False, "error": "materialize_failed"}, 500
        row = dict(inserted)
        row["entity_name"] = op.get("operator_name")
        return {"ok": True, "payout": _serialize_bulk_payout_row(row, "operators")}, 200

    model = pg_one("SELECT * FROM models WHERE id=%s AND is_active=true", (entity_id,))
    if not model:
        return {"ok": False, "error": "model_not_found"}, 404
    existing = payroll_repo.get_model_pending_payout_for_period(
        entity_id, period["from"], period["to"], "semimonthly"
    )
    if existing:
        payload = existing.get("payload_json") or {}
        payload.update(mark_early)
        payload["status"] = "pending"
        pg_exec(
            """UPDATE miniapp_model_payouts
               SET payload_json=%s::jsonb WHERE id=%s RETURNING *""",
            (json.dumps(payload), str(existing["id"])),
        )
        row = dict(existing)
        row["entity_name"] = model.get("name")
        return {"ok": True, "payout": _serialize_bulk_payout_row(row, "models")}, 200
    calc = model_period_calc(entity_id, period, model)
    total = float(calc.get("total_amount") or 0)
    if total <= 0:
        return {"ok": False, "error": "nothing_to_pay"}, 400
    inserted = pg_exec(
        """INSERT INTO miniapp_model_payouts
           (id, model_id, period_from, period_to, revenue_amount,
            payout_percent, total_amount, created_by_user_id, payload_json)
           VALUES (%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
           RETURNING *""",
        (
            str(uuid4()),
            entity_id,
            period["from"],
            period["to"],
            calc.get("revenue_amount") or 0,
            calc.get("payout_percent") or 0,
            total,
            json.dumps(_payroll_period_payload(period, "pending", {**_calc_income_snapshot(calc), **mark_early})),
        ),
    )
    if not inserted:
        return {"ok": False, "error": "materialize_failed"}, 500
    row = dict(inserted)
    row["entity_name"] = model.get("name")
    return {"ok": True, "payout": _serialize_bulk_payout_row(row, "models")}, 200


def _early_batch_mark(batch_id: str) -> dict:
    created_at = datetime.now(timezone.utc).isoformat()
    return {
        "early_payout": True,
        "early_batch_id": batch_id,
        "early_batch_created_at": created_at,
        "materialized_at": created_at,
    }


def _materialize_early_operator(
    entity_id: str,
    period: dict,
    mark_early: dict,
) -> tuple[dict | None, dict | None]:
    op = pg_one(
        """SELECT o.*, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           WHERE o.id=%s AND o.is_active=true""",
        (entity_id,),
    )
    if not op:
        return None, {"entity_id": entity_id, "error": "operator_not_found"}
    existing = payroll_repo.get_operator_pending_payout_for_period(
        entity_id, period["from"], period["to"], "semimonthly"
    )
    if existing:
        return None, {"entity_id": entity_id, "error": "already_pending"}
    calc = operator_period_calc(entity_id, period, op)
    total = float(calc.get("total_amount") or 0)
    if total <= 0:
        return None, {"entity_id": entity_id, "error": "nothing_to_pay"}
    inserted = pg_exec(
        """INSERT INTO miniapp_operator_payouts
           (id, operator_id, period_from, period_to, revenue_amount,
            base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
            goal_amount, created_by_user_id, payload_json)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
           RETURNING *""",
        (
            str(uuid4()),
            entity_id,
            period["from"],
            period["to"],
            calc.get("revenue_amount") or 0,
            0,
            0,
            calc.get("base_amount") or 0,
            0,
            total,
            calc.get("goal_amount") or 0,
            json.dumps(
                _payroll_period_payload(
                    period,
                    "pending",
                    {"payroll_logic": "operator_model_percent", **_calc_income_snapshot(calc), **mark_early},
                )
            ),
        ),
    )
    if not inserted:
        return None, {"entity_id": entity_id, "error": "materialize_failed"}
    row = dict(inserted)
    row["entity_name"] = op.get("operator_name")
    return row, None


def _materialize_early_model(
    entity_id: str,
    period: dict,
    mark_early: dict,
) -> tuple[dict | None, dict | None]:
    model = pg_one("SELECT * FROM models WHERE id=%s AND is_active=true", (entity_id,))
    if not model:
        return None, {"entity_id": entity_id, "error": "model_not_found"}
    existing = payroll_repo.get_model_pending_payout_for_period(
        entity_id, period["from"], period["to"], "semimonthly"
    )
    if existing:
        return None, {"entity_id": entity_id, "error": "already_pending"}
    calc = model_period_calc(entity_id, period, model)
    total = float(calc.get("total_amount") or 0)
    if total <= 0:
        return None, {"entity_id": entity_id, "error": "nothing_to_pay"}
    inserted = pg_exec(
        """INSERT INTO miniapp_model_payouts
           (id, model_id, period_from, period_to, revenue_amount,
            payout_percent, total_amount, created_by_user_id, payload_json)
           VALUES (%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
           RETURNING *""",
        (
            str(uuid4()),
            entity_id,
            period["from"],
            period["to"],
            calc.get("revenue_amount") or 0,
            calc.get("payout_percent") or 0,
            total,
            json.dumps(_payroll_period_payload(period, "pending", {**_calc_income_snapshot(calc), **mark_early})),
        ),
    )
    if not inserted:
        return None, {"entity_id": entity_id, "error": "materialize_failed"}
    row = dict(inserted)
    row["entity_name"] = model.get("name")
    return row, None


def materialize_early_batch_payload(
    kind: str,
    data: dict,
    user_id: str,
    ensure_payroll_schema_fn,
    to_str_fn,
):
    del user_id, to_str_fn  # reserved for audit fields
    kind = (kind or data.get("kind") or "operators").strip().lower()
    entity_ids = data.get("entity_ids") or []
    if not isinstance(entity_ids, list) or not entity_ids:
        return {"ok": False, "error": "entity_ids_required"}, 400
    entity_ids = list(dict.fromkeys(str(x).strip() for x in entity_ids if str(x).strip()))
    if not entity_ids:
        return {"ok": False, "error": "entity_ids_required"}, 400

    ensure_payroll_schema_fn()
    period = payroll_period_for()
    batch_id = str(uuid4())
    mark_early = _early_batch_mark(batch_id)
    payouts = []
    errors = []

    for entity_id in entity_ids:
        if kind == "operators":
            row, err = _materialize_early_operator(entity_id, period, mark_early)
        else:
            row, err = _materialize_early_model(entity_id, period, mark_early)
        if err:
            errors.append(err)
            continue
        payouts.append(_serialize_bulk_payout_row(row, kind))

    period_key = _period_group_key(period["from"], period["to"])
    return {
        "ok": len(payouts) > 0,
        "batch_id": batch_id,
        "period_key": period_key,
        "payouts": payouts,
        "errors": errors,
    }, 200 if payouts else 400


def cancel_early_batch_payload(kind: str, data: dict, ensure_payroll_schema_fn):
    kind = (kind or data.get("kind") or "operators").strip().lower()
    batch_id = (data.get("batch_id") or "").strip()
    if not batch_id:
        return {"ok": False, "error": "batch_id_required"}, 400
    ensure_payroll_schema_fn()

    if kind == "operators":
        paid_count = payroll_repo.count_operator_paid_by_early_batch(batch_id)
        if paid_count > 0:
            return {"ok": False, "error": "batch_has_paid_rows"}, 409
        removed = payroll_repo.delete_operator_pending_by_early_batch(batch_id)
    else:
        paid_count = payroll_repo.count_model_paid_by_early_batch(batch_id)
        if paid_count > 0:
            return {"ok": False, "error": "batch_has_paid_rows"}, 409
        removed = payroll_repo.delete_model_pending_by_early_batch(batch_id)

    return {"ok": True, "removed_count": len(removed or [])}, 200
