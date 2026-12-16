"""Spec item 27, part 4: payroll for roles (always on, no switch: owner 2026-12-11).

Per payroll period (1–15, 16–end of month, same as operators):
    amount = rate (rate, rate_percent) + percent × base revenue (rate_percent, percent)
base revenue = approved standard + alt income in the period of the agency / a team (entries of operators who were
members at that moment) / a model (all pages of the model group).
Only periods from the one in which the owner switched it on are shown (new rules never touch the past). A paid
period is stored with its amounts and never recalculated.
"""

import json
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from app.db.pg import pg_exec, pg_fetch, pg_one
from app.repositories import roles_repo
from app.services.payroll_service import _payroll_calc_bounds, payroll_period_for
from app.services.settings_log_service import record

_INCOME = "i.status='approved' AND i.entry_type IN ('standard','alt') AND i.occurred_at BETWEEN %s AND %s"


def _money(v) -> Decimal:
    return Decimal(str(v or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def enabled() -> bool:
    return True


def enabled_from() -> datetime | None:
    raw = roles_repo.get_setting("payroll_enabled_from", "")
    if not raw:
        # The first period that counts is the one in which role payroll first ran (never the past).
        mark_enabled_now()
        raw = roles_repo.get_setting("payroll_enabled_from", "")
    try:
        return datetime.fromisoformat(raw) if raw else None
    except ValueError:
        return None


def mark_enabled_now():
    """First switch-on fixes the first period that counts (the current one)."""
    if not roles_repo.get_setting("payroll_enabled_from", ""):
        roles_repo.set_setting("payroll_enabled_from", payroll_period_for()["from"].isoformat())


def base_revenue(base: str, base_id: str, period: dict) -> Decimal:
    calc_from, calc_to = _payroll_calc_bounds(period)
    if calc_to < calc_from:
        return Decimal(0)
    if base == "team":
        row = pg_one(
            f"""SELECT COALESCE(SUM(i.amount),0) AS s FROM income_entries i
                WHERE {_INCOME} AND EXISTS (
                  SELECT 1 FROM miniapp_team_members m
                  WHERE m.operator_id = i.operator_id AND m.team_id::text = %s
                    AND m.joined_at <= i.occurred_at AND (m.left_at IS NULL OR m.left_at >= i.occurred_at))""",
            (calc_from, calc_to, str(base_id)),
        )
    elif base == "model_group":
        row = pg_one(
            f"""SELECT COALESCE(SUM(i.amount),0) AS s FROM income_entries i
                JOIN miniapp_model_page_settings ps ON ps.model_id = i.model_id AND ps.group_id::text = %s
                WHERE {_INCOME}""",
            (str(base_id), calc_from, calc_to),
        )
    else:
        row = pg_one(f"SELECT COALESCE(SUM(i.amount),0) AS s FROM income_entries i WHERE {_INCOME}", (calc_from, calc_to))
    return _money((row or {}).get("s"))


def person_period_calc(role: dict, period: dict) -> dict:
    pay_type = role.get("pay_type") or "none"
    rate = _money(role.get("rate")) if pay_type in ("rate", "rate_percent") else Decimal(0)
    pct = Decimal(str(role.get("percent") or 0)) if pay_type in ("rate_percent", "percent") else Decimal(0)
    base = base_revenue(role.get("percent_base") or "agency", role.get("percent_base_id") or "", period) if pct else Decimal(0)
    percent_amount = _money(base * pct)
    return {
        "rate_amount": float(rate),
        "percent": float(pct),
        "percent_base": role.get("percent_base") or "agency",
        "base_amount": float(base),
        "percent_amount": float(percent_amount),
        "amount": float(rate + percent_amount),
    }


def _periods(count: int = 6) -> list[dict]:
    start = enabled_from()
    if not start:
        return []
    out, cur = [], payroll_period_for()
    while len(out) < count and cur["from"] >= start:
        out.append(cur)
        cur = payroll_period_for(cur["from"] - timedelta(seconds=1))
    return out


def payroll_payload():
    if not enabled():
        return {"ok": True, "enabled": False, "periods": []}, 200
    roles = {r["id"]: r for r in roles_repo.list_roles()}
    people = [p for p in roles_repo.list_people_for_payroll()
              if p.get("role_id") in roles and (roles[p["role_id"]].get("pay_type") or "none") != "none"]
    paid_rows = pg_fetch(
        """SELECT p.*, p.person_id::text AS person_id, u.display_name AS paid_by_name
           FROM miniapp_role_payouts p LEFT JOIN app_users u ON u.id = p.paid_by_user_id"""
    )
    paid = {(r["person_id"], r["period_from"]): r for r in paid_rows}
    names = {}
    for r in roles.values():
        if r.get("percent_base") == "team" and r.get("percent_base_id"):
            t = pg_one("SELECT name FROM miniapp_teams WHERE id::text=%s", (r["percent_base_id"],))
            names[r["id"]] = f"команды «{(t or {}).get('name') or '?'}»"
        elif r.get("percent_base") == "model_group" and r.get("percent_base_id"):
            gr = pg_one("SELECT name FROM miniapp_model_groups WHERE id::text=%s", (r["percent_base_id"],))
            names[r["id"]] = f"модели «{(gr or {}).get('name') or '?'}»"
        else:
            names[r["id"]] = "агентства"
    now_period = payroll_period_for()
    periods = []
    for period in _periods():
        rows, cache = [], {}
        for p in people:
            role = roles[p["role_id"]]
            stored = paid.get((p["id"], period["from"]))
            if not stored and not _counts_in(p, period):
                continue
            if stored:
                item = {
                    "rate_amount": float(stored["rate_amount"]), "percent_amount": float(stored["percent_amount"]),
                    "base_amount": float(stored["base_amount"]), "amount": float(stored["amount"]),
                    "percent": float((stored.get("payload_json") or {}).get("percent") or 0),
                    "status": "paid", "paid_at": stored["paid_at"], "paid_by_name": stored.get("paid_by_name") or "",
                    "role_name": (stored.get("payload_json") or {}).get("role_name") or role["name"],
                }
            else:
                key = (role["id"],)
                if key not in cache:
                    cache[key] = person_period_calc(role, period)
                item = {**cache[key], "status": "pending", "role_name": role["name"]}
            item.update({
                "person_id": p["id"], "name": p.get("name") or "", "telegram_username": p.get("telegram_username") or "",
                "requisites": p.get("requisites") or "", "base_label": names.get(role["id"], "агентства"),
            })
            rows.append(item)
        periods.append({
            "from": period["from"], "to": period["to"], "label": period["label"],
            "is_current": period["from"] == now_period["from"],
            "people": rows,
            "total": float(sum(_money(r["amount"]) for r in rows)),
            "pending_total": float(sum(_money(r["amount"]) for r in rows if r["status"] != "paid")),
        })
    return {"ok": True, "enabled": True, "periods": periods}, 200


def _counts_in(person: dict, period: dict) -> bool:
    """A role card counts in the periods it existed in: not before it was created, and an ended card (teamlead
    removed, card deleted) only in periods that began before the end. Re-adding a person never pays twice."""
    created = person.get("created_at")
    if created and created >= period["to"]:
        return False
    if person.get("is_active", True):
        return True
    ended = person.get("ended_at")
    return bool(ended) and period["from"] < ended


def pay_payload(person_id: str, period_from: str, user_id: str | None):
    if not enabled():
        return {"ok": False, "error": "roles_payroll_disabled"}, 409
    person = roles_repo.get_person_for_payroll(person_id)
    if not person or not person.get("role_id"):
        return {"ok": False, "error": "not_found"}, 404
    role = roles_repo.get_role(person["role_id"])
    if not role or (role.get("pay_type") or "none") == "none":
        return {"ok": False, "error": "role_without_pay"}, 400
    period = next((p for p in _periods(24) if p["from"].isoformat() == str(period_from)
                   or p["from"] == _parse_dt(period_from)), None)
    if not period or not _counts_in(person, period):
        return {"ok": False, "error": "period_not_found"}, 400
    calc = person_period_calc(role, period)
    row = pg_exec(
        """INSERT INTO miniapp_role_payouts (person_id, role_id, period_from, period_to, period_label, rate_amount,
                                             percent_amount, base_amount, amount, payload_json, paid_by_user_id)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s)
           ON CONFLICT (person_id, period_from) DO NOTHING RETURNING id::text AS id""",
        (person["id"], role["id"], period["from"], period["to"], period["label"], calc["rate_amount"],
         calc["percent_amount"], calc["base_amount"], calc["amount"],
         json.dumps({"percent": calc["percent"], "percent_base": calc["percent_base"], "role_name": role["name"]}),
         user_id),
    )
    if not row:
        return {"ok": False, "error": "already_paid"}, 409
    record("role_payout", person.get("name") or "", period["label"], f"${calc['amount']:.2f}", user_id)
    return {"ok": True, "amount": calc["amount"]}, 200


def _parse_dt(raw):
    try:
        return datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
    except ValueError:
        return None
