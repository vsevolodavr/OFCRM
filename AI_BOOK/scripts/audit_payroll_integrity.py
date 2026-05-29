#!/usr/bin/env python3
"""Full DB integrity audit: income, payouts, percents, FKs, cancellations."""
from __future__ import annotations

import os
import sys
from decimal import Decimal

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../.."))
os.chdir(os.path.join(os.path.dirname(__file__), "../.."))

from dotenv import load_dotenv

load_dotenv(".env")

from app.db.pg import pg_fetch, pg_one
from app.services.payroll_service import (
    operator_period_calc,
    model_period_calc,
    payroll_period_for,
    materialize_operator_payroll_periods,
    list_operator_payroll_payload,
    list_model_payroll_payload,
    ensure_payroll_schema,
)
from app.repositories.operators_repo import list_active_operators
from app.repositories import payroll_repo


def money(v) -> float:
    return float(Decimal(str(v or 0)).quantize(Decimal("0.01")))


def section(title: str) -> None:
    print(f"\n{'=' * 72}\n{title}\n{'=' * 72}")


def main() -> int:
    issues: list[str] = []
    warnings: list[str] = []

    def fail(msg: str) -> None:
        issues.append(msg)
        print(f"  FAIL: {msg}")

    def warn(msg: str) -> None:
        warnings.append(msg)
        print(f"  WARN: {msg}")

    def ok(msg: str) -> None:
        print(f"  OK: {msg}")

    section("1. FK / orphan records")
    orphans = pg_one(
        """SELECT
             (SELECT COUNT(*) FROM income_entries ie
              WHERE ie.operator_id IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM operators o WHERE o.id=ie.operator_id)) AS bad_op,
             (SELECT COUNT(*) FROM income_entries ie
              WHERE ie.model_id IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM models m WHERE m.id=ie.model_id)) AS bad_model,
             (SELECT COUNT(*) FROM miniapp_operator_payouts p
              WHERE NOT EXISTS (SELECT 1 FROM operators o WHERE o.id=p.operator_id)) AS bad_payout_op,
             (SELECT COUNT(*) FROM miniapp_model_payouts p
              WHERE NOT EXISTS (SELECT 1 FROM models m WHERE m.id=p.model_id)) AS bad_payout_model"""
    )
    for k, label in [
        ("bad_op", "income → missing operator"),
        ("bad_model", "income → missing model"),
        ("bad_payout_op", "operator payout → missing operator"),
        ("bad_payout_model", "model payout → missing model"),
    ]:
        n = int(orphans.get(k) or 0)
        if n:
            fail(f"{label}: {n}")
        else:
            ok(f"{label}: 0")

    section("2. Percent ranges (0..1)")
    bad_pct = pg_fetch(
        """SELECT 'op_model' AS src, operator_id::text AS id, payout_percent AS pct
           FROM miniapp_operator_model_payout_settings
           WHERE payout_percent < 0 OR payout_percent > 1
           UNION ALL
           SELECT 'model', model_id::text, payout_percent
           FROM miniapp_model_payout_settings
           WHERE payout_percent < 0 OR payout_percent > 1
           UNION ALL
           SELECT 'op_payout', id::text, base_percent
           FROM miniapp_operator_payouts
           WHERE base_percent < 0 OR base_percent > 1
           UNION ALL
           SELECT 'model_payout', id::text, payout_percent
           FROM miniapp_model_payouts
           WHERE payout_percent < 0 OR payout_percent > 1"""
    )
    if bad_pct:
        for r in bad_pct[:10]:
            fail(f"{r['src']} {r['id']}: pct={r['pct']}")
    else:
        ok("all stored percents in [0, 1]")

    section("3. Income status consistency")
    status_rows = pg_fetch(
        """SELECT status, COUNT(*) AS c,
                  COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS money
           FROM income_entries GROUP BY status ORDER BY c DESC"""
    )
    for r in status_rows:
        print(f"  status={r['status']!r}: count={r['c']}, money={money(r['money']):.2f}")

    rejected_with_money = int(
        pg_one(
            """SELECT COUNT(*) AS c FROM income_entries
               WHERE status='rejected' AND amount > 0"""
        ).get("c")
        or 0
    )
    if rejected_with_money:
        ok(f"rejected rows retain amount for audit trail: {rejected_with_money}")

    dup_split = pg_fetch(
        """SELECT meta_json->'split'->>'group_id' AS gid, COUNT(*) AS c
           FROM income_entries
           WHERE meta_json->'split'->>'group_id' IS NOT NULL AND status='approved'
           GROUP BY 1 HAVING COUNT(*) > 10"""
    )
    if dup_split:
        warn(f"{len(dup_split)} split groups with >10 approved rows")

    section("4. Current payroll period — operators")
    period = payroll_period_for()
    print(f"  Period: {period.get('label')}  {period['from']} .. {period['to']}")

    ops = list_active_operators()
    for op in ops:
        oid = str(op["id"])
        calc = operator_period_calc(oid, period, op)
        rev = money(calc.get("revenue_amount"))
        base = money(calc.get("base_amount"))
        std = money(calc.get("period_standard_earned"))
        alt = money(calc.get("period_alt_earned"))
        if abs(rev - (std + alt)) > 0.02:
            fail(f"{op.get('operator_name')}: revenue {rev} != std+alt {std+alt}")
        settings = {
            str(s["model_id"]): float(s["payout_percent"] or 0)
            for s in payroll_repo.list_operator_model_payout_settings(oid) or []
            if float(s.get("payout_percent") or 0) > 0
        }
        base_calc = 0.0
        for mr in payroll_repo.list_operator_revenue_by_model(oid, period["from"], period["to"]):
            mid = str(mr.get("model_id") or "")
            r = money(mr.get("revenue"))
            pct = settings.get(mid)
            if pct and r > 0:
                base_calc += money(r * pct)
        if abs(base - base_calc) > 0.02:
            fail(f"{op.get('operator_name')}: base {base} != model-sum {base_calc}")

    ok(f"operator period calc checked for {len(ops)} operators")

    section("5. Current period — models")
    models = payroll_repo.list_active_models()
    total_model_rev = 0.0
    for m in models:
        mid = str(m["id"])
        calc = model_period_calc(mid, period, m)
        rev = money(calc.get("revenue_amount"))
        total = money(calc.get("total_amount"))
        pct = float(calc.get("payout_percent") or 0)
        std = money(calc.get("period_standard_earned"))
        alt = money(calc.get("period_alt_earned"))
        total_model_rev += rev
        if abs(rev - (std + alt)) > 0.02:
            fail(f"model {m.get('name')}: revenue {rev} != std+alt")
        exp = money(rev * pct)
        if abs(total - exp) > 0.02:
            fail(f"model {m.get('name')}: total {total} != {pct:.0%}×{rev}={exp}")

    agency_rev = money(
        pg_one(
            """SELECT COALESCE(SUM(amount),0) AS r FROM income_entries
               WHERE status='approved' AND entry_type IN ('standard','alt')
                 AND occurred_at BETWEEN %s AND %s""",
            (period["from"], period["to"]),
        ).get("r")
    )
    if abs(total_model_rev - agency_rev) > 0.02:
        fail(f"sum(model revenue) {total_model_rev} != agency revenue {agency_rev}")
    else:
        ok(f"model revenues sum = agency revenue = {agency_rev:.2f}")

    section("6. Payout rows vs period revenue (semimonthly pending)")
    op_payout_issues = pg_fetch(
        """SELECT o.display_name AS name,
                  p.payload_json->>'period_label' AS pl,
                  p.revenue_amount, p.base_amount, p.total_amount, p.bonus_amount,
                  COALESCE(p.payload_json->>'status','pending') AS st,
                  p.period_from, p.period_to
           FROM miniapp_operator_payouts p
           JOIN operators o ON o.id=p.operator_id
           WHERE COALESCE(p.payload_json->>'period_kind','semimonthly') IN ('semimonthly','')
             AND COALESCE(p.payload_json->>'status','pending')='pending'"""
    )
    for r in op_payout_issues:
        oid = pg_one("SELECT id FROM operators WHERE display_name=%s LIMIT 1", (r["name"],))
        if not oid:
            continue
        op = pg_one(
            """SELECT o.*, COALESCE(o.display_name,u.display_name) AS operator_name
               FROM operators o LEFT JOIN app_users u ON u.id=o.user_id WHERE o.id=%s""",
            (str(oid["id"]),),
        )
        pdict = {
            "from": r["period_from"],
            "to": r["period_to"],
            "label": r["pl"] or "",
            "period_no": 0,
        }
        calc = operator_period_calc(str(op["id"]), pdict, op)
        live_rev = money(calc.get("revenue_amount"))
        live_base = money(calc.get("base_amount"))
        row_rev = money(r["revenue_amount"])
        row_base = money(r["base_amount"])
        row_total = money(r["total_amount"])
        bonus = money(r["bonus_amount"])
        if abs(row_rev - live_rev) > 0.05:
            warn(f"op {r['name']} {r['pl']}: payout revenue {row_rev} vs live {live_rev}")
        if abs(row_base - live_base) > 0.05 and bonus <= 0:
            warn(f"op {r['name']} {r['pl']}: payout base {row_base} vs live {live_base}")
        if bonus > 0 and abs(row_total - (row_base + bonus)) > 0.02:
            fail(f"op {r['name']}: total != base+bonus ({row_total} vs {row_base}+{bonus})")
        elif bonus <= 0 and abs(row_total - row_base) > 0.02:
            fail(f"op {r['name']}: total != base ({row_total} vs {row_base})")

    model_pend = pg_fetch(
        """SELECT m.name, p.payload_json->>'period_label' AS pl,
                  p.revenue_amount, p.payout_percent, p.total_amount,
                  p.period_from, p.period_to
           FROM miniapp_model_payouts p
           JOIN models m ON m.id=p.model_id
           WHERE COALESCE(p.payload_json->>'status','pending')='pending'
             AND COALESCE(p.payload_json->>'period_kind','semimonthly') IN ('semimonthly','')"""
    )
    for r in model_pend:
        model = pg_one("SELECT * FROM models WHERE name=%s", (r["name"],))
        pdict = {"from": r["period_from"], "to": r["period_to"], "label": r["pl"] or "", "period_no": 0}
        calc = model_period_calc(str(model["id"]), pdict, model)
        live_rev = money(calc.get("revenue_amount"))
        live_total = money(calc.get("total_amount"))
        row_rev = money(r["revenue_amount"])
        row_total = money(r["total_amount"])
        pct = float(r["payout_percent"] or 0)
        if abs(row_rev - live_rev) > 0.05:
            warn(f"model {r['name']} {r['pl']}: stored rev {row_rev} vs live {live_rev}")
        if abs(row_total - money(row_rev * pct)) > 0.05 and abs(row_total - live_total) > 0.05:
            fail(f"model {r['name']} {r['pl']}: total {row_total} vs {pct:.0%}×{row_rev}")

    ok(f"checked {len(op_payout_issues)} operator + {len(model_pend)} model pending payouts")

    section("7. Duplicate semimonthly payout rows")
    dup_op = pg_fetch(
        """SELECT operator_id, period_from, period_to, COUNT(*) AS c
           FROM miniapp_operator_payouts
           WHERE COALESCE(payload_json->>'period_kind','semimonthly')='semimonthly'
           GROUP BY operator_id, period_from, period_to HAVING COUNT(*) > 1"""
    )
    dup_mod = pg_fetch(
        """SELECT model_id, period_from, period_to, COUNT(*) AS c
           FROM miniapp_model_payouts
           WHERE COALESCE(payload_json->>'period_kind','semimonthly')='semimonthly'
           GROUP BY model_id, period_from, period_to HAVING COUNT(*) > 1"""
    )
    if dup_op:
        fail(f"{len(dup_op)} duplicate operator semimonthly payout groups")
    else:
        ok("no duplicate operator semimonthly payouts")
    if dup_mod:
        fail(f"{len(dup_mod)} duplicate model semimonthly payout groups")
    else:
        ok("no duplicate model semimonthly payouts")

    section("8. Income on models without operator-model % (>0 revenue)")
    no_pct = pg_fetch(
        """SELECT o.display_name AS op, m.name AS model, SUM(ie.amount) AS rev
           FROM income_entries ie
           JOIN operators o ON o.id=ie.operator_id
           JOIN models m ON m.id=ie.model_id
           LEFT JOIN miniapp_operator_model_payout_settings s
             ON s.operator_id=ie.operator_id AND s.model_id=ie.model_id
             AND s.payout_percent > 0
           WHERE ie.status='approved' AND ie.entry_type IN ('standard','alt')
             AND s.operator_id IS NULL
           GROUP BY o.display_name, m.name
           HAVING SUM(ie.amount) > 0
           ORDER BY rev DESC
           LIMIT 15"""
    )
    if no_pct:
        for r in no_pct:
            warn(f"income without op-model %: {r['op']} / {r['model']} rev={money(r['rev']):.2f}")
    else:
        ok("all approved income has operator-model % > 0")

    section("9. Notifications / income events (cancel & approve)")
    missing_events = int(
        pg_one(
            """SELECT COUNT(*) AS c FROM income_entries ie
               WHERE ie.status='approved'
                 AND NOT EXISTS (
                   SELECT 1 FROM income_entry_events ev
                   WHERE ev.income_entry_id=ie.id AND ev.event_type='approved'
                 )"""
        ).get("c")
        or 0
    )
    if missing_events:
        warn(f"{missing_events} approved income rows without 'approved' event (legacy?)")

    ghost_notif = int(
        pg_one(
            """SELECT COUNT(*) AS c FROM admin_notifications n
               WHERE n.related_entity_type='income_entry'
                 AND n.related_entity_id IS NOT NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM income_entries ie WHERE ie.id=n.related_entity_id::uuid
                 )"""
        ).get("c")
        or 0
    )
    if ghost_notif:
        fail(f"{ghost_notif} notifications reference missing income")
    else:
        ok("no ghost income notifications")

    ghost_shift = int(
        pg_one(
            """SELECT COUNT(*) AS c FROM admin_notifications n
               WHERE n.related_entity_type IN ('shift_submission','team_roster')
                 AND n.related_entity_id IS NOT NULL"""
        ).get("c")
        or 0
    )
    if ghost_shift:
        warn(f"{ghost_shift} notifications on shift/roster entities (verify separately)")

    section("10. API payload vs calc (current period)")
    def to_str(x):
        return str(x) if x is not None else ""

    op_payload, _ = list_operator_payroll_payload(
        ensure_payroll_schema,
        materialize_operator_payroll_periods,
        list_active_operators,
        to_str,
        payroll_period_for,
        operator_period_calc,
    )
    for p in op_payload.get("operators") or []:
        oid = str(p["operator_id"])
        calc = operator_period_calc(oid, period)
        for field in ("revenue_amount", "base_amount", "period_standard_earned", "period_alt_earned"):
            if abs(float(p.get(field) or 0) - float(calc.get(field) or 0)) > 0.02:
                fail(f"API op {p.get('operator_name')}: {field} mismatch")

    from app.services.payroll_service import materialize_model_payroll_periods

    mod_payload, _ = list_model_payroll_payload(
        ensure_payroll_schema,
        materialize_model_payroll_periods,
        to_str,
        payroll_period_for,
        model_period_calc,
    )
    for p in mod_payload.get("models") or []:
        mid = str(p["model_id"])
        m = pg_one("SELECT * FROM models WHERE id=%s", (mid,))
        calc = model_period_calc(mid, period, m)
        for field in ("revenue_amount", "total_amount", "payout_percent", "period_standard_earned"):
            if abs(float(p.get(field) or 0) - float(calc.get(field) or 0)) > 0.02:
                fail(f"API model {p.get('model_name')}: {field} mismatch")
    ok("API payroll payloads match direct calc")

    section("SUMMARY")
    print(f"  FAILURES: {len(issues)}")
    print(f"  WARNINGS: {len(warnings)}")
    if issues:
        for i in issues:
            print(f"    - {i}")
    if warnings:
        for w in warnings[:20]:
            print(f"    - {w}")
        if len(warnings) > 20:
            print(f"    ... +{len(warnings)-20} more warnings")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
