"""Income/expense read-side service payloads."""

import logging
import re

from app.db.date_range import inclusive_date_range_bounds
from app.repositories import income_repo
from app.services.access import resolve_scope
from app.services.admin_permissions import get_admin_permissions
from app.services.income_delete_service import can_delete_income


def list_income_payload(is_admin: bool, operator_id: str | None, date_from: str, date_to: str):
    date_from = (date_from or "").strip()
    date_to = (date_to or "").strip()
    if date_from and not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return {"ok": False, "error": "invalid_from"}, 400
    if date_to and not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return {"ok": False, "error": "invalid_to"}, 400

    where_parts: list[str] = []
    params: list = []
    start_ts, end_ts = inclusive_date_range_bounds(date_from or None, date_to or None)
    occurred_expr = "COALESCE(ie.occurred_at, ie.created_at)"
    if start_ts is not None:
        where_parts.append(f"{occurred_expr} >= %s")
        params.append(start_ts)
    if end_ts is not None:
        where_parts.append(f"{occurred_expr} < %s")
        params.append(end_ts)

    if is_admin:
        where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""
        rows = income_repo.list_income_admin(where_sql, tuple(params))
        return {"ok": True, "entries": rows}, 200

    if not operator_id:
        return {"ok": False, "error": "not an operator"}, 403
    where_parts.insert(0, "ie.operator_id = %s")
    params.insert(0, operator_id)
    where_sql = f"WHERE {' AND '.join(where_parts)}"
    rows = income_repo.list_income_operator(where_sql, tuple(params))
    return {"ok": True, "entries": rows}, 200


def list_my_pending_income_payload(is_admin: bool, operator_id: str | None):
    """Spec item 3: all of the chatter's own entries still waiting for the admin, any date."""
    if is_admin or not operator_id:
        return {"ok": True, "entries": []}, 200
    rows = income_repo.list_income_operator(
        "WHERE ie.operator_id = %s AND ie.status = 'pending_admin'", (operator_id,)
    )
    return {"ok": True, "entries": rows}, 200


def list_expenses_payload(month: str):
    month = (month or "").strip()
    where_parts: list[str] = []
    params: list[str] = []
    if month:
        if not re.match(r"^\d{4}-\d{2}$", month):
            return {"ok": False, "error": "invalid_month"}, 400
        where_parts.append("to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM') = %s")
        params.append(month)
    where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""
    rows = income_repo.list_expenses(where_sql, tuple(params))
    return {"ok": True, "expenses": rows}, 200


def create_expense_payload(data: dict, expense_id: str, user_id: str):
    try:
        amount = float(data.get("amount") or 0)
    except Exception:
        return {"ok": False, "error": "invalid_amount"}, 400
    if amount <= 0:
        return {"ok": False, "error": "amount_must_be_positive"}, 400

    expense_type = (data.get("type") or "Прочее").strip() or "Прочее"
    social = (data.get("social") or "").strip()
    model_name = (data.get("model") or "").strip()
    comment = (data.get("comment") or "").strip()
    occurred_at = (data.get("occurred_at") or "").strip()
    if occurred_at and not re.match(r"^\d{4}-\d{2}-\d{2}$", occurred_at):
        return {"ok": False, "error": "invalid_occurred_at"}, 400

    # Item 17: an expense on a model (person) = a group; model_name keeps its name for old screens.
    model_group_id = (data.get("model_group_id") or "").strip() or None
    group = None
    if model_group_id:
        from app.repositories import models_repo
        group = models_repo.get_model_group(model_group_id)
        if not group:
            return {"ok": False, "error": "model_group_not_found"}, 400
        model_name = group["name"]

    row = income_repo.create_expense(
        expense_id=expense_id,
        amount=amount,
        expense_type=expense_type,
        social=social or None,
        model_name=model_name or None,
        comment=comment or None,
        occurred_at=occurred_at or None,
        created_by_user_id=user_id,
        model_group_id=model_group_id,
    )
    if row and group:
        row = dict(row)
        row["model_group_id"] = group["id"]
        row["model_group_name"] = group["name"]
    # Spec item 6: a category typed in the expense form joins the managed list.
    try:
        from app.services.expense_category_service import ensure_category
        from app.services.settings_log_service import record
        if ensure_category(expense_type, user_id):
            record("expense_category_create", expense_type, "", expense_type, user_id)
    except Exception:
        logging.getLogger(__name__).exception("expense category upsert failed")
    return {"ok": True, "expense": row}, 200


def delete_expense_payload(expense_id: str, actor_user: dict, operator_id: str | None = None):
    scope = resolve_scope(actor_user, operator_id)
    if not scope.is_admin:
        return {"ok": False, "error": "forbidden"}, 403
    settings = get_admin_permissions(scope.user_id)
    if not can_delete_income(scope, settings):
        return {"ok": False, "error": "forbidden"}, 403
    row = income_repo.get_expense(expense_id)
    if not row:
        return {"ok": False, "error": "not_found"}, 404
    income_repo.delete_expense(expense_id)
    return {"ok": True, "expense_id": expense_id}, 200
