"""Model service payloads."""

from datetime import datetime, timezone

from app.db.pg import pg_conn
from app.repositories import models_repo
from app.repositories.models_repo import deactivate_model, get_models_sorted, insert_model, update_model_dynamic
from app.services.payroll_service import seed_model_payroll_defaults


def get_models_payload():
    models = get_models_sorted()
    return {
        "ok": True,
        "models": models,
        "platforms": models_repo.list_platforms(),
        "model_groups": models_repo.list_model_groups(),
    }, 200


# ---- Spec items 2 + 17: page platform and model (person) grouping ----
PAGE_SETTING_KEYS = ("platform_id", "platform_name", "group_id", "group_name")
MAX_NAME_LEN = 60


def _clean_name(value) -> str:
    return " ".join(str(value or "").split())[:MAX_NAME_LEN]


def apply_page_settings(model_id: str, data: dict, user_id: str | None):
    """Sets the page's platform and model group. Returns (changes, error).

    platform_id / platform_name (created if new); group_id ("" unbinds) / group_name (created if new).
    Old entries keep pointing at the page, so they show the new platform/model at once and no history is lost.
    """
    data = data or {}
    if not any(k in data for k in PAGE_SETTING_KEYS):
        return [], None
    with pg_conn() as conn:
        cur = models_repo.get_page_settings(model_id, conn=conn)
        if not cur:
            return [], "not_found"
        platform_id, group_id = cur.get("platform_id"), cur.get("group_id")
        created_platform = ""
        if "platform_name" in data and _clean_name(data.get("platform_name")):
            name = _clean_name(data.get("platform_name"))
            row = models_repo.get_platform_by_name(name, conn=conn)
            if not row:
                row = models_repo.insert_platform(name, user_id, conn=conn)
                created_platform = (row or {}).get("name") or ""
            if not row:
                return [], "platform_not_saved"
            platform_id = row["id"]
        elif "platform_id" in data:
            pid = str(data.get("platform_id") or "").strip()
            if pid and not models_repo.get_platform(pid, conn=conn):
                return [], "platform_not_found"
            platform_id = pid or None
        if "group_name" in data and _clean_name(data.get("group_name")):
            name = _clean_name(data.get("group_name"))
            row = models_repo.get_model_group_by_name(name, conn=conn) or models_repo.insert_model_group(name, user_id, conn=conn)
            if not row:
                return [], "group_not_saved"
            group_id = row["id"]
        elif "group_id" in data:
            gid = str(data.get("group_id") or "").strip()
            if gid and not models_repo.get_model_group(gid, conn=conn):
                return [], "group_not_found"
            group_id = gid or None
        models_repo.upsert_page_settings(model_id, platform_id, group_id, conn=conn)
        new = models_repo.get_page_settings(model_id, conn=conn)
        models_repo.delete_empty_model_groups(conn=conn)
    default_platform = (models_repo.list_platforms() or [{"name": "OnlyFans"}])[0]["name"]
    changes = []
    if created_platform:
        changes.append({"setting": "platform", "subject": created_platform, "before": "", "after": created_platform})
    before_p = cur.get("platform_name") or default_platform
    after_p = new.get("platform_name") or default_platform
    if before_p != after_p:
        changes.append({"setting": "page_platform", "subject": cur["model_name"], "before": before_p, "after": after_p})
    before_g = cur.get("group_name") or ""
    after_g = new.get("group_name") or ""
    if before_g != after_g:
        changes.append({"setting": "page_group", "subject": cur["model_name"], "before": before_g, "after": after_g})
    return changes, None


def create_platform_payload(data: dict, user_id: str | None):
    name = _clean_name((data or {}).get("name"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    existing = models_repo.get_platform_by_name(name)
    if existing:
        return {"ok": True, "platform": existing, "existed": True, "changes": []}, 200
    row = models_repo.insert_platform(name, user_id)
    return {"ok": True, "platform": row, "changes": [{"setting": "platform", "subject": name, "before": "", "after": name}]}, 200


def create_model_group_payload(data: dict, user_id: str | None):
    name = _clean_name((data or {}).get("name"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    existing = models_repo.get_model_group_by_name(name)
    if existing:
        return {"ok": True, "group": existing, "existed": True}, 200
    return {"ok": True, "group": models_repo.insert_model_group(name, user_id)}, 200


def rename_model_group_payload(group_id: str, data: dict):
    name = _clean_name((data or {}).get("name"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    row = models_repo.get_model_group(group_id)
    if not row:
        return {"ok": False, "error": "not_found"}, 404
    other = models_repo.get_model_group_by_name(name)
    if other and other["id"] != row["id"]:
        return {"ok": False, "error": "name_taken"}, 409
    models_repo.rename_model_group(group_id, name)
    changes = [] if row["name"] == name else [{"setting": "model_group_name", "subject": row["name"], "before": row["name"], "after": name}]
    return {"ok": True, "changes": changes}, 200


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
    changes, err = apply_page_settings(str(m.get("id") or ""), data, actor_user_id)
    if err:
        return {"ok": False, "error": err, "model": m}, 400
    return {"ok": True, "model": m, "changes": changes}, 200


def update_model_payload(model_id: str, data: dict, actor_user_id: str | None = None):
    fields, vals = [], []
    for col in ("name", "telegram_contact", "other_contact", "note", "is_active"):
        if col in data:
            fields.append(f"{col} = %s")
            vals.append(data[col])
    has_page_settings = any(k in data for k in PAGE_SETTING_KEYS)
    if not fields and not has_page_settings:
        return {"ok": False, "error": "nothing to update"}, 400
    changes, err = apply_page_settings(model_id, data, actor_user_id)
    if err:
        return {"ok": False, "error": err}, 404 if err == "not_found" else 400
    m = update_model_dynamic(model_id=model_id, fields_sql=",".join(fields), vals=vals) if fields else None
    if m is None:
        m = next((x for x in get_models_sorted(include_inactive=True) if str(x.get("id")) == str(model_id)), None)
    return {"ok": True, "model": m, "changes": changes}, 200


def delete_model_payload(model_id: str):
    m = deactivate_model(model_id)
    if not m:
        return {"ok": False, "error": "not_found"}, 404
    return {"ok": True, "model": m}, 200
