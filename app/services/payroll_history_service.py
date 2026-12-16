"""Owner, 2026-12-16: one salary history for the whole agency (Финансы): every paid period of chatters,
models and roles, newest first. Amounts are the saved ones of each paid row (a closed period is never
recalculated). A teamlead who is also a chatter shows his chatter pay together with his role pay."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from app.db.pg import pg_fetch
from app.services.payroll_service import payroll_period_for

_PAID = ("COALESCE(p.payload_json->>'status', CASE WHEN p.created_by_user_id IS NOT NULL THEN 'paid' "
         "ELSE 'pending' END) = 'paid'")
_SANE = "p.period_from > '2020-01-01' AND p.period_from < now() + interval '40 days'"


def _period(dt):
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    p = payroll_period_for(dt + timedelta(hours=1))
    return p["from"].astimezone(timezone.utc).isoformat(), p


def _paid_at(row):
    return (row.get("payload_json") or {}).get("paid_at") if isinstance(row.get("payload_json"), dict) else None


def all_history_payload():
    ops = pg_fetch(f"""
        SELECT p.operator_id::text AS id, COALESCE(NULLIF(o.display_name,''), o.telegram_username, 'Оператор') AS name,
               o.user_id::text AS uid, p.period_from, p.total_amount, p.payload_json
        FROM miniapp_operator_payouts p JOIN operators o ON o.id = p.operator_id
        WHERE {_PAID} AND {_SANE}""") or []
    models = pg_fetch(f"""
        SELECT COALESCE(mg.id::text, 'page:' || m.id::text) AS id, COALESCE(mg.name, m.name) AS name,
               m.name AS page, p.period_from, p.total_amount, p.payload_json
        FROM miniapp_model_payouts p JOIN models m ON m.id = p.model_id
        LEFT JOIN miniapp_model_page_settings ps ON ps.model_id = m.id
        LEFT JOIN miniapp_model_groups mg ON mg.id = ps.group_id
        WHERE {_PAID} AND {_SANE}""") or []
    roles = pg_fetch(f"""
        SELECT p.person_id::text AS id, COALESCE(NULLIF(u.display_name,''), pp.name) AS name, pp.user_id::text AS uid,
               COALESCE(p.payload_json->>'role_name', '') AS role_name, p.period_from, p.amount AS total_amount,
               p.paid_at
        FROM miniapp_role_payouts p JOIN miniapp_role_people pp ON pp.id = p.person_id
        LEFT JOIN app_users u ON u.id = pp.user_id
        WHERE {_SANE}""") or []

    periods: dict = {}

    def bucket(dt):
        key, p = _period(dt)
        if key not in periods:
            periods[key] = {"key": key, "label": p.get("label") or "", "from": p["from"].isoformat(),
                            "to": p["to"].isoformat(),
                            "groups": {g: defaultdict(lambda: {"amount": 0.0, "paid_at": None, "detail": []})
                                       for g in ("operators", "models", "roles")}}
        return periods[key]

    def add(group, dt, rid, name, amount, paid_at, detail=None, **extra):
        item = bucket(dt)["groups"][group][rid]
        item.update({"id": rid, "name": name, **extra})
        item["amount"] += float(amount or 0)
        if paid_at and (not item["paid_at"] or str(paid_at) > str(item["paid_at"])):
            item["paid_at"] = str(paid_at)
        if detail:
            item["detail"].append(detail)

    for r in ops:
        add("operators", r["period_from"], r["id"], r["name"], r["total_amount"], _paid_at(r), uid=r.get("uid") or "")
    for r in models:
        detail = f"{r['page']} ${float(r['total_amount'] or 0):.2f}" if r["page"] != r["name"] else None
        add("models", r["period_from"], r["id"], r["name"], r["total_amount"], _paid_at(r), detail)
    for r in roles:
        add("roles", r["period_from"], r["id"], r["name"], r["total_amount"], r.get("paid_at"),
            r.get("role_name") or None, uid=r.get("uid") or "")

    out, totals = [], {"operators": 0.0, "models": 0.0, "roles": 0.0}
    for key in sorted(periods, reverse=True):
        per = periods[key]
        role_by_uid = {x.get("uid"): x["amount"] for x in per["groups"]["roles"].values() if x.get("uid")}
        groups = {}
        for g, items in per["groups"].items():
            rows = []
            for x in items.values():
                row = {"id": x["id"], "name": x["name"], "amount": round(x["amount"], 2), "paid_at": x["paid_at"],
                       "detail": " · ".join(x["detail"])}
                if g == "operators" and x.get("uid") in role_by_uid:
                    row["role_amount"] = round(role_by_uid[x["uid"]], 2)
                if g == "roles" and x.get("uid"):
                    row["with_chatter"] = any(o.get("uid") == x["uid"] for o in per["groups"]["operators"].values())
                rows.append(row)
            rows.sort(key=lambda r: (-r["amount"], r["name"]))
            total = round(sum(r["amount"] for r in rows), 2)
            totals[g] += total
            groups[g] = {"total": total, "rows": rows}
        out.append({"key": key, "label": per["label"], "from": per["from"], "to": per["to"],
                    "total": round(sum(v["total"] for v in groups.values()), 2), "groups": groups})
    totals = {k: round(v, 2) for k, v in totals.items()}
    totals["all"] = round(sum(totals.values()), 2)
    return {"ok": True, "periods": out, "totals": totals}, 200
