"""Spec item 27 (owner's design): roles = position + pay, not access.

- A role has a pay rule (none / rate per payroll period / rate + % / % only, % taken from the agency, a team
  or a model) and an "app access" switch. New roles have every permission OFF.
- People hold roles. A person is either an app user (teamlead/admin account; the role's permissions are
  applied to him when the role has app access) or a card only (name, @username, requisites) without login.
- Admins, operators and the teamlead-operator pair keep their own access: the switch only decides whether a
  NEW person added with this role gets a login.
"""

from decimal import Decimal, InvalidOperation

from app.db.pg import pg_one
from app.repositories import roles_repo
from app.services.admin_permissions import ADMIN_PERMISSION_FIELDS, get_admin_permissions, upsert_admin_permissions
from app.services.settings_log_service import record

PAY_TYPES = ("none", "rate", "rate_percent", "percent")
PERCENT_BASES = ("agency", "team", "model_group")
_BASE_LABEL = {"agency": "агентства", "team": "команды", "model_group": "модели"}


def _num(raw, default="0") -> Decimal | None:
    try:
        v = Decimal(str(raw if raw not in (None, "") else default).replace(",", ".").strip())
    except (InvalidOperation, ValueError):
        return None
    return v


def _owner_ids() -> set:
    from app.services.access import OWNER_TELEGRAM_IDS

    return set(int(x) for x in OWNER_TELEGRAM_IDS)


def role_summary(role: dict | None) -> str:
    if not role:
        return ""
    pay_type = role.get("pay_type") or "none"
    rate = Decimal(str(role.get("rate") or 0)).quantize(Decimal("0.01"))
    pct = (Decimal(str(role.get("percent") or 0)) * 100).quantize(Decimal("0.01")).normalize()
    base = _BASE_LABEL.get(role.get("percent_base") or "agency", "агентства")
    if pay_type == "rate":
        text = f"ставка ${rate}"
    elif pay_type == "rate_percent":
        text = f"ставка ${rate} + {pct}% с {base}"
    elif pay_type == "percent":
        text = f"{pct}% с {base}"
    else:
        text = "без выплаты"
    return text + (" · доступ к приложению" if role.get("app_access") else "")


def _serialize_role(r: dict, with_pay: bool) -> dict:
    perms = r.get("permissions") or {}
    out = {
        "id": r["id"],
        "name": r["name"],
        "app_access": bool(r.get("app_access")),
        "permissions": {k: bool(perms.get(k, False)) for k in ADMIN_PERMISSION_FIELDS},
        "people_count": int(r.get("people_count") or 0),
    }
    if with_pay:
        out.update({
            "pay_type": r.get("pay_type") or "none",
            "rate": float(r.get("rate") or 0),
            "percent": float(r.get("percent") or 0),
            "percent_base": r.get("percent_base") or "agency",
            "percent_base_id": r.get("percent_base_id") or "",
            "summary": role_summary(r),
        })
    return out


def _parse_role(data: dict, current: dict | None, can_edit_pay: bool):
    """Returns (fields, error). Pay fields are kept from `current` when the user may not edit pay."""
    cur = current or {}
    name = str(data.get("name", cur.get("name") or "")).strip()[:60]
    if not name:
        return None, "role_name_required"
    fields = {
        "name": name,
        "pay_type": cur.get("pay_type") or "none",
        "rate": Decimal(str(cur.get("rate") or 0)),
        "percent": Decimal(str(cur.get("percent") or 0)),
        "percent_base": cur.get("percent_base") or "agency",
        "percent_base_id": cur.get("percent_base_id") or "",
        "app_access": bool(data.get("app_access", cur.get("app_access", False))),
    }
    perms_in = data.get("permissions")
    cur_perms = cur.get("permissions") or {}
    fields["permissions"] = {
        k: bool((perms_in or {}).get(k, cur_perms.get(k, False))) if isinstance(perms_in, dict) else bool(cur_perms.get(k, False))
        for k in ADMIN_PERMISSION_FIELDS
    }
    pay_keys = ("pay_type", "rate", "percent", "percent_base", "percent_base_id")
    if any(k in data for k in pay_keys):
        if not can_edit_pay:
            return None, "can_manage_payroll_disabled"
        pay_type = str(data.get("pay_type", fields["pay_type"]) or "none")
        if pay_type not in PAY_TYPES:
            return None, "invalid_pay_type"
        rate = _num(data.get("rate", fields["rate"]))
        pct = _num(data.get("percent_value"), None) if "percent_value" in data else None
        if pct is not None:
            pct = pct / 100  # UI sends percents (25 = 25%)
        else:
            pct = _num(data.get("percent", fields["percent"]))
        if rate is None or rate < 0 or rate > Decimal("1000000"):
            return None, "invalid_rate"
        if pct is None or pct < 0 or pct > 1:
            return None, "invalid_percent"
        base = str(data.get("percent_base", fields["percent_base"]) or "agency")
        if base not in PERCENT_BASES:
            return None, "invalid_percent_base"
        base_id = str(data.get("percent_base_id", fields["percent_base_id"]) or "").strip()
        if pay_type in ("rate_percent", "percent") and base != "agency" and not base_id:
            return None, "percent_base_id_required"
        if pay_type in ("none", "rate"):
            pct, base, base_id = Decimal(0), "agency", ""
        if pay_type in ("none", "percent"):
            rate = Decimal(0)
        fields.update({
            "pay_type": pay_type,
            "rate": rate.quantize(Decimal("0.01")),
            "percent": pct.quantize(Decimal("0.0001")),
            "percent_base": base,
            "percent_base_id": base_id if base != "agency" else "",
        })
    return fields, None


def _apply_role_permissions(role: dict, actor_user_id: str | None, user_id: str | None = None, only_keys=None):
    """Role with app access: its permissions become the permissions of its teamlead accounts (never the owner).
    only_keys: when a role is edited, only the permissions changed in the role are pushed, so what was set by
    hand in a teamlead's card for the other permissions stays."""
    if not role or not role.get("app_access"):
        return
    owners = _owner_ids()
    perms = role.get("permissions") or {}
    keys = [k for k in ADMIN_PERMISSION_FIELDS if only_keys is None or k in only_keys]
    if not keys:
        return
    for h in roles_repo.role_holders_with_access(role["id"]):
        if user_id and h["user_id"] != str(user_id):
            continue
        if int(h.get("telegram_id") or 0) in owners:
            continue
        cur = get_admin_permissions(h["user_id"])
        cur.update({k: bool(perms.get(k, False)) for k in keys})
        upsert_admin_permissions(h["user_id"], cur, actor_user_id)


def apply_user_role_permissions(user_id: str, actor_user_id: str | None):
    """A teamlead (re)added to admins who still holds a role with app access gets the role's permissions."""
    person = roles_repo.get_person_by_user(str(user_id))
    role = roles_repo.get_role(person["role_id"]) if person and person.get("role_id") else None
    if role:
        _apply_role_permissions(role, actor_user_id, str(user_id))
        _sync_role_team_lead(role, str(user_id), actor_user_id)


def _role_team_id(role: dict | None) -> str:
    """Team of a role that gives app access and pays a % of a team (e.g. «Тимлидер тигр» -> TIGER)."""
    if not role or not role.get("app_access") or role.get("percent_base") != "team":
        return ""
    return str(role.get("percent_base_id") or "")


def _sync_role_team_lead(role: dict | None, user_id: str | None = None, actor_user_id: str | None = None):
    """A teamlead with such a role leads that team: he is added to the team's teamleads (others stay)."""
    from app.repositories.teams_repo import set_team_lead

    team_id = _role_team_id(role)
    if not team_id:
        return
    for h in roles_repo.role_holders_with_access(role["id"]):
        if user_id and h["user_id"] != str(user_id):
            continue
        if set_team_lead(team_id, h["user_id"], True):
            t = pg_one("SELECT name FROM miniapp_teams WHERE id::text=%s", (team_id,)) or {}
            u = pg_one("SELECT display_name FROM app_users WHERE id::text=%s", (h["user_id"],)) or {}
            record("team_lead", t.get("name") or "", "", f"{u.get('display_name') or ''} (роль {role['name']})",
                   actor_user_id)


def sync_all_role_team_leads() -> int:
    """Once (migration): every current holder of a team role with app access leads that team."""
    n = 0
    for r in roles_repo.list_roles():
        if _role_team_id(r):
            before = len(roles_repo.role_holders_with_access(r["id"]))
            _sync_role_team_lead(r)
            n += before
    return n


def list_payload(with_pay: bool):
    roles = [_serialize_role(r, with_pay) for r in roles_repo.list_roles()]
    names = {r["id"]: r["name"] for r in roles}
    people = []
    for p in roles_repo.list_people():
        people.append({
            "id": p["id"],
            "role_id": p.get("role_id") if p.get("role_id") in names else None,
            "role_name": names.get(p.get("role_id") or "", ""),
            "user_id": p.get("user_id"),
            "has_login": bool(p.get("user_id")),
            "name": p.get("name") or "",
            "telegram_username": (p.get("telegram_username") or "").lstrip("@"),
            "telegram_id": p.get("telegram_id"),
            "requisites": (p.get("requisites") or "") if with_pay else "",
            "note": p.get("note") or "",
        })
    return {
        "ok": True,
        "roles": roles,
        "people": people,
        "can_edit_pay": with_pay,
        "roles_payroll_enabled": True,
    }, 200


def create_role_payload(data: dict, user_id: str | None, can_edit_pay: bool):
    fields, err = _parse_role(data or {}, None, can_edit_pay)
    if err:
        return {"ok": False, "error": err}, (403 if err == "can_manage_payroll_disabled" else 400)
    if roles_repo.role_name_taken(fields["name"]):
        return {"ok": False, "error": "role_name_taken"}, 409
    row = roles_repo.insert_role(fields)
    role = roles_repo.get_role(row["id"])
    record("role_create", fields["name"], "", role_summary(role), user_id)
    return {"ok": True, "role": _serialize_role(role, can_edit_pay)}, 200


def update_role_payload(role_id: str, data: dict, user_id: str | None, can_edit_pay: bool):
    cur = roles_repo.get_role(role_id)
    if not cur:
        return {"ok": False, "error": "not_found"}, 404
    fields, err = _parse_role(data or {}, cur, can_edit_pay)
    if err:
        return {"ok": False, "error": err}, (403 if err == "can_manage_payroll_disabled" else 400)
    if roles_repo.role_name_taken(fields["name"], role_id):
        return {"ok": False, "error": "role_name_taken"}, 409
    roles_repo.update_role(role_id, fields)
    role = roles_repo.get_role(role_id)
    before, after = role_summary(cur), role_summary(role)
    if cur["name"] != role["name"]:
        record("role_update", cur["name"], cur["name"], role["name"], user_id)
    if before != after:
        record("role_update", role["name"], before, after, user_id)
    old_p, new_p = cur.get("permissions") or {}, role.get("permissions") or {}
    if not cur.get("app_access") and role.get("app_access"):
        _apply_role_permissions(role, user_id)
    elif old_p != new_p:
        changed = [k for k in ADMIN_PERMISSION_FIELDS if bool(old_p.get(k, False)) != bool(new_p.get(k, False))]
        _apply_role_permissions(role, user_id, only_keys=changed)
    if _role_team_id(role) and (_role_team_id(role) != _role_team_id(cur)):
        _sync_role_team_lead(role, None, user_id)
    return {"ok": True, "role": _serialize_role(role, can_edit_pay)}, 200


def delete_role_payload(role_id: str, user_id: str | None):
    cur = roles_repo.get_role(role_id)
    if not cur:
        return {"ok": False, "error": "not_found"}, 404
    roles_repo.deactivate_role(role_id)
    record("role_delete", cur["name"], role_summary(cur), "", user_id)
    return {"ok": True}, 200


def _role_or_none(role_id):
    if not role_id:
        return None, None
    role = roles_repo.get_role(role_id)
    return role, (None if role else "role_not_found")


def create_person_payload(data: dict, user_id: str | None, can_edit_pay: bool):
    """Card-only person (no login). People with a login are added as teamleads and then get a role."""
    data = data or {}
    name = str(data.get("name") or "").strip()[:80]
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    role, err = _role_or_none(data.get("role_id"))
    if err:
        return {"ok": False, "error": err}, 400
    username = str(data.get("telegram_username") or "").strip().lstrip("@")[:64]
    requisites = str(data.get("requisites") or "").strip()[:300] if can_edit_pay else ""
    note = str(data.get("note") or "").strip()[:300]
    row = roles_repo.insert_person(role["id"] if role else None, None, name, username, requisites, note)
    record("role_person", name, "", role["name"] if role else "без роли", user_id)
    return {"ok": True, "person_id": row["id"]}, 200


def update_person_payload(person_id: str, data: dict, user_id: str | None, can_edit_pay: bool):
    cur = roles_repo.get_person(person_id)
    if not cur:
        return {"ok": False, "error": "not_found"}, 404
    data = data or {}
    fields = {}
    if not cur.get("user_id"):
        if "name" in data:
            name = str(data.get("name") or "").strip()[:80]
            if not name:
                return {"ok": False, "error": "name_required"}, 400
            fields["name"] = name
        if "telegram_username" in data:
            fields["telegram_username"] = str(data.get("telegram_username") or "").strip().lstrip("@")[:64]
    if "requisites" in data:
        if not can_edit_pay:
            return {"ok": False, "error": "can_manage_payroll_disabled"}, 403
        fields["requisites"] = str(data.get("requisites") or "").strip()[:300]
    if "note" in data:
        fields["note"] = str(data.get("note") or "").strip()[:300]
    if "role_id" in data:
        role, err = _role_or_none(data.get("role_id"))
        if err:
            return {"ok": False, "error": err}, 400
        new_id = role["id"] if role else None
        if new_id != cur.get("role_id"):
            fields["role_id"] = new_id
            old = roles_repo.get_role(cur["role_id"]) if cur.get("role_id") else None
            record("role_assign", cur.get("name") or "", old["name"] if old else "", role["name"] if role else "", user_id)
    if fields:
        roles_repo.update_person(person_id, fields)
    if fields.get("role_id") and cur.get("user_id"):
        role = roles_repo.get_role(fields["role_id"])
        _apply_role_permissions(role, user_id, cur["user_id"])
        _sync_role_team_lead(role, cur["user_id"], user_id)
    return {"ok": True}, 200


def delete_person_payload(person_id: str, user_id: str | None):
    """Removes the card / role link. A login account (teamlead) is NOT deleted here."""
    cur = roles_repo.get_person(person_id)
    if not cur:
        return {"ok": False, "error": "not_found"}, 404
    roles_repo.deactivate_person(person_id)
    record("role_person", cur.get("name") or "", "есть", "", user_id)
    return {"ok": True}, 200


def assign_user_role_payload(target_user_id: str, role_id, user_id: str | None):
    """Give a teamlead (admin account) a role, or take it away (role_id empty)."""
    from app.db.pg import pg_one

    u = pg_one("SELECT id::text AS id, role, display_name, username FROM app_users WHERE id::text=%s",
               (str(target_user_id),))
    if not u or u.get("role") != "admin":
        return {"ok": False, "error": "not_admin"}, 400
    role, err = _role_or_none(role_id)
    if err:
        return {"ok": False, "error": err}, 400
    person = roles_repo.get_person_by_user(u["id"])
    if not person:
        if not role:
            return {"ok": True}, 200
        roles_repo.insert_person(role["id"], u["id"], u.get("display_name") or "", u.get("username") or "", "", "")
        record("role_assign", u.get("display_name") or "", "", role["name"], user_id)
        _apply_role_permissions(role, user_id, u["id"])
        _sync_role_team_lead(role, u["id"], user_id)
        return {"ok": True}, 200
    return update_person_payload(person["id"], {"role_id": role["id"] if role else None}, user_id, True)


def set_payroll_enabled_payload(enabled: bool, user_id: str | None):
    before = roles_repo.get_setting("payroll_enabled", "0") == "1"
    roles_repo.set_setting("payroll_enabled", "1" if enabled else "0")
    if enabled:
        from app.services.role_payroll_service import mark_enabled_now

        mark_enabled_now()
    if before != bool(enabled):
        record("role_payroll", "ЗП по ролям", "вкл" if before else "выкл", "вкл" if enabled else "выкл", user_id)
    return {"ok": True, "roles_payroll_enabled": bool(enabled)}, 200
