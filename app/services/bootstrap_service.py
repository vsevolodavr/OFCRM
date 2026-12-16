"""Aggregated bootstrap payloads for miniapp startup."""

from datetime import datetime, timezone

from app.repositories import notifications_repo
from app.services.model_service import get_models_payload
from app.services.operator_service import get_scoped_operators_payload
from app.services.goal_service import get_agency_goal_payload, get_team_goal_progress_payload
from app.services.runtime_support_service import to_str
from app.services.team_service import teams_overview_payload


def _notification_counters(scope, is_admin: bool):
    if is_admin:
        from app.services.bonus_service import hidden_queue_ids

        hidden = hidden_queue_ids(getattr(scope, "user_id", None))
        row = notifications_repo.count_new_admin_payment_notifications(hidden) or {}
        pending = int(row.get("c") or 0)
        return {"pending": pending, "require_action": pending}
    operator_id = getattr(scope, "operator_id", None)
    if not operator_id:
        return {"pending": 0, "require_action": 0}
    row = notifications_repo.count_new_operator_notifications(str(operator_id)) or {}
    pending = int(row.get("c") or 0)
    return {"pending": pending, "require_action": pending}


def bootstrap_payload(scope, *, include_notifications: bool = True):
    team_payload, team_status = teams_overview_payload(scope)
    if team_status != 200:
        return team_payload, team_status

    operators_payload, operators_status = get_scoped_operators_payload(scope)
    models_payload, models_status = get_models_payload()
    can_edit = bool(getattr(scope, "is_owner", False))
    agency_payload, agency_status = get_agency_goal_payload(can_edit=can_edit)
    agency_goal = agency_payload.get("agency_goal") if agency_status == 200 and isinstance(agency_payload, dict) else None

    role = team_payload.get("role") or "operator"
    is_admin = bool(getattr(scope, "is_admin", False) or role in ("owner", "teamlead"))
    now = datetime.now(timezone.utc).isoformat()

    progress_payload, progress_status = get_team_goal_progress_payload(to_str_fn=to_str)
    team_progress = None
    team_goal_row = None
    if progress_status == 200 and isinstance(progress_payload, dict):
        team_progress = progress_payload.get("progress")
        team_goal_row = progress_payload.get("team_goal")

    people = {
        "operators": operators_payload.get("operators", []) if operators_status == 200 else [],
        "models": models_payload.get("models", []) if models_status == 200 else [],
        "platforms": models_payload.get("platforms", []) if models_status == 200 else [],
        "model_groups": models_payload.get("model_groups", []) if models_status == 200 else [],
    }

    notifications = _notification_counters(scope, is_admin) if include_notifications else {
        "pending": 0,
        "require_action": 0,
    }
    return {
        "ok": True,
        "role": role,
        "scope": scope.to_dict() if hasattr(scope, "to_dict") else {},
        "people": people,
        "teams": team_payload,
        "goals": {
            "agency_goal": agency_goal,
            "agency_can_edit": bool(agency_payload.get("can_edit")) if agency_status == 200 and isinstance(agency_payload, dict) else can_edit,
            "team_progress": team_progress,
            "team_goal": team_goal_row,
        },
        "notifications": notifications,
        "meta": {
            "bootstrap_version": 2,
            "bootstrap_critical": not include_notifications,
            "server_time": now,
            "updated_at": now,
            "versions": {"bootstrap": 2},
        },
    }, 200
