"""Spec item 2: income platforms (OnlyFans, Fansly, any new one), managed like requisites.

A platform is picked in the income form next to KPI / Crypto. The entry stays entry_type 'standard' (same money
and approval rules as OnlyFans, late income counts at once); the platform name goes to entry_subtype, empty
meaning OnlyFans. OnlyFans is the system platform: it cannot be renamed or deleted (old entries have no name).
Renaming renames old entries too. Deleting a platform with entries archives it: it leaves the form, its entries
keep the name and it can be returned.
"""

from app.db.pg import pg_conn
from app.repositories import platform_repo as repo

MAX_NAME_LEN = 40


def _clean(value) -> str:
    return " ".join(str(value or "").split())[:MAX_NAME_LEN]


def _is_system(name: str) -> bool:
    return str(name or "").strip().lower() == repo.SYSTEM_PLATFORM.lower()


def active_platforms():
    """For the income form, journal filter and analytics: [{id, name, is_system}], OnlyFans first."""
    try:
        rows = repo.list_platforms()
    except Exception:
        rows = []
    if not any(r.get("is_system") for r in rows):
        rows = [{"id": "", "name": repo.SYSTEM_PLATFORM, "is_system": True, "archived": False}] + list(rows)
    return [{"id": r["id"], "name": r["name"], "is_system": bool(r.get("is_system"))} for r in rows]


def resolve_income_platform(value):
    """entry_subtype of a 'standard' entry → (stored value, error). '' / OnlyFans → ''."""
    name = _clean(value)
    if not name or _is_system(name) or name.lower() in ("standard", "of"):
        return "", None
    row = repo.get_platform_by_name(name)
    if not row or row.get("archived"):
        return None, "platform_not_found"
    return row["name"], None


def list_platforms_payload():
    return {"ok": True, "platforms": repo.list_platforms(include_archived=True, with_counts=True)}, 200


def create_platform_payload(data: dict, user_id: str | None):
    name = _clean((data or {}).get("name"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    existing = repo.get_platform_by_name(name)
    if existing:
        return {"ok": False, "error": "name_taken", "archived": bool(existing.get("archived")), "platform": existing}, 409
    row = repo.insert_platform(name, user_id)
    if not row:
        return {"ok": False, "error": "name_taken"}, 409
    return {"ok": True, "platform": row,
            "changes": [{"setting": "platform_create", "subject": name, "before": "", "after": name}]}, 200


def update_platform_payload(platform_id: str, data: dict):
    data = data or {}
    changes = []
    with pg_conn() as conn:
        row = repo.get_platform(platform_id, conn=conn)
        if not row:
            return {"ok": False, "error": "not_found"}, 404
        if "name" in data:
            new_name = _clean(data.get("name"))
            if not new_name:
                return {"ok": False, "error": "name_required"}, 400
            if new_name != row["name"]:
                if _is_system(row["name"]) or _is_system(new_name):
                    return {"ok": False, "error": "system_platform"}, 400
                other = repo.get_platform_by_name(new_name, conn=conn)
                if other and other["id"] != row["id"]:
                    return {"ok": False, "error": "name_taken"}, 409
                repo.rename_platform(platform_id, new_name, conn=conn)
                moved = repo.rename_platform_entries(row["name"], new_name, conn=conn)
                changes.append({"setting": "platform_rename", "subject": row["name"], "before": row["name"],
                                "after": new_name, "entries": moved})
                row["name"] = new_name
        if "archived" in data and bool(data.get("archived")) != bool(row.get("archived")):
            if _is_system(row["name"]):
                return {"ok": False, "error": "system_platform"}, 400
            repo.set_archived(platform_id, bool(data.get("archived")), conn=conn)
            changes.append({"setting": "platform_delete" if data.get("archived") else "platform_restore",
                            "subject": row["name"], "before": row["name"], "after": row["name"]})
    return {"ok": True, "changes": changes}, 200


def delete_platform_payload(platform_id: str):
    """Without entries the platform is removed; with entries it is archived (entries keep its name)."""
    with pg_conn() as conn:
        row = repo.get_platform(platform_id, conn=conn)
        if not row:
            return {"ok": False, "error": "not_found"}, 404
        if _is_system(row["name"]):
            return {"ok": False, "error": "system_platform"}, 400
        used = repo.count_platform_entries(row["name"], conn=conn)
        if used:
            repo.set_archived(platform_id, True, conn=conn)
        else:
            repo.delete_platform(platform_id, conn=conn)
    return {"ok": True, "archived": bool(used), "entries_count": used,
            "changes": [{"setting": "platform_delete", "subject": row["name"], "before": row["name"], "after": ""}]}, 200
