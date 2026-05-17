"""Payroll service payloads."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
import os
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.db.pg import pg_conn, pg_exec, pg_fetch, pg_one
from app.repositories import payroll_repo


PAYROLL_TIMEZONE = os.getenv("PAYROLL_TIMEZONE", "Europe/Moscow")


def ensure_payroll_schema():
    return


def _month_last_day(year: int, month: int) -> int:
    if month == 12:
        nxt = date(year + 1, 1, 1)
    else:
        nxt = date(year, month + 1, 1)
    return (nxt - timedelta(days=1)).day


def payroll_period_for(dt: datetime | None = None) -> dict:
    try:
        payroll_tz = ZoneInfo(PAYROLL_TIMEZONE)
    except Exception:
        payroll_tz = timezone(timedelta(hours=3))
    now = dt or datetime.now(payroll_tz)
    if now.tzinfo is None:
        now = now.replace(tzinfo=payroll_tz)
    now = now.astimezone(payroll_tz)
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


def payout_status(row: dict | None) -> str:
    if not row:
        return ""
    payload = row.get("payload_json") or {}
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


def _money_round(value) -> float:
    return float(Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def operator_goal_state(operator_id: str, conn=None) -> dict:
    row = pg_one(
        """SELECT COALESCE(t.target_amount,0) AS target_amount,
                  g.date_from,
                  g.date_to,
                  COALESCE(SUM(ie.amount),0) AS period_total
           FROM miniapp_team_goal_settings g
           LEFT JOIN miniapp_team_goal_operator_targets t
             ON t.goal_id=g.id AND t.operator_id=%s
           LEFT JOIN income_entries ie
             ON ie.operator_id=%s
            AND ie.status='approved'
            AND ie.entry_type IN ('standard','alt')
            AND ie.occurred_at::date BETWEEN g.date_from AND g.date_to
           WHERE g.id=1
           GROUP BY t.target_amount, g.date_from, g.date_to""",
        (operator_id, operator_id),
        conn=conn,
    ) or {}
    return {
        "target_amount": float(row.get("target_amount") or 0),
        "period_total": float(row.get("period_total") or 0),
        "date_from": row.get("date_from"),
        "date_to": row.get("date_to"),
    }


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
    row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS revenue
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s""",
        (operator_id, period["from"], period["to"]),
    )
    revenue = float((row or {}).get("revenue") or 0)
    goal_state = operator_goal_state(operator_id)
    model_rows = payroll_repo.list_operator_revenue_by_model(operator_id, period["from"], period["to"])
    model_payout_details = []
    payout_total = 0.0
    for model_row in model_rows:
        model_revenue = float(model_row.get("revenue") or 0)
        pct = float(model_row.get("payout_percent") or 0)
        amount = model_revenue * pct
        payout_total += amount
        model_payout_details.append(
            {
                "model_id": str(model_row.get("model_id") or ""),
                "revenue_amount": model_revenue,
                "payout_percent": pct,
                "payout_amount": _money_round(amount),
                "has_override": model_row.get("payout_percent") is not None,
            }
        )
    total_amount = _money_round(payout_total)
    return {
        "operator_id": str(operator_id),
        "operator_name": op.get("operator_name") or "Оператор",
        "telegram_id": int(op.get("telegram_id") or 0),
        "period_from": period["from"],
        "period_to": period["to"],
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "revenue_amount": revenue,
        "base_percent": 0,
        "bonus_percent": 0,
        "base_amount": total_amount,
        "model_payout_details": model_payout_details,
        "bonus_amount": 0,
        "total_amount": total_amount,
        "goal_amount": float(goal_state.get("target_amount") or 0),
        "goal_period_total": float(goal_state.get("period_total") or 0),
        "goal_reached": False,
    }


def model_period_calc(model_id: str, period: dict, model: dict | None = None) -> dict:
    if model is None:
        model = pg_one("SELECT * FROM models WHERE id=%s AND is_active=true", (model_id,))
    if not model:
        return {}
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
        (model_id, period["from"], period["to"]),
    )
    revenue = float((row or {}).get("revenue") or 0)
    return {
        "model_id": str(model_id),
        "model_name": model.get("name") or "Модель",
        "period_from": period["from"],
        "period_to": period["to"],
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "revenue_amount": revenue,
        "payout_percent": pct,
        "total_amount": _money_round(revenue * pct),
    }


def materialize_operator_payroll_periods(operator_id: str | None = None):
    periods = previous_payroll_periods()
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
                    json.dumps(_payroll_period_payload(period, "pending", {"payroll_logic": "operator_model_percent"})),
                ),
            )


def materialize_model_payroll_periods(model_id: str | None = None):
    periods = previous_payroll_periods()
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
                    json.dumps(_payroll_period_payload(period, "pending")),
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
    for r in rows:
        payload = r.get("payload_json") or {}
        r["status"] = (
            "paid"
            if payload.get("status") == "paid"
            else payload.get("status") or ("paid" if r.get("created_by_user_id") else "pending")
        )
        r["period_label"] = payload.get("period_label") or ""
    return {"ok": True, "payroll": calc, "payouts": rows}, 200


def list_operator_payroll_payload(
    ensure_payroll_schema_fn,
    materialize_operator_periods_fn,
    list_active_operators_fn,
    to_str_fn,
    payroll_period_for_fn,
    operator_period_calc_fn,
):
    ensure_payroll_schema_fn()
    materialize_operator_periods_fn()
    ops = list_active_operators_fn()
    result = []
    current_period = payroll_period_for_fn()
    for op in ops:
        op_id = to_str_fn(op["id"])
        calc = operator_period_calc_fn(op_id, current_period, op)
        last = payroll_repo.get_last_operator_payout(op_id)
        pending = payroll_repo.get_operator_pending_summary(op_id)
        calc["last_payout"] = last
        calc["pending_payouts_count"] = int((pending or {}).get("c") or 0)
        calc["pending_payouts_total"] = float((pending or {}).get("total") or 0)
        calc["is_current_period"] = True
        result.append(calc)
    return {"ok": True, "operators": result}, 200


def operator_payout_history_payload(operator_id: str, ensure_payroll_schema_fn, materialize_operator_periods_fn):
    ensure_payroll_schema_fn()
    materialize_operator_periods_fn(operator_id)
    rows = payroll_repo.list_operator_payout_rows(operator_id, limit=100)
    for r in rows:
        payload = r.get("payload_json") or {}
        r["status"] = payload.get("status") or ("paid" if r.get("created_by_user_id") else "pending")
        r["period_label"] = payload.get("period_label") or ""
        r["paid_at"] = payload.get("paid_at")
    return {"ok": True, "payouts": rows}, 200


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
        payload["status"] = "paid"
        payload["paid_at"] = datetime.now(timezone.utc).isoformat()
        payload["paid_by_user_id"] = to_str_fn(user_id)
        paid = payroll_repo.mark_operator_payout_paid(
            payout_id=to_str_fn(row["id"]),
            user_id=user_id,
            payload_json=json.dumps(payload),
            conn=conn,
        )
    return {"ok": True, "payout": paid}, 200


def list_model_payroll_payload(
    ensure_payroll_schema_fn,
    materialize_model_periods_fn,
    to_str_fn,
    payroll_period_for_fn,
    model_period_calc_fn,
):
    ensure_payroll_schema_fn()
    materialize_model_periods_fn()
    models = payroll_repo.list_active_models()
    current_period = payroll_period_for_fn()
    result = []
    for model in models:
        model_id = to_str_fn(model["id"])
        calc = model_period_calc_fn(model_id, current_period, model)
        last = payroll_repo.get_last_model_payout(model_id)
        pending = payroll_repo.get_model_pending_summary(model_id)
        calc["last_payout"] = last
        calc["pending_payouts_count"] = int((pending or {}).get("c") or 0)
        calc["pending_payouts_total"] = float((pending or {}).get("total") or 0)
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
        payload = r.get("payload_json") or {}
        r["status"] = payout_status_fn(r)
        r["period_label"] = payload.get("period_label") or ""
        r["paid_at"] = payload.get("paid_at")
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
