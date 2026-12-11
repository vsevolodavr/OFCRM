"""Spec item 6: expense categories in settings.

Create, rename (also renames the category in old expenses), reorder, archive. A category with expenses is
never deleted, only archived: archived ones disappear from the expense form but stay in reports.
Renaming onto an existing category merges the two (only with merge=True, the UI asks first).
"""

from app.db.pg import pg_conn
from app.repositories import expense_category_repo as repo

MAX_NAME_LEN = 60


def _clean_name(value) -> str:
    return " ".join(str(value or "").split())[:MAX_NAME_LEN]


def _payload_row(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "sort_order": int(row.get("sort_order") or 0),
        "archived": bool(row.get("archived_at")),
        "expenses_count": int(row.get("expenses_count") or 0),
    }


def list_categories_payload():
    repo.sync_from_expenses()
    rows = repo.list_categories()
    return {"ok": True, "categories": [_payload_row(r) for r in rows]}, 200


def ensure_category(name: str, user_id: str | None = None):
    """Called when an expense is saved with a typed (maybe new) category."""
    name = _clean_name(name)
    if name:
        return repo.insert_category(name, user_id)
    return None


def create_category_payload(data: dict, user_id: str | None):
    name = _clean_name((data or {}).get("name"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    existing = repo.get_category_by_name(name)
    if existing:
        return {"ok": False, "error": "name_taken", "archived": bool(existing.get("archived_at"))}, 409
    row = repo.insert_category(name, user_id)
    if not row:
        return {"ok": False, "error": "name_taken"}, 409
    return {"ok": True, "category": _payload_row(row), "change": {"action": "create", "after": name}}, 200


def update_category_payload(category_id: str, data: dict, user_id: str | None):
    data = data or {}
    with pg_conn() as conn:
        row = repo.get_category(category_id, conn=conn, lock=True)
        if not row:
            return {"ok": False, "error": "not_found"}, 404
        changes = []
        if "name" in data:
            new_name = _clean_name(data.get("name"))
            if not new_name:
                return {"ok": False, "error": "name_required"}, 400
            old_name = row["name"]
            if new_name != old_name:
                other = repo.get_category_by_name(new_name, conn=conn)
                if other and other["id"] != row["id"]:
                    if not data.get("merge"):
                        return {
                            "ok": False,
                            "error": "name_taken",
                            "expenses_count": repo.count_expenses(old_name, conn=conn),
                        }, 409
                    moved = repo.rename_expenses(old_name, new_name, conn=conn)
                    repo.delete_category(row["id"], conn=conn)
                    changes.append({"action": "merge", "before": old_name, "after": new_name, "expenses": moved})
                    return {"ok": True, "merged_into": other["id"], "changes": changes}, 200
                moved = repo.rename_expenses(old_name, new_name, conn=conn)
                repo.rename_category(row["id"], new_name, conn=conn)
                changes.append({"action": "rename", "before": old_name, "after": new_name, "expenses": moved})
                row["name"] = new_name
        if "archived" in data:
            archived = bool(data.get("archived"))
            if archived != bool(row.get("archived_at")):
                repo.set_archived(row["id"], archived, conn=conn)
                changes.append({"action": "archive" if archived else "unarchive", "before": row["name"], "after": row["name"]})
    return {"ok": True, "changes": changes}, 200


def delete_category_payload(category_id: str):
    with pg_conn() as conn:
        row = repo.get_category(category_id, conn=conn, lock=True)
        if not row:
            return {"ok": False, "error": "not_found"}, 404
        if repo.count_expenses(row["name"], conn=conn) > 0:
            return {"ok": False, "error": "has_expenses"}, 409
        repo.delete_category(row["id"], conn=conn)
    return {"ok": True, "changes": [{"action": "delete", "before": row["name"], "after": ""}]}, 200


def reorder_categories_payload(data: dict):
    ids = [str(x) for x in ((data or {}).get("ids") or []) if str(x or "").strip()]
    if not ids:
        return {"ok": False, "error": "ids_required"}, 400
    with pg_conn() as conn:
        for idx, cid in enumerate(ids, start=1):
            repo.set_sort_order(cid, idx, conn=conn)
    return {"ok": True}, 200
