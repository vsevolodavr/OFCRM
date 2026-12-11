"""Spec item 17: a group = one model (person) with several pages (rows of `models`: Alex1, Alex2, ...).

Managed in Управление → Модели → "Группы": create a group by ticking pages, rename it, change its pages,
delete it (pages stay, only unbound). A page is in at most one group. Entries keep pointing at the page, so
analytics simply sums the pages of a group.
"""

from app.db.pg import pg_conn
from app.repositories import models_repo

MAX_NAME_LEN = 60


def _clean(value) -> str:
    return " ".join(str(value or "").split())[:MAX_NAME_LEN]


def _ids(value):
    out = []
    for x in value or []:
        s = str(x or "").strip()
        if s and s not in out:
            out.append(s)
    return out


def list_groups_payload():
    return {"ok": True, "groups": models_repo.list_model_groups_with_members()}, 200


def _set_members(group_id: str, group_name: str, model_ids, conn):
    """Binds exactly these pages to the group (moving them from other groups). Returns log changes."""
    changes = []
    wanted = set(model_ids)
    current = set(models_repo.group_member_ids(group_id, conn=conn))
    info = {r["model_id"]: r for r in models_repo.get_models_group_info(list(wanted | current), conn=conn)}
    missing = [m for m in wanted if m not in info]
    if missing:
        return None, "model_not_found"
    for mid in sorted(wanted - current, key=lambda x: info[x]["model_name"]):
        models_repo.set_model_group(mid, group_id, conn=conn)
        changes.append({"setting": "page_group", "subject": info[mid]["model_name"],
                        "before": info[mid].get("group_name") or "", "after": group_name})
    for mid in sorted(current - wanted, key=lambda x: info[x]["model_name"]):
        models_repo.set_model_group(mid, None, conn=conn)
        changes.append({"setting": "page_group", "subject": info[mid]["model_name"], "before": group_name, "after": ""})
    return changes, None


def create_group_payload(data: dict, user_id: str | None):
    data = data or {}
    name = _clean(data.get("name"))
    model_ids = _ids(data.get("model_ids"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    if len(model_ids) < 1:
        return {"ok": False, "error": "models_required"}, 400
    if models_repo.get_model_group_by_name(name):
        return {"ok": False, "error": "name_taken"}, 409
    with pg_conn() as conn:
        row = models_repo.insert_model_group(name, user_id, conn=conn)
        if not row:
            return {"ok": False, "error": "name_taken"}, 409
        changes, err = _set_members(row["id"], name, model_ids, conn)
        if err:
            conn.rollback()
            return {"ok": False, "error": err}, 400
        models_repo.delete_empty_model_groups(conn=conn)
    return {"ok": True, "group": row, "changes": changes}, 200


def update_group_payload(group_id: str, data: dict):
    """{name?} renames; {model_ids?} sets the exact list of pages (an empty list deletes the group)."""
    data = data or {}
    changes = []
    with pg_conn() as conn:
        row = models_repo.get_model_group(group_id, conn=conn)
        if not row:
            return {"ok": False, "error": "not_found"}, 404
        name = row["name"]
        if "name" in data:
            new_name = _clean(data.get("name"))
            if not new_name:
                return {"ok": False, "error": "name_required"}, 400
            if new_name != name:
                other = models_repo.get_model_group_by_name(new_name, conn=conn)
                if other and other["id"] != row["id"]:
                    return {"ok": False, "error": "name_taken"}, 409
                models_repo.rename_model_group(group_id, new_name, conn=conn)
                changes.append({"setting": "page_model_rename", "subject": name, "before": name, "after": new_name})
                name = new_name
        if "model_ids" in data:
            member_changes, err = _set_members(group_id, name, _ids(data.get("model_ids")), conn)
            if err:
                conn.rollback()
                return {"ok": False, "error": err}, 400
            changes += member_changes
        models_repo.delete_empty_model_groups(conn=conn)
    return {"ok": True, "changes": changes}, 200


def delete_group_payload(group_id: str):
    with pg_conn() as conn:
        row = models_repo.get_model_group(group_id, conn=conn)
        if not row:
            return {"ok": False, "error": "not_found"}, 404
        members = models_repo.get_models_group_info(models_repo.group_member_ids(group_id, conn=conn), conn=conn)
        models_repo.delete_model_group(group_id, conn=conn)
    changes = [{"setting": "page_model_delete", "subject": row["name"], "before": row["name"], "after": ""}]
    changes += [{"setting": "page_group", "subject": m["model_name"], "before": row["name"], "after": ""}
                for m in sorted(members, key=lambda x: x["model_name"])]
    return {"ok": True, "changes": changes}, 200
