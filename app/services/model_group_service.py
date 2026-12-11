"""Spec item 17: a group = one model (person) with several pages (rows of `models`: Alex1, Alex2, ...).

Managed in Управление → Модели: create a group by ticking pages, rename it, change its pages, delete it
(pages stay, only unbound). A page is in at most one group. Entries keep pointing at the page: the chatter
still enters income per page, everywhere else the group is the model and pages are only the detail.

Owner's rule: one payout % per group. The pages stay the payroll units (payout rows, periods, closed periods
untouched), so the group % is copied into each page's miniapp_model_payout_settings — the same row the
per-page % sheet writes — and a page joining the group gets the group %. Expenses never change the payout.
"""

from app.db.pg import pg_conn
from app.repositories import models_repo

MAX_NAME_LEN = 60


def _clean(value) -> str:
    return " ".join(str(value or "").split())[:MAX_NAME_LEN]


def _pct(value):
    """Fraction 0..1 (as the per-page % API) or None when not given. Raises ValueError when invalid."""
    if value is None or value == "":
        return None
    pct = round(float(value), 4)
    if pct < 0 or pct > 1:
        raise ValueError("invalid_percent")
    return pct


def _pct_label(pct) -> str:
    if pct is None:
        return ""
    return f"{round(float(pct) * 100, 2):g}%"


class PercentForbidden(Exception):
    """A page % would change but the user may not manage payroll."""


def _apply_group_percent(group_id: str, group_name: str, pct, user_id, conn, can_set_percent=True):
    """Copies the group % to every page of the group whose own % differs. Returns log changes."""
    if pct is None:
        return []
    member_ids = models_repo.group_member_ids(group_id, conn=conn)
    current = models_repo.get_models_payout_percent(member_ids, conn=conn)
    info = {r["model_id"]: r for r in models_repo.get_models_group_info(member_ids, conn=conn)}
    changes = []
    for mid in sorted(member_ids, key=lambda x: info.get(x, {}).get("model_name") or ""):
        before = current.get(mid)
        if before is not None and abs(float(before) - pct) < 1e-9:
            continue
        if not can_set_percent:
            raise PercentForbidden()
        models_repo.set_model_payout_percent(mid, pct, user_id, conn=conn)
        changes.append({"setting": "page_percent", "subject": info.get(mid, {}).get("model_name") or "",
                        "before": _pct_label(before), "after": _pct_label(pct)})
    return changes


def _common_percent(model_ids, conn):
    """The % all these pages share, or None when they differ or one has none."""
    pcts = models_repo.get_models_payout_percent(model_ids, conn=conn)
    values = {round(float(pcts[m]), 4) if pcts.get(m) is not None else None for m in model_ids}
    if len(values) == 1:
        return next(iter(values))
    return None


def _ids(value):
    out = []
    for x in value or []:
        s = str(x or "").strip()
        if s and s not in out:
            out.append(s)
    return out


def list_groups_payload(with_percents: bool = False):
    """Groups with their pages. with_percents (payroll access): group % and the % of every page
    (page_percents, for the model payout estimate in Аналитика → Модели); hidden otherwise."""
    groups = models_repo.list_model_groups_with_members()
    if not with_percents:
        for grp in groups:
            grp.pop("payout_percent", None)
            for m in grp.get("models") or []:
                m.pop("payout_percent", None)
        return {"ok": True, "groups": groups}, 200
    return {"ok": True, "groups": groups, "page_percents": models_repo.all_models_payout_percent()}, 200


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


_FORBIDDEN = ({"ok": False, "error": "can_manage_payroll_disabled"}, 403)


def create_group_payload(data: dict, user_id: str | None, can_set_percent: bool = True):
    data = data or {}
    name = _clean(data.get("name"))
    model_ids = _ids(data.get("model_ids"))
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    if len(model_ids) < 1:
        return {"ok": False, "error": "models_required"}, 400
    try:
        pct = _pct(data.get("payout_percent"))
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_percent"}, 400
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
        if pct is None:
            # Pages of one person normally share the %: keep it, nothing changes.
            pct = _common_percent(model_ids, conn)
        if pct is not None:
            models_repo.set_model_group_percent(row["id"], pct, conn=conn)
            changes.append({"setting": "page_model_percent", "subject": name, "before": "",
                            "after": _pct_label(pct)})
            try:
                changes += _apply_group_percent(row["id"], name, pct, user_id, conn, can_set_percent)
            except PercentForbidden:
                conn.rollback()
                return _FORBIDDEN
        models_repo.delete_empty_model_groups(conn=conn)
        row["payout_percent"] = pct
    return {"ok": True, "group": row, "changes": changes}, 200


def update_group_payload(group_id: str, data: dict, user_id: str | None = None, can_set_percent: bool = True):
    """{name?} renames; {model_ids?} sets the exact list of pages (an empty list deletes the group);
    {payout_percent?} sets the group % (copied to its pages)."""
    data = data or {}
    changes = []
    try:
        new_pct = _pct(data.get("payout_percent")) if "payout_percent" in data else None
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_percent"}, 400
    if "payout_percent" in data and new_pct is None:
        return {"ok": False, "error": "invalid_percent"}, 400
    if new_pct is not None and not can_set_percent:
        return _FORBIDDEN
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
                models_repo.rename_group_expenses(group_id, new_name, conn=conn)
                changes.append({"setting": "page_model_rename", "subject": name, "before": name, "after": new_name})
                name = new_name
        if "model_ids" in data:
            member_changes, err = _set_members(group_id, name, _ids(data.get("model_ids")), conn)
            if err:
                conn.rollback()
                return {"ok": False, "error": err}, 400
            changes += member_changes
        pct = row.get("payout_percent")
        if new_pct is not None and (pct is None or abs(float(pct) - new_pct) > 1e-9):
            models_repo.set_model_group_percent(group_id, new_pct, conn=conn)
            changes.append({"setting": "page_model_percent", "subject": name, "before": _pct_label(pct),
                            "after": _pct_label(new_pct)})
            pct = new_pct
        if pct is not None and ("model_ids" in data or new_pct is not None):
            try:
                changes += _apply_group_percent(group_id, name, float(pct), user_id, conn, can_set_percent)
            except PercentForbidden:
                conn.rollback()
                return _FORBIDDEN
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
