"""Spec items 4 and 24: commission, manual bonuses and deductions of an operator payout.

Order of the calculation (spec, section "ЗП и выплаты"):
    salary (income x %) + bonuses = accrued
    accrued x commission % (unless the person is "Без комиссии") = commission
    accrued - commission - deductions = to pay

* The agency commission % is a setting (default 0 = no change for anybody).
* A pending payout uses today's % and flag; when it is paid both are frozen in its payload, so changing
  the setting later never recalculates a paid payout.
* Manual bonuses/deductions live in the payout payload (``extras``), each with an amount and a reason.
  They can be added/removed only while the payout is pending.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4

from app.db.pg import pg_conn, pg_exec, pg_fetch, pg_one

log = logging.getLogger(__name__)

MAX_COMMISSION_PCT = 50.0
MAX_EXTRA_AMOUNT = 1_000_000.0
MAX_NOTE_LEN = 120


def money(value) -> float:
    try:
        return float(Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    except Exception:
        return 0.0


def _payload(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


# ---------------------------------------------------------------- settings

# Payroll lists decorate many payouts at once: settings and flags are read once per few seconds,
# and the cache is dropped on every change made through this module.
_CACHE: dict = {}
_CACHE_TTL = 5.0


def _cached(key, loader):
    import time

    hit = _CACHE.get(key)
    now = time.monotonic()
    if hit and now - hit[0] < _CACHE_TTL:
        return hit[1]
    value = loader()
    _CACHE[key] = (now, value)
    return value


def clear_cache():
    _CACHE.clear()


def get_setting(key: str, default: str = "") -> str:
    return _cached(("setting", key, default), lambda: _get_setting_db(key, default))


def _get_setting_db(key: str, default: str = "") -> str:
    try:
        row = pg_one("SELECT value FROM miniapp_payroll_settings WHERE key=%s", (key,))
    except Exception:
        return default
    return row["value"] if row else default


def set_setting(key: str, value: str, user_id: str | None = None, conn=None):
    clear_cache()
    return pg_exec(
        """INSERT INTO miniapp_payroll_settings(key, value, updated_by_user_id) VALUES (%s,%s,%s)
           ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(),
               updated_by_user_id=EXCLUDED.updated_by_user_id""",
        (key, value, user_id or None),
        conn=conn,
    )


def commission_pct() -> float:
    try:
        pct = float(get_setting("commission_pct", "0") or 0)
    except (TypeError, ValueError):
        return 0.0
    return max(0.0, min(MAX_COMMISSION_PCT, pct))


def split_any_team_enabled() -> bool:
    """Spec item 11: a payment can always be split with any operator of the agency (no switch, owner 2026-12-11)."""
    return True


def operator_flags(operator_ids) -> dict[str, dict]:
    ids = [str(x) for x in (operator_ids or []) if x]
    if not ids:
        return {}
    try:
        rows = pg_fetch(
            """SELECT operator_id::text AS operator_id, no_commission, payout_requisites
               FROM miniapp_operator_payroll_settings WHERE operator_id::text = ANY(%s)""",
            (ids,),
        )
    except Exception:
        return {}
    return {r["operator_id"]: r for r in rows or []}


def _all_flags() -> dict[str, dict]:
    try:
        rows = pg_fetch(
            """SELECT operator_id::text AS operator_id, no_commission, payout_requisites
               FROM miniapp_operator_payroll_settings"""
        )
    except Exception:
        return {}
    return {r["operator_id"]: r for r in rows or []}


def operator_flag(operator_id: str) -> dict:
    flags = _cached(("flags",), _all_flags)
    return flags.get(str(operator_id)) or {"no_commission": False, "payout_requisites": ""}


# ---------------------------------------------------------------- calculation

def extras_of(payload: dict) -> list[dict]:
    out = []
    for e in (payload or {}).get("extras") or []:
        if not isinstance(e, dict):
            continue
        kind = e.get("kind")
        if kind not in ("bonus", "deduction"):
            continue
        out.append({
            "id": str(e.get("id") or ""),
            "kind": kind,
            "amount": money(e.get("amount")),
            "note": str(e.get("note") or ""),
            "at": e.get("at") or "",
        })
    return out


def kpi_bonus_for(payload: dict, operator_id: str | None, period) -> tuple[float, float]:
    """Spec item 9: Tiger Bonus and fixation bonus of the payout (frozen when paid)."""
    payload = payload or {}
    if "kpi_tiger_bonus" in payload:
        return money(payload.get("kpi_tiger_bonus")), money(payload.get("kpi_fix_bonus"))
    if not operator_id or not period or not period[0] or payload.get("period_kind") == "semimonthly_adjustment":
        return 0.0, 0.0
    try:
        from app.services.bonus_service import payroll_bonus

        b = payroll_bonus(str(operator_id), period[0], period[1])
        return money(b.get("tiger")), money(b.get("fix"))
    except Exception:
        log.exception("kpi bonus failed")
        return 0.0, 0.0


def calc_payout(base: float, bonus: float, payload: dict, *, operator_id: str | None,
                flag: dict | None = None, pct: float | None = None, period=None) -> dict:
    """Amounts of one operator payout. ``bonus`` is the old single bonus (kept as is).
    ``period`` = (period_from, period_to) adds the item-9 bonuses of that period."""
    payload = payload or {}
    extras = extras_of(payload)
    manual_bonus = money(sum(e["amount"] for e in extras if e["kind"] == "bonus"))
    deductions = money(sum(e["amount"] for e in extras if e["kind"] == "deduction"))
    tiger_bonus, fix_bonus = kpi_bonus_for(payload, operator_id, period)
    kpi_bonus = money(tiger_bonus + fix_bonus)
    salary = money(base)
    accrued = money(salary + money(bonus) + manual_bonus + kpi_bonus)
    if "commission_pct" in payload:  # frozen when the payout was paid
        try:
            used_pct = float(payload.get("commission_pct") or 0)
        except (TypeError, ValueError):
            used_pct = 0.0
        no_commission = bool(payload.get("no_commission"))
    else:
        used_pct = commission_pct() if pct is None else float(pct)
        if flag is None:
            flag = operator_flag(operator_id) if operator_id else {}
        no_commission = bool((flag or {}).get("no_commission"))
    if no_commission:
        used_pct = 0.0
    commission = money(accrued * used_pct / 100.0) if used_pct > 0 else 0.0
    payable = money(accrued - commission - deductions)
    return {
        "salary_amount": salary,
        "manual_bonus_amount": manual_bonus,
        "bonuses_total": money(money(bonus) + manual_bonus + kpi_bonus),
        "kpi_tiger_bonus": tiger_bonus,
        "kpi_fix_bonus": fix_bonus,
        "kpi_bonus": kpi_bonus,
        "accrued_amount": accrued,
        "commission_pct": used_pct,
        "no_commission": no_commission,
        "commission_amount": commission,
        "deductions_amount": deductions,
        "payable_amount": payable,
        "extras": extras,
    }


def row_period(row: dict):
    return (row.get("period_from"), row.get("period_to")) if row else None


def freeze_on_pay(payload: dict, calc: dict) -> dict:
    """Payload of a payout that is being paid: commission % and amounts are stored with it."""
    payload = dict(payload or {})
    payload["commission_pct"] = calc["commission_pct"]
    payload["no_commission"] = bool(calc["no_commission"])
    payload["commission_amount"] = calc["commission_amount"]
    payload["deductions_amount"] = calc["deductions_amount"]
    payload["manual_bonus_amount"] = calc["manual_bonus_amount"]
    payload["accrued_amount"] = calc["accrued_amount"]
    payload["payable_amount"] = calc["payable_amount"]
    payload["kpi_tiger_bonus"] = calc.get("kpi_tiger_bonus", 0.0)
    payload["kpi_fix_bonus"] = calc.get("kpi_fix_bonus", 0.0)
    return payload


# ---------------------------------------------------------------- admin actions

def _status(row: dict) -> str:
    payload = _payload(row.get("payload_json"))
    return payload.get("status") or ("paid" if row.get("created_by_user_id") else "pending")


def add_extra_payload(operator_id: str, payout_id: str, data: dict, user_id: str):
    kind = str((data or {}).get("kind") or "").strip()
    if kind not in ("bonus", "deduction"):
        return {"ok": False, "error": "invalid_kind"}, 400
    try:
        amount = money(float(str((data or {}).get("amount") or 0).replace(",", ".")))
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_amount"}, 400
    if amount <= 0 or amount > MAX_EXTRA_AMOUNT:
        return {"ok": False, "error": "invalid_amount"}, 400
    note = " ".join(str((data or {}).get("note") or "").split())[:MAX_NOTE_LEN]
    if not note:
        return {"ok": False, "error": "note_required"}, 400
    with pg_conn() as conn:
        row = pg_one(
            "SELECT * FROM miniapp_operator_payouts WHERE id::text=%s AND operator_id::text=%s FOR UPDATE",
            (str(payout_id), str(operator_id)),
            conn=conn,
        )
        if not row:
            return {"ok": False, "error": "payout_not_found"}, 404
        if _status(row) == "paid":
            return {"ok": False, "error": "already_paid"}, 409
        payload = _payload(row.get("payload_json"))
        extras = list(payload.get("extras") or [])
        extra = {
            "id": uuid4().hex[:12],
            "kind": kind,
            "amount": amount,
            "note": note,
            "at": datetime.now(timezone.utc).isoformat(),
            "by": str(user_id or ""),
        }
        extras.append(extra)
        payload["extras"] = extras
        _save_payload_and_total(row, payload, conn)
        _log(user_id, operator_id, f"payout_{kind}", "", f"{amount:.2f} · {note}", conn)
    return {"ok": True, "extra": extra}, 200


def remove_extra_payload(operator_id: str, payout_id: str, extra_id: str, user_id: str):
    with pg_conn() as conn:
        row = pg_one(
            "SELECT * FROM miniapp_operator_payouts WHERE id::text=%s AND operator_id::text=%s FOR UPDATE",
            (str(payout_id), str(operator_id)),
            conn=conn,
        )
        if not row:
            return {"ok": False, "error": "payout_not_found"}, 404
        if _status(row) == "paid":
            return {"ok": False, "error": "already_paid"}, 409
        payload = _payload(row.get("payload_json"))
        extras = list(payload.get("extras") or [])
        removed = [e for e in extras if str(e.get("id")) == str(extra_id)]
        if not removed:
            return {"ok": False, "error": "extra_not_found"}, 404
        payload["extras"] = [e for e in extras if str(e.get("id")) != str(extra_id)]
        _save_payload_and_total(row, payload, conn)
        r = removed[0]
        _log(user_id, operator_id, f"payout_{r.get('kind')}", f"{money(r.get('amount')):.2f} · {r.get('note') or ''}", "", conn)
    return {"ok": True}, 200


def _save_payload_and_total(row: dict, payload: dict, conn):
    """Keep total_amount = what is paid out (same rule as the payroll refresh)."""
    calc = calc_payout(float(row.get("base_amount") or 0), float(row.get("bonus_amount") or 0), payload,
                       operator_id=str(row.get("operator_id") or ""), period=row_period(row))
    pg_exec(
        "UPDATE miniapp_operator_payouts SET payload_json=%s::jsonb, total_amount=%s WHERE id=%s",
        (json.dumps(payload), calc["payable_amount"], str(row["id"])),
        conn=conn,
    )


def refresh_pending_totals(operator_id: str | None = None) -> int:
    """After the commission % or a "Без комиссии" flag changed: stored total_amount of pending payouts
    follows (paid payouts are never touched)."""
    clear_cache()
    sql = """SELECT * FROM miniapp_operator_payouts
             WHERE COALESCE(payload_json->>'status', CASE WHEN created_by_user_id IS NULL THEN 'pending' ELSE 'paid' END) <> 'paid'"""
    params: tuple = ()
    if operator_id:
        sql += " AND operator_id::text=%s"
        params = (str(operator_id),)
    n = 0
    with pg_conn() as conn:
        for row in pg_fetch(sql, params, conn=conn) or []:
            _save_payload_and_total(row, _payload(row.get("payload_json")), conn)
            n += 1
    return n


def _log(user_id, operator_id, setting, before, after, conn=None):
    try:
        from app.services.settings_log_service import record

        name_row = pg_one(
            """SELECT COALESCE(o.display_name, u.display_name, o.telegram_username, 'Оператор') AS name
               FROM operators o LEFT JOIN app_users u ON u.id=o.user_id WHERE o.id::text=%s""",
            (str(operator_id),),
        ) or {}
        record(setting, name_row.get("name") or "", before, after, user_id)
    except Exception:
        pass


def settings_payload():
    return {
        "ok": True,
        "commission_pct": commission_pct(),
    }, 200


def update_settings_payload(data: dict, user_id: str):
    data = data or {}
    changes = []
    if "commission_pct" in data:
        try:
            pct = float(str(data.get("commission_pct") or 0).replace(",", "."))
        except (TypeError, ValueError):
            return {"ok": False, "error": "invalid_commission_pct"}, 400
        if pct < 0 or pct > MAX_COMMISSION_PCT:
            return {"ok": False, "error": "invalid_commission_pct"}, 400
        pct = round(pct, 2)
        before = commission_pct()
        if before != pct:
            set_setting("commission_pct", f"{pct:g}", user_id)
            changes.append(("commission_pct", "Комиссия с выплаты", f"{before:g}%", f"{pct:g}%"))
    if any(c[0] == "commission_pct" for c in changes):
        refresh_pending_totals()
    for setting, subject, b, a in changes:
        try:
            from app.services.settings_log_service import record

            record(setting, subject, b, a, user_id)
        except Exception:
            pass
    return settings_payload()


def update_operator_flags_payload(operator_id: str, data: dict, user_id: str):
    data = data or {}
    if not pg_one("SELECT 1 AS x FROM operators WHERE id::text=%s", (str(operator_id),)):
        return {"ok": False, "error": "operator_not_found"}, 404
    current = operator_flag(operator_id)
    no_commission = bool(data["no_commission"]) if "no_commission" in data else bool(current.get("no_commission"))
    requisites = current.get("payout_requisites") or ""
    if "payout_requisites" in data:
        requisites = str(data.get("payout_requisites") or "").strip()[:500]
    clear_cache()
    pg_exec(
        """INSERT INTO miniapp_operator_payroll_settings(operator_id, no_commission, payout_requisites)
           VALUES (%s,%s,%s)
           ON CONFLICT (operator_id) DO UPDATE SET no_commission=EXCLUDED.no_commission,
               payout_requisites=EXCLUDED.payout_requisites, updated_at=now()""",
        (str(operator_id), no_commission, requisites),
    )
    if bool(current.get("no_commission")) != no_commission:
        refresh_pending_totals(operator_id)
        _log(user_id, operator_id, "commission_operator", "да" if current.get("no_commission") else "нет",
             "да" if no_commission else "нет")
    if (current.get("payout_requisites") or "") != requisites:
        _log(user_id, operator_id, "payout_requisites", "", "изменены")
    return {"ok": True, "no_commission": no_commission, "payout_requisites": requisites}, 200


# ---------------------------------------------------------------- "Отправить расчёт" (spec item 24)

def fmt_money(value) -> str:
    """$1 222,10: space between thousands, two decimals, comma."""
    v = money(value)
    sign = "-" if v < 0 else ""
    whole, cents = f"{abs(v):.2f}".split(".")
    groups = []
    while len(whole) > 3:
        groups.insert(0, whole[-3:])
        whole = whole[:-3]
    groups.insert(0, whole)
    return f"{sign}${' '.join(groups)},{cents}"


def fmt_pct(value) -> str:
    v = round(float(value or 0), 2)
    return (f"{v:.2f}".rstrip("0").rstrip(".")).replace(".", ",")


def _period_text(period_from, period_to) -> str:
    from app.services.payroll_service import payroll_timezone

    tz = payroll_timezone()

    def local(d):
        if isinstance(d, datetime):
            return d.astimezone(tz) if d.tzinfo else d
        return d

    a, b = local(period_from), local(period_to)
    if not a or not b:
        return ""
    if (a.month, a.year) == (b.month, b.year):
        return f"{a.day:02d}-{b.day:02d}.{b.month:02d}.{b.year}"
    return f"{a.day:02d}.{a.month:02d}-{b.day:02d}.{b.month:02d}.{b.year}"


def build_payout_message(*, name: str, period: str, revenue: float, by_source: list[tuple[str, float]],
                         percents: list[float], calc: dict, old_bonus: float, requisites: str,
                         role: tuple[str, float] | None = None) -> str:
    lines = [f"Привет, {name}! 👋", f"Завтра выплачиваю зарплату за период {period}.", ""]
    lines.append(f"Всего внесено: {fmt_money(revenue)}")
    parts = [f"{label}: {fmt_money(amount)}" for label, amount in by_source if money(amount) > 0]
    if parts:
        lines.append(" | ".join(parts))
    pcts = sorted({round(p * 100, 2) for p in percents if p > 0})
    if pcts:
        lines.append(f"Процент: {' / '.join(fmt_pct(p) + '%' for p in pcts)}")
    lines.append(f"Зарплата: {fmt_money(calc['salary_amount'])}")
    if money(old_bonus) > 0:
        lines.append(f"Бонус: +{fmt_money(old_bonus)}")
    if money(calc.get("kpi_tiger_bonus")) > 0:
        lines.append(f"Tiger Bonus: +{fmt_money(calc['kpi_tiger_bonus'])}")
    if money(calc.get("kpi_fix_bonus")) > 0:
        lines.append(f"Бонус за закрепы: +{fmt_money(calc['kpi_fix_bonus'])}")
    for e in calc["extras"]:
        if e["kind"] == "bonus":
            lines.append(f"Бонус ({e['note']}): +{fmt_money(e['amount'])}")
    if calc["commission_amount"] > 0:
        lines.append(f"Комиссия {fmt_pct(calc['commission_pct'])}%: −{fmt_money(calc['commission_amount'])}")
    for e in calc["extras"]:
        if e["kind"] == "deduction":
            lines.append(f"Вычет ({e['note']}): −{fmt_money(e['amount'])}")
    payable = calc["payable_amount"]
    if role and money(role[1]) > 0:  # teamlead who is also a chatter: role pay of the same period (owner, 2026-12-16)
        lines.append(f"Роль «{role[0]}»: +{fmt_money(role[1])}")
        payable = money(payable) + money(role[1])
    lines.append(f"К выплате: {fmt_money(payable)}")
    req = (requisites or "").strip()
    if req:
        lines += ["", "Реквизиты:", req]
    lines += ["", "Если всё верно, поставь «+» ✅"]
    return "\n".join(lines)


def _role_for_message(operator_id: str, row: dict):
    try:
        from app.services.role_payroll_service import period_key, role_pay_for_operator

        info = role_pay_for_operator(operator_id) or {}
        item = (info.get("periods") or {}).get(period_key(row.get("period_from")))
        return (item["role_name"], float(item["amount"])) if item and float(item["amount"] or 0) > 0 else None
    except Exception:
        return None


def payout_message_payload(operator_id: str, payout_id: str):
    from app.services.payroll_service import (
        _decorate_payout_row,
        _payload_dict,
        _payroll_calc_bounds,
        operator_period_calc,
    )

    row = pg_one(
        "SELECT * FROM miniapp_operator_payouts WHERE id::text=%s AND operator_id::text=%s",
        (str(payout_id), str(operator_id)),
    )
    if not row:
        return {"ok": False, "error": "payout_not_found"}, 404
    op = pg_one(
        """SELECT o.*, COALESCE(o.display_name, u.display_name, o.telegram_username, 'Оператор') AS operator_name,
                  COALESCE(o.telegram_username, '') AS username
           FROM operators o LEFT JOIN app_users u ON u.id=o.user_id WHERE o.id::text=%s""",
        (str(operator_id),),
    ) or {}
    payload = _payload_dict(row.get("payload_json"))
    period = {"from": row.get("period_from"), "to": row.get("period_to"),
              "label": payload.get("period_label") or "", "period_no": payload.get("period_no") or 0}
    pcalc = operator_period_calc(str(operator_id), period, op)
    decorated = _decorate_payout_row(row, op=op, calc=pcalc)
    calc = calc_payout(float(decorated.get("base_amount") or 0), float(decorated.get("bonus_amount") or 0),
                       payload, operator_id=str(operator_id), period=row_period(row))
    old_bonus = float(decorated.get("bonus_amount") or 0)
    calc_from, calc_to = _payroll_calc_bounds(period)
    rows = pg_fetch(
        """SELECT CASE WHEN entry_type='alt' THEN 'Crypto'
                       ELSE COALESCE(NULLIF(TRIM(entry_subtype), ''), 'OnlyFans') END AS label,
                  SUM(amount) AS amount
           FROM income_entries
           WHERE operator_id=%s AND status='approved' AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s
           GROUP BY 1""",
        (str(operator_id), calc_from, calc_to),
    ) or []
    sums = {r["label"]: float(r["amount"] or 0) for r in rows}
    order = ["OnlyFans"] + sorted(k for k in sums if k not in ("OnlyFans", "Crypto")) + ["Crypto"]
    by_source = [(k, sums[k]) for k in order if k in sums]
    import re

    first_name = " ".join(re.sub(r"@\w+", " ", str(op.get("operator_name") or "")).split()) or "Оператор"
    text = build_payout_message(
        name=first_name,
        period=_period_text(row.get("period_from"), row.get("period_to")) or (payload.get("period_label") or ""),
        revenue=float(decorated.get("revenue_amount") or 0),
        by_source=by_source,
        percents=[float(d.get("payout_percent") or 0) for d in (pcalc.get("model_payout_details") or [])],
        calc=calc,
        old_bonus=old_bonus,
        requisites=operator_flag(operator_id).get("payout_requisites") or "",
        role=_role_for_message(operator_id, row),
    )
    return {
        "ok": True,
        "text": text,
        "username": str(op.get("username") or "").lstrip("@"),
        "telegram_id": op.get("telegram_id"),
        "calc": calc,
    }, 200
