"""Model service payloads."""

from datetime import datetime, timezone

from app.repositories import models_repo
from app.repositories.models_repo import deactivate_model, get_models_sorted, insert_model, update_model_dynamic
from app.services.payroll_service import seed_model_payroll_defaults


def get_models_payload():
    from app.services.platform_service import active_platforms

    models = get_models_sorted()
    return {
        "ok": True,
        "models": models,
        "platforms": active_platforms(),
        "model_groups": models_repo.list_model_groups(),
    }, 200


def get_deactivated_models_payload():
    models = get_models_sorted(include_inactive=True)
    return {"ok": True, "models": [m for m in models if not bool(m.get("is_active"))]}, 200


def create_model_payload(data: dict, actor_user_id: str | None = None):
    name = (data.get("name") or "").strip()
    joined_at = data.get("joined_at") or datetime.now(timezone.utc).date().isoformat()
    if not name:
        return {"ok": False, "error": "name required"}, 400
    m = insert_model(
        name=name,
        joined_at=joined_at,
        telegram_contact=data.get("telegram_contact", ""),
        other_contact=data.get("other_contact", ""),
        note=data.get("note", ""),
    )
    seed_model_payroll_defaults(str(m.get("id") or ""), actor_user_id)
    return {"ok": True, "model": m}, 200


def update_model_payload(model_id: str, data: dict, actor_user_id: str | None = None):
    fields, vals = [], []
    for col in ("name", "telegram_contact", "other_contact", "note", "is_active"):
        if col in data:
            fields.append(f"{col} = %s")
            vals.append(data[col])
    if not fields:
        return {"ok": False, "error": "nothing to update"}, 400
    m = update_model_dynamic(model_id=model_id, fields_sql=",".join(fields), vals=vals)
    return {"ok": True, "model": m}, 200


def delete_model_payload(model_id: str):
    m = deactivate_model(model_id)
    if not m:
        return {"ok": False, "error": "not_found"}, 404
    return {"ok": True, "model": m}, 200
