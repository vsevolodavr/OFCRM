"""Shift service payloads."""

from datetime import datetime, timedelta, timezone
import json
from uuid import uuid4

from app.repositories import shift_repo


def get_shift_session_payload(is_admin: bool, operator_id: str | None):
    if is_admin:
        rows = shift_repo.list_active_shift_sessions()
        return {"ok": True, "active_sessions": rows}, 200
    if not operator_id:
        return {"ok": False, "error": "not an operator"}, 403
    row = shift_repo.get_open_shift_session(operator_id)
    return {"ok": True, "session": row, "pending_close": None}, 200


def list_shifts_payload(
    is_admin: bool,
    operator_id: str | None,
    date_from,
    date_to,
    parse_iso_date_fn,
    to_str_fn,
):
    parsed_from = parse_iso_date_fn(date_from or "")
    parsed_to = parse_iso_date_fn(date_to or "")
    if not parsed_from or not parsed_to:
        now_d = datetime.now(timezone.utc).date()
        parsed_from = now_d - timedelta(days=7)
        parsed_to = now_d + timedelta(days=35)
    if parsed_to < parsed_from:
        return {"ok": False, "error": "invalid_date_range"}, 400

    scoped_operator_id = None
    if not is_admin:
        if not operator_id:
            return {"ok": False, "error": "not an operator"}, 403
        scoped_operator_id = operator_id

    date_from_s = str(parsed_from)
    date_to_s = str(parsed_to)
    submissions = shift_repo.list_shift_submissions(date_from_s, date_to_s, scoped_operator_id)
    assignments = shift_repo.list_shift_assignments(date_from_s, date_to_s, scoped_operator_id)
    active_sessions = shift_repo.list_active_shift_sessions()
    if scoped_operator_id:
        active_sessions = [s for s in active_sessions if to_str_fn(s.get("operator_id")) == to_str_fn(scoped_operator_id)]
    worked_rows = shift_repo.list_worked_shift_dates(date_from_s, date_to_s, scoped_operator_id)
    worked_dates = [
        {"operator_id": to_str_fn(r.get("operator_id")), "shift_date": str(r.get("shift_date"))}
        for r in worked_rows
    ]
    return {
        "ok": True,
        "range": {"date_from": date_from_s, "date_to": date_to_s},
        "submissions": submissions,
        "assignments": assignments,
        "active_sessions": active_sessions,
        "worked_dates": worked_dates,
    }, 200


def submit_shift_schedule_payload(
    is_admin: bool,
    operator_id: str | None,
    user_id: str,
    data: dict,
    parse_iso_date_fn,
    shift_submission_payload_fn,
    notify_admins_fn,
):
    if is_admin or not operator_id:
        return {"ok": False, "error": "operator_required"}, 403
    raw_dates = data.get("dates") or []
    if not isinstance(raw_dates, list):
        return {"ok": False, "error": "invalid_dates"}, 400
    dates = sorted({str(x).strip() for x in raw_dates if parse_iso_date_fn(str(x).strip())})
    if not dates:
        return {"ok": False, "error": "empty_schedule"}, 400
    parsed = [parse_iso_date_fn(x) for x in dates]
    period_start = min(parsed)
    period_end = max(parsed)

    submission_id = str(uuid4())
    payload = {"dates": dates}
    row = shift_repo.create_shift_submission(
        submission_id=submission_id,
        operator_id=operator_id,
        period_start=str(period_start),
        period_end=str(period_end),
        payload_json=json.dumps(payload),
    )
    shift_repo.cancel_unapproved_shift_assignments(operator_id, str(period_start), str(period_end))
    for shift_date in dates:
        shift_repo.insert_planned_shift_assignment(
            assignment_id=str(uuid4()),
            submission_id=submission_id,
            operator_id=operator_id,
            shift_date=shift_date,
            created_by=user_id,
        )

    shift_repo.dismiss_pending_shift_notifications(operator_id)
    notif_payload = shift_submission_payload_fn(submission_id, operator_id, dates, period_start, period_end)
    op_name = notif_payload.get("operator_display_name") or "Оператор"
    body = f"Заявка на смены {str(period_start)} - {str(period_end)} ({len(dates)} дн.)"
    title = f"Смены от {op_name}"
    shift_repo.insert_shift_admin_notification(
        submission_id=submission_id,
        operator_id=operator_id,
        title=title,
        body=body,
        payload_json=json.dumps(notif_payload),
    )
    notify_admins_fn(title, body, notif_payload)
    return {"ok": True, "submission": row}, 200


def resolve_shift_submission_payload(
    submission_id: str,
    approve: bool,
    user_id: str,
    comment: str,
    insert_operator_notification_fn,
    to_str_fn,
):
    sub = shift_repo.get_shift_submission(submission_id)
    if not sub:
        return {"ok": False, "error": "not_found"}, 404
    from app.services.bonus_service import own_entry_error

    own = own_entry_error(sub.get("operator_id"), user_id)
    if own:
        return {"ok": False, "error": own}, 403
    current_status = sub.get("status")
    if approve and current_status == "approved":
        return {"ok": True, "submission": sub}, 200

    if approve:
        payload = sub.get("payload_json") or {}
        dates = payload.get("dates") or []
        row = shift_repo.approve_shift_submission(submission_id, user_id)
        if dates:
            shift_repo.cancel_other_approved_assignments(
                row.get("operator_id"),
                row.get("period_start"),
                row.get("period_end"),
                submission_id,
            )
        shift_repo.approve_assignments_for_submission(submission_id)
    else:
        row = shift_repo.reject_shift_submission(submission_id)
        shift_repo.cancel_assignments_for_submission(submission_id)

    new_status = "approved" if approve else "rejected"
    shift_repo.resolve_shift_admin_notification(submission_id, new_status)

    op_id = to_str_fn(row.get("operator_id"))
    payload = sub.get("payload_json") or {}
    dates = payload.get("dates") or []
    period_start = str(row.get("period_start") or "")
    period_end = str(row.get("period_end") or "")
    decided_at = datetime.now(timezone.utc).isoformat()
    requested_at = sub.get("submitted_at") or sub.get("created_at")
    if requested_at and hasattr(requested_at, "isoformat"):
        requested_at = requested_at.isoformat()
    kind = "shift_approved" if approve else "shift_rejected"
    title = "Смены утверждены" if approve else "Смены возвращены на правку"
    body = (
        f"Администратор утвердил смены {period_start} - {period_end}."
        if approve else
        f"Администратор вернул смены {period_start} - {period_end} на правку."
    )
    insert_operator_notification_fn(
        op_id,
        title,
        body,
        {
            "kind": kind,
            "submission_id": submission_id,
            "dates": dates,
            "period_start": period_start,
            "period_end": period_end,
            "comment": comment,
            "requested_at": requested_at,
            "decision_at": decided_at,
        },
        related_entity_type="shift_submission",
        related_entity_id=submission_id,
    )
    return {"ok": True, "submission": row}, 200


def open_shift_session_payload(is_admin: bool, operator_id: str | None, to_str_fn):
    if is_admin or not operator_id:
        return {"ok": False, "error": "operator_required"}, 403
    existing = shift_repo.get_open_shift_session(operator_id)
    if existing:
        return {"ok": True, "session": existing, "already_open": True}, 200
    today = datetime.now(timezone.utc).date().isoformat()
    assignment = shift_repo.get_approved_shift_assignment_id(operator_id, today)
    row = shift_repo.create_shift_session(
        session_id=str(uuid4()),
        operator_id=operator_id,
        shift_assignment_id=to_str_fn(assignment.get("id")) if assignment else None,
    )
    return {"ok": True, "session": row}, 200


def close_shift_session_payload(
    is_admin: bool,
    operator_id: str | None,
    screen_token: str,
    safe_token_fn,
    read_screen_meta_fn,
    to_str_fn,
):
    if is_admin or not operator_id:
        return {"ok": False, "error": "operator_required"}, 403

    token = safe_token_fn((screen_token or "").strip())
    session_row = shift_repo.get_open_shift_session(operator_id)
    if not session_row:
        return {"ok": False, "error": "shift_not_open"}, 409

    if token:
        uploaded_meta, _is_final = read_screen_meta_fn(token)
        if not uploaded_meta:
            return {"ok": False, "error": "screen_not_found"}, 400
        if to_str_fn(uploaded_meta.get("operator_id")) != to_str_fn(operator_id):
            return {"ok": False, "error": "screen_owner_mismatch"}, 400

    row = shift_repo.close_shift_session(to_str_fn(session_row["id"]), token or None)
    if row and not row.get("duration_minutes") and row.get("started_at") and row.get("ended_at"):
        try:
            row["duration_minutes"] = max(0, int((row["ended_at"] - row["started_at"]).total_seconds() // 60))
        except Exception:
            pass
    from app.services.bonus_service import on_shift_closed

    on_shift_closed(row)
    return {"ok": True, "status": "closed", "session": row}, 200
