"""Spec item 9: bonus system — tiger points (тигрики), fixations (закрепы), Tiger Bonus and fixation bonus.

Decisions where the spec is unclear (owner: "сделать логично"):
* The scheme belongs to the TEAM (team setting "Бонусы": tiger / king / none); a chatter gets the scheme of the
  team he was in at the start of the payroll period, so moving teams changes it from the next period only.
* Bonus events are approved by a teamlead of the chatter's team (or an owner). For King the team's teamlead is
  the Head of the spec; a King team without a teamlead: owners only. Nobody but an owner decides his own entries.
* Operator salary percentages stay as they are (owner): the 20/23 % rule of the spec is not applied.
* Shifts 100+/250+ are fixed by the chatter from his payments (no admin approval), the KPI entry is approved
  at once. What he did not fix counts by itself, by the money of the day (see "shift 100+ / 250+" below). A fixation is its own record with a 7-day timer.
* An event counts in the period in which it was approved (approved_at), so closed periods never change.
* Numbers (thresholds, sums, days) are agency settings; defaults are the SYNDICATE values of the spec.
"""

from __future__ import annotations

import json
import logging
import re
import time
from datetime import date, datetime, time as dtime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

from app.db.pg import pg_conn, pg_exec, pg_fetch, pg_one

log = logging.getLogger(__name__)

SCHEMES = ("tiger", "king", "none")
SCHEME_LABELS = {"tiger": "Тигрики + закрепы", "king": "Только закрепы", "tiger_only": "Только тигрики", "none": "Без бонусов"}
# What a scheme counts: (tigers, fixations). "tiger_only" exists only as a per-chatter choice.
SCHEME_FLAGS = {"tiger": (True, True), "king": (False, True), "tiger_only": (True, False), "none": (False, False)}


def scheme_from_flags(tigers: bool, fixes: bool) -> str:
    return {(True, True): "tiger", (False, True): "king", (True, False): "tiger_only"}.get((bool(tigers), bool(fixes)), "none")

DEFAULT_RULES = {
    "tiger_levels": [[7, 20], [10, 40], [14, 70], [18, 100]],
    "fix_levels": [[3, 20], [5, 40]],
    "shift_min": 100,
    "shift_high": 250,
    "fix_days": 7,
    "fix_min": 80,          # $ net that gives the right to a fixation
    "fix_target": 150,      # $ net that confirms a fixation
    "growth_amount": 150,   # $ net on top for a growth event
    "remind_days": [3, 6],  # reminders to the chatter (and the approver on the last one)
    "back_days": 3,         # how old the "$80 net" date may be
    "shift_max_hours": 24,  # a shift left open covers only its first hours, later payments count by their date
    "day_limit": False,     # max 2 tigers per calendar day (off in SYNDICATE rules)
}

# KPI subtype external ids (miniapp_kpi_subtypes.external_id) -> kind
KIND_BY_EXTERNAL = {"100": "shift100", "200": "shift250", "80": "fix_new", "80_150": "fix_confirm", "150": "fix_growth"}
SHIFT_POINTS = {"shift100": 1, "shift250": 2}
OPEN_FIX_STATUSES = ("pending_new", "active", "pending_confirm", "overdue", "confirmed")

_CACHE: dict = {}


def _cached(key, ttl, loader):
    hit = _CACHE.get(key)
    now = time.monotonic()
    if hit and now - hit[0] < ttl:
        return hit[1]
    value = loader()
    _CACHE[key] = (now, value)
    return value


def clear_cache():
    _CACHE.clear()


def _payload(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            v = json.loads(raw)
            return v if isinstance(v, dict) else {}
        except Exception:
            return {}
    return {}


def _tz():
    from app.services.payroll_service import payroll_timezone

    return payroll_timezone()


def _now():
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- settings

def rules() -> dict:
    def load():
        from app.services.payout_extras_service import get_setting

        raw = get_setting("bonus_rules", "")
        out = json.loads(json.dumps(DEFAULT_RULES))
        try:
            data = json.loads(raw) if raw else {}
            if isinstance(data, dict):
                out.update({k: v for k, v in data.items() if k in DEFAULT_RULES})
        except Exception:
            pass
        return out

    return _cached(("rules",), 5, load)


def bonus_from() -> datetime | None:
    """First period start that gets bonuses in payroll (fixed when item 9 was released)."""
    from app.services.payout_extras_service import get_setting

    raw = get_setting("bonus_from", "")
    try:
        return datetime.fromisoformat(raw) if raw else None
    except ValueError:
        return None


def level_bonus(count: int, levels) -> float:
    """Highest reached threshold (thresholds do not add up)."""
    best = 0.0
    for need, amount in sorted(([int(a), float(b)] for a, b in levels or []), key=lambda x: x[0]):
        if count >= need:
            best = amount
    return best


def next_level(count: int, levels):
    lv = sorted(([int(a), float(b)] for a, b in levels or []), key=lambda x: x[0])
    for need, amount in lv:
        if count < need:
            return {"need": need, "amount": amount, "left": need - count}
    return None


def parse_levels(text: str):
    """'7:20, 10:40' -> [[7,20],[10,40]]"""
    out = []
    for part in re.split(r"[,;\n]+", str(text or "")):
        part = part.strip()
        if not part:
            continue
        m = re.match(r"^(\d+)\s*[:=→-]+\s*\$?\s*(\d+(?:[.,]\d+)?)$", part)
        if not m:
            raise ValueError(part)
        out.append([int(m.group(1)), float(m.group(2).replace(",", "."))])
    return sorted(out, key=lambda x: x[0])


def update_rules_payload(data: dict, user_id: str):
    from app.services.payout_extras_service import set_setting
    from app.services.settings_log_service import record

    cur = rules()
    new = dict(cur)
    try:
        if "tiger_levels" in data:
            new["tiger_levels"] = parse_levels(data["tiger_levels"]) if isinstance(data["tiger_levels"], str) else data["tiger_levels"]
        if "fix_levels" in data:
            new["fix_levels"] = parse_levels(data["fix_levels"]) if isinstance(data["fix_levels"], str) else data["fix_levels"]
        for k in ("shift_min", "shift_high", "shift_max_hours", "fix_days", "fix_min", "fix_target", "growth_amount", "back_days"):
            if k in data and str(data[k]).strip() != "":
                new[k] = int(float(str(data[k]).replace(",", ".")))
        if "remind_days" in data:
            raw = data["remind_days"]
            items = raw if isinstance(raw, list) else re.split(r"[,;\s]+", str(raw or "").strip())
            new["remind_days"] = sorted({int(x) for x in items if str(x).strip() != ""})
        if "day_limit" in data:
            new["day_limit"] = bool(data["day_limit"]) and str(data["day_limit"]).lower() not in ("0", "false", "")
    except (ValueError, TypeError):
        return {"ok": False, "error": "invalid_rules"}, 400
    if (new["shift_min"] <= 0 or new["shift_high"] <= new["shift_min"] or not (1 <= new["fix_days"] <= 60)
            or new["fix_min"] <= 0 or new["fix_target"] <= new["fix_min"] or new["growth_amount"] <= 0
            or not (0 <= new["back_days"] <= 60) or not (1 <= new["shift_max_hours"] <= 72)
            or any(d < 1 or d >= new["fix_days"] for d in new["remind_days"])):
        return {"ok": False, "error": "invalid_rules"}, 400
    set_setting("bonus_rules", json.dumps(new), user_id)
    clear_cache()
    for k in DEFAULT_RULES:
        if cur.get(k) != new.get(k):
            record("bonus_rules", k, json.dumps(cur.get(k)), json.dumps(new.get(k)), user_id)
    return {"ok": True, "rules": new}, 200


# ---------------------------------------------------------------- schemes

def team_scheme(team_id: str | None) -> str:
    if not team_id:
        return "none"
    row = pg_one("SELECT payload_json->>'bonus_scheme' AS s FROM miniapp_teams WHERE id::text=%s", (str(team_id),))
    s = (row or {}).get("s") or "none"
    return s if s in SCHEMES else "none"


def set_team_scheme_payload(team_id: str, scheme: str, user_id: str):
    from app.services.settings_log_service import record

    scheme = str(scheme or "").strip()
    if scheme not in SCHEMES:
        return {"ok": False, "error": "invalid_scheme"}, 400
    team = pg_one("SELECT id, name, payload_json FROM miniapp_teams WHERE id::text=%s", (str(team_id),))
    if not team:
        return {"ok": False, "error": "team_not_found"}, 404
    before = team_scheme(team_id)
    pg_exec(
        """UPDATE miniapp_teams SET payload_json = COALESCE(payload_json,'{}'::jsonb) || jsonb_build_object('bonus_scheme', %s::text),
               updated_at=now() WHERE id=%s""",
        (scheme, team["id"]),
    )
    clear_cache()
    if before != scheme:
        record("bonus_team_scheme", team.get("name") or "", SCHEME_LABELS[before], SCHEME_LABELS[scheme], user_id)
    return {"ok": True, "scheme": scheme}, 200


def operator_team_at(operator_id: str, at: datetime | None = None):
    at = at or _now()
    row = pg_one(
        """SELECT m.team_id::text AS team_id FROM miniapp_team_members m
           WHERE m.operator_id::text=%s AND m.joined_at <= %s AND (m.left_at IS NULL OR m.left_at > %s)
           ORDER BY m.is_primary DESC, m.joined_at DESC LIMIT 1""",
        (str(operator_id), at, at),
    )
    if row:
        return row["team_id"]
    row = pg_one(
        """SELECT team_id::text AS team_id FROM miniapp_team_members
           WHERE operator_id::text=%s AND is_active AND left_at IS NULL ORDER BY is_primary DESC, created_at LIMIT 1""",
        (str(operator_id),),
    )
    return (row or {}).get("team_id")


def operator_override(operator_id: str) -> dict | None:
    """Per-chatter «Считать тигриков» / «Считать закрепы» (None = as his team)."""
    return pg_one("SELECT count_tigers, count_fixes FROM miniapp_operator_bonus_scheme WHERE operator_id::text=%s",
                  (str(operator_id),))


def operator_scheme(operator_id: str, period_from: datetime | None = None) -> str:
    """The chatter's own choice if set, otherwise the scheme of the team he was in at the start of the period."""
    pf = period_from or period_for()["from"]

    def load():
        o = operator_override(operator_id)
        if o:
            return scheme_from_flags(o["count_tigers"], o["count_fixes"])
        return team_scheme(operator_team_at(operator_id, pf))

    return _cached(("scheme", str(operator_id), pf.isoformat()), 10, load)


def operator_scheme_payload(operator_id: str):
    op = pg_one("SELECT id, display_name FROM operators WHERE id::text=%s", (str(operator_id),))
    if not op:
        return {"ok": False, "error": "operator_not_found"}, 404
    team = team_scheme(operator_team_at(operator_id))
    o = operator_override(operator_id)
    t, f = (o["count_tigers"], o["count_fixes"]) if o else SCHEME_FLAGS[team]
    return {"ok": True, "tigers": bool(t), "fixes": bool(f), "team_scheme": team, "own": bool(o)}, 200


def set_operator_scheme_payload(operator_id: str, tigers, fixes, user_id: str):
    """Saving the same as the team's scheme removes the chatter's own choice (he follows the team again)."""
    from app.services.settings_log_service import record

    op = pg_one("SELECT id, display_name FROM operators WHERE id::text=%s", (str(operator_id),))
    if not op:
        return {"ok": False, "error": "operator_not_found"}, 404
    before = operator_scheme(operator_id)
    team = team_scheme(operator_team_at(operator_id))
    if SCHEME_FLAGS[team] == (bool(tigers), bool(fixes)):
        pg_exec("DELETE FROM miniapp_operator_bonus_scheme WHERE operator_id=%s", (op["id"],))
    else:
        pg_exec(
            """INSERT INTO miniapp_operator_bonus_scheme (operator_id, count_tigers, count_fixes, updated_by_user_id, updated_at)
               VALUES (%s,%s,%s,%s,now())
               ON CONFLICT (operator_id) DO UPDATE SET count_tigers=EXCLUDED.count_tigers, count_fixes=EXCLUDED.count_fixes,
                   updated_by_user_id=EXCLUDED.updated_by_user_id, updated_at=now()""",
            (op["id"], bool(tigers), bool(fixes), user_id or None),
        )
    clear_cache()
    after = operator_scheme(operator_id)
    if before != after:
        record("bonus_operator_scheme", op.get("display_name") or "", SCHEME_LABELS[before], SCHEME_LABELS[after], user_id)
    return operator_scheme_payload(operator_id)


def period_for(dt: datetime | None = None) -> dict:
    from app.services.payroll_service import payroll_period_for

    return payroll_period_for(dt)


# ---------------------------------------------------------------- KPI kinds

def _kind_map() -> dict:
    def load():
        out = {}
        for r in pg_fetch("SELECT external_id, label FROM miniapp_kpi_subtypes") or []:
            kind = KIND_BY_EXTERNAL.get(str(r.get("external_id") or ""))
            if kind and r.get("label"):
                out[str(r["label"]).strip()] = kind
        return out

    return _cached(("kinds",), 30, load)


def kind_of(entry_subtype: str | None) -> str | None:
    return _kind_map().get(str(entry_subtype or "").strip())


def label_of(kind: str) -> str:
    for label, k in _kind_map().items():
        if k == kind:
            return label
    return {"shift100": "Смена в 100+", "shift250": "Смена в 250+"}.get(kind, kind)


def normalize_fan(raw: str) -> str:
    s = str(raw or "").strip()
    m = re.search(r"onlyfans\.com/(?:my/chats/chat/)?([^/?#\s]+)", s, re.I)
    if m:
        s = m.group(1)
    s = s.strip().lstrip("@").lower()
    s = re.sub(r"\s+", "", s)
    return s[:80]


def fan_from_note(note: str) -> str:
    note = str(note or "")
    m = re.search(r"OF:\s*(\S+)", note)
    if m:
        return normalize_fan(m.group(1))
    m = re.search(r"TG:\s*@?(\S+)", note)
    if m:
        return normalize_fan(m.group(1))
    return ""


# ---------------------------------------------------------------- tiger points

def period_summary(operator_id: str, period: dict | None = None) -> dict:
    """Tigers, fixation counts and bonuses of one chatter for one period (by approval time)."""
    period = period or period_for()
    pf, pt = period["from"], period["to"]
    scheme = operator_scheme(operator_id, pf)
    r = rules()
    start = bonus_from()
    # Owner, 2026-12-21: bonuses start with the period of bonus_from (16.12.2026); earlier periods show nothing.
    before_start = bool(start) and pf < start
    rows = [] if before_start else pg_fetch(
        """SELECT id::text AS id, entry_subtype, status, occurred_at, meta_json,
                  COALESCE(approved_at, occurred_at) AS counted_at
           FROM income_entries
           WHERE operator_id::text=%s AND entry_type='kpi'
             AND ((status='approved' AND COALESCE(approved_at, occurred_at) BETWEEN %s AND %s)
                  OR status='pending_admin')""",
        (str(operator_id), pf, pt),
    ) or []
    tz = _tz()
    shift_groups: dict = {}
    fixes = 0
    growth_keys = set()
    day_points: list = []
    pending_points = 0
    pending = []
    for e in rows:
        kind = kind_of(e.get("entry_subtype"))
        if not kind:
            continue
        meta = _payload(e.get("meta_json"))
        if e["status"] == "pending_admin":
            pts = {"shift100": 1, "shift250": 2, "fix_confirm": 1, "fix_growth": 1}.get(kind, 0)
            pending_points += pts
            pending.append({"id": e["id"], "kind": kind, "subtype": e.get("entry_subtype"), "points": pts,
                            "at": e["occurred_at"].isoformat() if e.get("occurred_at") else None})
            continue
        counted_day = e["counted_at"].astimezone(tz).date().isoformat() if e.get("counted_at") else ""
        if kind in SHIFT_POINTS:
            # Spec antifraud: one shift per date, at most 2 tigers for it.
            occ = e.get("occurred_at")
            key = meta.get("shift_date") or (occ.astimezone(tz).date().isoformat() if occ else e["id"])
            shift_groups[key] = max(shift_groups.get(key, 0), SHIFT_POINTS[kind])
        elif kind == "fix_confirm":
            fixes += 1
            day_points.append((counted_day, 1))
        elif kind == "fix_growth":
            gkey = meta.get("fixation_id") or fan_from_note(meta.get("note")) or e["id"]
            if gkey not in growth_keys and not meta.get("over_limit"):
                growth_keys.add(gkey)
                day_points.append((counted_day, 1))
    decided = {} if before_start else (pg_one(
        """SELECT COUNT(*) AS n FROM miniapp_fixations
           WHERE operator_id::text=%s AND confirmed_by_decision AND confirmed_at BETWEEN %s AND %s""",
        (str(operator_id), pf, pt),
    ) or {})
    decided_n = int(decided.get("n") or 0)
    shift_points = sum(min(2, v) for v in shift_groups.values())
    confirmed = fixes + decided_n
    tigers = shift_points + confirmed + len(growth_keys)
    if r.get("day_limit"):
        # Optional setting: at most 2 tigers per calendar day (Kyiv).
        per_day: dict = {}
        for d, v in shift_groups.items():
            per_day[d] = per_day.get(d, 0) + min(2, v)
        for d, v in day_points:
            per_day[d] = per_day.get(d, 0) + v
        for row in ([] if before_start else pg_fetch("""SELECT confirmed_at FROM miniapp_fixations WHERE operator_id::text=%s
                               AND confirmed_by_decision AND confirmed_at BETWEEN %s AND %s""", (str(operator_id), pf, pt)) or []):
            d = row["confirmed_at"].astimezone(tz).date().isoformat()
            per_day[d] = per_day.get(d, 0) + 1
        tigers = sum(min(2, v) for v in per_day.values())
    tiger_on, fix_on = SCHEME_FLAGS.get(scheme, (False, False))
    tiger_bonus = level_bonus(tigers, r["tiger_levels"]) if tiger_on else 0.0
    fix_bonus = level_bonus(confirmed, r["fix_levels"]) if fix_on else 0.0
    return {
        "scheme": scheme,
        "scheme_label": SCHEME_LABELS[scheme],
        "tiger_on": tiger_on,
        "fix_on": fix_on,
        "period_from": pf.isoformat(),
        "period_to": pt.isoformat(),
        "period_label": period.get("label") or "",
        "tigers": tigers if tiger_on else 0,
        "tigers_breakdown": {"shifts": shift_points, "fixes": confirmed, "growth": len(growth_keys)} if tiger_on else {},
        "tiger_levels": r["tiger_levels"] if tiger_on else [],
        "tiger_next": next_level(tigers, r["tiger_levels"]) if tiger_on else None,
        "tiger_max": max([a for a, _ in r["tiger_levels"]] or [0]) if tiger_on else 0,
        "confirmed_fixations": confirmed if fix_on else 0,
        "fix_levels": r["fix_levels"] if fix_on else [],
        "fix_next": next_level(confirmed, r["fix_levels"]) if fix_on else None,
        "tiger_bonus": tiger_bonus,
        "fix_bonus": fix_bonus,
        "bonus_total": round(tiger_bonus + fix_bonus, 2),
        "pending_points": pending_points if tiger_on else 0,
        "pending": pending,
    }


def payroll_bonus(operator_id: str, period_from, period_to) -> dict:
    """Bonuses that go into the payout of this period (0 before item 9 was released or without a scheme).
    A closed period uses its snapshot: figures do not change afterwards."""
    start = bonus_from()
    if not period_from or not start or period_from < start:
        return {"tiger": 0.0, "fix": 0.0}

    def load():
        snap = snapshot_row(operator_id, period_from)
        if snap:
            return {"tiger": float(snap["tiger_bonus"]), "fix": float(snap["fix_bonus"]), "tigers": int(snap["tigers"]),
                    "fixations": int(snap["confirmed"])}
        s = period_summary(operator_id, {"from": period_from, "to": period_to, "label": ""})
        return {"tiger": float(s["tiger_bonus"]), "fix": float(s["fix_bonus"]), "tigers": s["tigers"],
                "fixations": s["confirmed_fixations"]}

    return _cached(("pb", str(operator_id), period_from.isoformat()), 5, load)


# ---------------------------------------------------------------- fixations

def _deadline(reached80_on: date) -> datetime:
    days = int(rules()["fix_days"])
    end_local = datetime.combine(reached80_on + timedelta(days=days), dtime(23, 59, 59), tzinfo=_tz())
    return end_local.astimezone(timezone.utc)


def mark_overdue() -> list[dict]:
    return pg_fetch(
        """UPDATE miniapp_fixations SET status='overdue', updated_at=now()
           WHERE status='active' AND deadline_at < now() RETURNING *"""
    ) or []


def _fix_row_out(r: dict) -> dict:
    now = _now()
    dl = r.get("deadline_at")
    days_left = None
    if dl:
        days_left = (dl.astimezone(_tz()).date() - now.astimezone(_tz()).date()).days
    color = None
    if r.get("status") in ("active", "pending_confirm", "overdue", "pending_new") and days_left is not None:
        color = "green" if days_left > 3 else ("yellow" if days_left >= 1 else "red")
    return {
        "id": str(r["id"]),
        "operator_id": str(r["operator_id"]),
        "operator_name": r.get("operator_name") or "",
        "team_id": r.get("team_id") or "",
        "team_name": r.get("team_name") or "",
        "model_id": str(r["model_id"]) if r.get("model_id") else "",
        "model_name": r.get("model_name") or "",
        "fan": r.get("fan") or "",
        "reached80_on": r["reached80_on"].isoformat() if r.get("reached80_on") else None,
        "deadline_at": dl.isoformat() if dl else None,
        "days_left": days_left,
        "color": color,
        "status": r.get("status"),
        "confirm_submitted_at": r["confirm_submitted_at"].isoformat() if r.get("confirm_submitted_at") else None,
        "confirmed_at": r["confirmed_at"].isoformat() if r.get("confirmed_at") else None,
        "confirmed_by_decision": bool(r.get("confirmed_by_decision")),
        "decision_comment": r.get("decision_comment") or "",
        "fan_net": float(r.get("fan_net") or 0),
        "times_fixed": int(r.get("times_fixed") or 1),
        "scheme": r.get("scheme") or "",
        "lead_uid": r.get("lead_uid") or "",
        "lead_uids": _lead_ids(r),
        "op_uid": r.get("op_uid") or "",
    }


_FIX_SELECT = """
    SELECT f.*, COALESCE(o.display_name, u.display_name, o.telegram_username, 'Оператор') AS operator_name,
           mo.name AS model_name,
           t.id::text AS team_id, t.name AS team_name, COALESCE(t.payload_json->>'bonus_scheme','none') AS scheme,
           t.payload_json->>'teamlead_user_id' AS lead_uid,
           t.payload_json->'teamlead_user_ids' AS lead_uids,
           o.user_id::text AS op_uid,
           (SELECT COALESCE(SUM(i.amount),0) FROM income_entries i
             WHERE i.operator_id=f.operator_id AND i.status='approved' AND i.entry_type IN ('standard','alt')
               AND f.status <> 'rejected'
               AND i.occurred_at >= (f.reached80_on::timestamp AT TIME ZONE 'UTC')
               AND (lower(COALESCE(i.meta_json->>'note','')) LIKE '%%' || f.fan || '%%'
                    OR lower(COALESCE(i.meta_json->>'fan','')) = f.fan)) AS fan_net,
           (SELECT COUNT(*) FROM miniapp_fixations f2 WHERE f2.fan=f.fan) AS times_fixed
    FROM miniapp_fixations f
    JOIN operators o ON o.id=f.operator_id
    LEFT JOIN app_users u ON u.id=o.user_id
    LEFT JOIN models mo ON mo.id=f.model_id
    LEFT JOIN LATERAL (
        SELECT m.team_id FROM miniapp_team_members m WHERE m.operator_id=f.operator_id AND m.is_active AND m.left_at IS NULL
        ORDER BY m.is_primary DESC, m.created_at LIMIT 1) tm ON true
    LEFT JOIN miniapp_teams t ON t.id=tm.team_id
"""


def list_fixations(*, operator_id: str | None = None, team_ids=None, statuses=None, limit: int = 500) -> list[dict]:
    mark_overdue()
    where, params = [], []
    if operator_id:
        where.append("f.operator_id::text=%s")
        params.append(str(operator_id))
    if team_ids is not None:
        where.append("t.id::text = ANY(%s)")
        params.append([str(x) for x in team_ids])
    if statuses:
        where.append("f.status = ANY(%s)")
        params.append(list(statuses))
    sql = _FIX_SELECT + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY f.deadline_at NULLS LAST, f.created_at DESC LIMIT %s"
    params.append(int(limit))
    return [_fix_row_out(r) for r in pg_fetch(sql, tuple(params)) or []]


def get_fixation(fix_id: str) -> dict | None:
    rows = pg_fetch(_FIX_SELECT + " WHERE f.id::text=%s", (str(fix_id),)) or []
    return _fix_row_out(rows[0]) if rows else None


def validate_kpi_create(entry_subtype: str, data: dict, operator_id: str):
    """Before a KPI entry is saved. Returns (error, meta_extra)."""
    kind = kind_of(entry_subtype)
    if not kind:
        return None, {}
    if kind in SHIFT_POINTS and not data.get("auto_shift"):
        return "shift_kpi_is_automatic", {}
    if kind == "fix_new":
        fan = normalize_fan(data.get("fan") or "")
        if not fan:
            return "fan_required", {}
        raw_day = str(data.get("fan_reached_at") or "").strip()[:10]
        try:
            day = date.fromisoformat(raw_day) if raw_day else _now().astimezone(_tz()).date()
        except ValueError:
            return "invalid_fan_date", {}
        today = _now().astimezone(_tz()).date()
        if day > today:
            return "invalid_fan_date", {}
        if (today - day).days > int(rules()["back_days"]):
            return "fan_date_too_old", {}
        if not str(data.get("screen_token") or "").strip():
            return "proof_required", {}
        taken = pg_one(
            """SELECT f.operator_id::text AS operator_id FROM miniapp_fixations f
               WHERE f.fan=%s AND f.status = ANY(%s) LIMIT 1""",
            (fan, list(OPEN_FIX_STATUSES)),
        )
        if taken:
            return ("fan_already_yours" if taken["operator_id"] == str(operator_id) else "fan_taken"), {}
        return None, {"fan": fan, "fan_reached_at": day.isoformat()}
    if kind in ("fix_confirm", "fix_growth"):
        fid = str(data.get("fixation_id") or "").strip()
        if not fid:
            return "fixation_required", {}
        mark_overdue()
        f = pg_one("SELECT * FROM miniapp_fixations WHERE id::text=%s AND operator_id::text=%s", (fid, str(operator_id)))
        if not f:
            return "fixation_not_found", {}
        need = ("active", "overdue") if kind == "fix_confirm" else ("confirmed",)
        if f["status"] not in need:
            return "fixation_wrong_status", {}
        if not str(data.get("screen_token") or "").strip() and "OF:" not in str(data.get("note") or ""):
            return "proof_or_link_required", {}
        extra = {"fixation_id": str(f["id"]), "fan": f["fan"]}
        if kind == "fix_growth" and growth_used(str(f["id"])):
            # Spec: one counted growth per fixation per period; extra ones are accepted with no points.
            extra["over_limit"] = True
            extra["note"] = (str(data.get("note") or "") + " | сверх лимита").strip(" |")
        return None, extra
    return None, {}


def on_kpi_created(entry: dict):
    """After a KPI entry is saved: create / move the fixation it belongs to."""
    kind = kind_of(entry.get("entry_subtype"))
    if kind not in ("fix_new", "fix_confirm"):
        return
    meta = _payload(entry.get("meta_json"))
    if kind == "fix_new":
        day = date.fromisoformat(meta.get("fan_reached_at"))
        pg_exec(
            """INSERT INTO miniapp_fixations (id, operator_id, model_id, fan, reached80_on, deadline_at, status, new_entry_id)
               VALUES (%s,%s,%s,%s,%s,%s,'pending_new',%s)""",
            (str(uuid4()), str(entry["operator_id"]), str(entry["model_id"]) if entry.get("model_id") else None,
             meta["fan"], day, _deadline(day), str(entry["id"])),
        )
    else:
        pg_exec(
            """UPDATE miniapp_fixations SET status='pending_confirm', confirm_entry_id=%s, confirm_submitted_at=now(),
                   updated_at=now() WHERE id::text=%s""",
            (str(entry["id"]), meta.get("fixation_id")),
        )


def is_owner_user(user_id, conn=None) -> bool:
    from app.services.access import OWNER_TELEGRAM_IDS

    if not user_id:
        return False
    u = pg_one("SELECT telegram_id FROM app_users WHERE id::text=%s", (str(user_id),), conn=conn) or {}
    return int(u.get("telegram_id") or 0) in OWNER_TELEGRAM_IDS


def own_entry_error(operator_id, user_id, conn=None) -> str | None:
    """A teamlead who is also a chatter can't decide his own payments/fixations (owners can)."""
    if not operator_id or not user_id:
        return None
    mine = pg_one("SELECT 1 AS ok FROM operators WHERE id::text=%s AND user_id::text=%s",
                  (str(operator_id), str(user_id)), conn=conn)
    if not mine or is_owner_user(user_id, conn=conn):
        return None
    return "own_entry"


def _team_lead_error(team_id, user_id, conn=None) -> str | None:
    from app.repositories.teams_repo import team_lead_ids

    scheme = team_scheme(team_id)
    if scheme not in ("king", "tiger"):
        return None
    team = pg_one("SELECT payload_json FROM miniapp_teams WHERE id::text=%s", (str(team_id),), conn=conn) or {}
    leads = team_lead_ids(team.get("payload_json") or {})
    if str(user_id) in leads:
        return None
    if leads:
        return "not_your_chatter"
    return "king_events_owner_only" if scheme == "king" else None


def approver_error(entry: dict, user_id: str, conn=None) -> str | None:
    """Bonus events: a teamlead of the chatter's team or an owner (King: its teamlead = Head, else owners)."""
    kind = kind_of(entry.get("entry_subtype"))
    if not kind or kind in SHIFT_POINTS:
        return None
    if is_owner_user(user_id, conn=conn):
        return None
    return _team_lead_error(operator_team_at(str(entry["operator_id"])), user_id, conn=conn)


def hidden_queue_ids(user_id) -> list[str]:
    """New admin notifications this admin can't decide: his own entries and bonus events of other teamleads'
    chatters (spec item 9: a teamlead's queue holds only his chatters)."""
    if not user_id or is_owner_user(user_id):
        return []
    rows = pg_fetch(
        """SELECT n.id::text AS id, n.operator_id::text AS operator_id, o.user_id::text AS op_user,
                  e.entry_type, e.entry_subtype, COALESCE(n.payload_json->>'cancel','') AS cancel
           FROM admin_notifications n
           LEFT JOIN operators o ON o.id = n.operator_id
           LEFT JOIN income_entries e ON n.related_entity_type='income_entry' AND e.id = n.related_entity_id
           WHERE n.status='new' AND n.type='payment_confirmation'
             AND COALESCE(n.payload_json->>'target','admin')='admin'
             AND COALESCE(n.payload_json->>'require_action','true') NOT IN ('false','False','0')
             AND (o.user_id::text=%s OR e.entry_type='kpi')""",
        (str(user_id),),
    ) or []
    hidden, by_team = [], {}
    for r in rows:
        if r.get("op_user") == str(user_id):
            hidden.append(r["id"])
            continue
        if r.get("cancel") in ("true", "True", "1") or not r.get("operator_id"):
            continue
        kind = kind_of(r.get("entry_subtype"))
        if not kind or kind in SHIFT_POINTS:
            continue
        team_id = operator_team_at(r["operator_id"])
        if team_id not in by_team:
            by_team[team_id] = _team_lead_error(team_id, user_id)
        if by_team[team_id]:
            hidden.append(r["id"])
    return hidden


def on_entry_decided(entry: dict, decision: str, user_id: str | None = None, conn=None):
    """After an admin approved/rejected an income entry."""
    try:
        etype = entry.get("entry_type")
        if etype in ("standard", "alt") and decision == "rejected":
            recheck_shift_for_entry(entry)
            return
        if etype in ("standard", "alt") and decision == "approved":
            auto_fix_shift_at(str(entry.get("operator_id") or ""), entry.get("occurred_at"))
            return
        kind = kind_of(entry.get("entry_subtype"))
        if etype != "kpi" or not kind:
            return
        eid = str(entry["id"])
        op_id = str(entry["operator_id"])
        if kind == "fix_new":
            f = pg_one("SELECT * FROM miniapp_fixations WHERE new_entry_id::text=%s", (eid,), conn=conn)
            if not f or f.get("status") != "pending_new":
                return  # already confirmed / overdue / released: a decision on the old request changes nothing
            if decision == "approved":
                pg_exec("UPDATE miniapp_fixations SET status=CASE WHEN deadline_at < now() THEN 'overdue' ELSE 'active' END, updated_at=now() WHERE id=%s", (f["id"],), conn=conn)
                days = (f["deadline_at"].astimezone(_tz()).date() - _now().astimezone(_tz()).date()).days
                _notify_operator(op_id, "Закреп подтверждён",
                                 f"Фан {f['fan']}: дедлайн {f['deadline_at'].astimezone(_tz()):%d.%m}, осталось {max(days,0)} дн. до $150 net.")
            else:
                pg_exec("UPDATE miniapp_fixations SET status='rejected', updated_at=now() WHERE id=%s", (f["id"],), conn=conn)
        elif kind == "fix_confirm":
            f = pg_one("SELECT * FROM miniapp_fixations WHERE confirm_entry_id::text=%s", (eid,), conn=conn)
            if not f:
                return
            if decision == "approved":
                pg_exec("UPDATE miniapp_fixations SET status='confirmed', confirmed_at=now(), updated_at=now() WHERE id=%s", (f["id"],), conn=conn)
                _after_tiger_event(op_id, f"Закреп {f['fan']} подтверждён на $150")
            else:
                pg_exec("""UPDATE miniapp_fixations SET status=CASE WHEN deadline_at < now() THEN 'overdue' ELSE 'active' END,
                           confirm_entry_id=NULL, confirm_submitted_at=NULL, updated_at=now() WHERE id=%s""", (f["id"],), conn=conn)
        elif kind == "fix_growth" and decision == "approved":
            _after_tiger_event(op_id, "Развитие закрепа подтверждено")
    except Exception:
        log.exception("bonus on_entry_decided failed")


def _after_tiger_event(operator_id: str, title: str):
    clear_cache()
    try:
        s = period_summary(operator_id)
        if s["tiger_on"]:
            _notify_operator(operator_id, title, f"+1 тигрик, всего за период {s['tigers']}.")
        else:
            _notify_operator(operator_id, title, f"Подтверждённых закрепов за период: {s['confirmed_fixations']}.")
    except Exception:
        log.exception("tiger notify failed")
    notify_levels(operator_id)


def decide_fixation_payload(fix_id: str, decision: str, comment: str, user_id: str):
    """Overdue fixation: «Подтверждаю» (comment required) -> confirmed, «Снимаю» -> released."""
    f = pg_one("SELECT * FROM miniapp_fixations WHERE id::text=%s", (str(fix_id),))
    if not f:
        return {"ok": False, "error": "not_found"}, 404
    mark_overdue()
    f = pg_one("SELECT * FROM miniapp_fixations WHERE id::text=%s", (str(fix_id),))
    err = own_entry_error(f["operator_id"], user_id) or approver_error(
        {"entry_subtype": label_of("fix_confirm"), "operator_id": f["operator_id"]}, user_id)
    if err:
        return {"ok": False, "error": err}, 403
    comment = " ".join(str(comment or "").split())[:300]
    if decision == "confirm":
        if f["status"] not in ("overdue", "active"):
            return {"ok": False, "error": "wrong_status"}, 409
        if not comment:
            return {"ok": False, "error": "comment_required"}, 400
        pg_exec("""UPDATE miniapp_fixations SET status='confirmed', confirmed_at=now(), confirmed_by_decision=true,
                   decided_by_user_id=%s, decision_comment=%s, updated_at=now() WHERE id=%s""", (user_id, comment, f["id"]))
        _after_tiger_event(str(f["operator_id"]), f"Закреп {f['fan']} подтверждён")
    elif decision == "release":
        if f["status"] in ("released", "rejected"):
            return {"ok": False, "error": "wrong_status"}, 409
        pg_exec("""UPDATE miniapp_fixations SET status='released', released_at=now(), decided_by_user_id=%s,
                   decision_comment=%s, updated_at=now() WHERE id=%s""", (user_id, comment, f["id"]))
        _notify_operator(str(f["operator_id"]), "Закреп снят", f"Фан {f['fan']} вернулся в общий пул.")
    else:
        return {"ok": False, "error": "invalid_decision"}, 400
    try:
        from app.services.settings_log_service import record

        record("bonus_fixation", f["fan"], f["status"], "confirmed" if decision == "confirm" else "released", user_id)
    except Exception:
        pass
    clear_cache()
    return {"ok": True, "fixation": get_fixation(fix_id)}, 200


# ---------------------------------------------------------------- shifts 100+/250+

def _shift_for(operator_id: str, at: datetime | None = None):
    at = at or _now()
    return pg_one(
        """SELECT * FROM shift_sessions WHERE operator_id::text=%s AND status <> 'rejected'
             AND started_at <= %s AND (ended_at IS NULL OR ended_at >= %s)
           ORDER BY started_at DESC LIMIT 1""",
        (str(operator_id), at, at),
    )


_LATE_ONLY_APPROVED = """
             AND (NOT COALESCE((meta_json->>'late_income')::boolean, false) OR status IN ('approved','cancel_requested'))"""


def _shift_end(shift: dict, now: datetime, max_hours) -> datetime:
    return min(shift.get("ended_at") or now, shift["started_at"] + timedelta(hours=float(max_hours)))


def _is_running(shift: dict, now: datetime, max_hours) -> bool:
    return not shift.get("ended_at") and now < shift["started_at"] + timedelta(hours=float(max_hours))


def shift_day_money(day: date, shifts: list, pays: list, now: datetime, max_hours, tz) -> dict:
    """Money of one shift date (owner, 2026-12-26). A shift owns the payments made during it and belongs to the date
    it started; a shift left open owns only its first `max_hours`. Payments outside every shift belong to their own
    calendar date and are added to the shift of that date; without a shift the date counts on its own.
    Two shifts of one date do not add up: the better one counts."""
    spans = [(s, s["started_at"], _shift_end(s, now, max_hours)) for s in sorted(shifts, key=lambda x: x["started_at"])]
    by_shift: dict = {}
    outside = []
    for p in pays:
        owner = None
        for s, start, end in spans:
            if start <= p["occurred_at"] <= end:
                owner = str(s["id"])
        if owner:
            by_shift.setdefault(owner, []).append(p)
        elif p["occurred_at"].astimezone(tz).date() == day:
            outside.append(p)

    def total_of(rows):
        return sum((Decimal(str(r["amount"] or 0)) for r in rows), Decimal("0"))

    own = [s for s, start, _ in spans if start.astimezone(tz).date() == day]
    best = max(own, key=lambda s: total_of(by_shift.get(str(s["id"]), [])), default=None)
    rows = (by_shift.get(str(best["id"]), []) if best else []) + outside
    models: dict = {}
    for r in rows:
        models[r["model_id"]] = models.get(r["model_id"], Decimal("0")) + Decimal(str(r["amount"] or 0))
    return {"total": float(total_of(rows)), "shift": best,
            "model_id": max(models, key=models.get) if models else None,
            "last_at": max((r["occurred_at"] for r in rows), default=None)}


def _day_bounds(day: date) -> tuple[datetime, datetime]:
    tz = _tz()
    return datetime.combine(day, dtime(), tzinfo=tz), datetime.combine(day + timedelta(days=1), dtime(), tzinfo=tz)


def _day_shifts(operator_id: str, start: datetime, end: datetime) -> list[dict]:
    return pg_fetch(
        """SELECT * FROM shift_sessions WHERE operator_id::text=%s AND status <> 'rejected'
             AND started_at >= %s AND started_at < %s ORDER BY started_at""",
        (str(operator_id), start, end),
    ) or []


def _day_payments(operator_id: str, start: datetime, end: datetime) -> list[dict]:
    """Net payments: platform ones count at once, Crypto/TG Wallet/PayPal/card when approved.
    Late payments (долеты) count by the time the money came, and only once they are approved."""
    return pg_fetch(
        """SELECT occurred_at, amount, model_id::text AS model_id
           FROM income_entries WHERE operator_id::text=%s AND entry_type IN ('standard','alt')
             AND ((entry_type='standard' AND status IN ('approved','pending_admin','cancel_requested'))
                  OR (entry_type='alt' AND status='approved'))
             AND occurred_at >= %s AND occurred_at < %s""" + _LATE_ONLY_APPROVED,
        (str(operator_id), start, end),
    ) or []


def day_money(operator_id: str, day: date) -> dict:
    max_hours = rules()["shift_max_hours"]
    span = timedelta(hours=float(max_hours))
    start, end = _day_bounds(day)
    return shift_day_money(day, _day_shifts(operator_id, start - span, end), _day_payments(operator_id, start, end + span),
                           _now(), max_hours, _tz())


def _shift_day(shift: dict) -> date:
    return shift["started_at"].astimezone(_tz()).date()


def shift_total(operator_id: str, shift: dict) -> tuple[float, str | None]:
    m = day_money(operator_id, _shift_day(shift))
    return m["total"], m["model_id"]


def _day_kpi_entry(operator_id: str, day: date, conn=None):
    """The shift KPI entry of a date (one per date; the highest if older data has two)."""
    rows = pg_fetch(
        """SELECT * FROM income_entries WHERE operator_id::text=%s AND entry_type='kpi'
             AND meta_json->>'shift_date'=%s AND status IN ('approved','pending_admin') ORDER BY created_at DESC""",
        (str(operator_id), day.isoformat()), conn=conn,
    ) or []
    return max(rows, key=lambda e: SHIFT_POINTS.get(kind_of(e.get("entry_subtype")), 0), default=None)


def _day_state(operator_id: str, day: date, money: dict, existing: dict | None) -> dict:
    r = rules()
    total = money["total"]
    level = 250 if total >= r["shift_high"] else (100 if total >= r["shift_min"] else 0)
    fixed = 0
    if existing:
        fixed = 250 if kind_of(existing.get("entry_subtype")) == "shift250" else 100
    return {"total": round(total, 2), "level": level, "fixed": fixed, "can_fix": level > fixed, "date": day.isoformat()}


def shift_kpi_state(operator_id: str, shift: dict | None = None) -> dict:
    shift = shift or _shift_for(operator_id)
    if not shift:
        return {"ok": True, "shift_id": None, "level": 0, "fixed": 0, "can_fix": False}
    r = rules()
    day = _shift_day(shift)
    st = _day_state(operator_id, day, day_money(operator_id, day), _day_kpi_entry(operator_id, day))
    return {"ok": True, "shift_id": str(shift["id"]), **st, "shift_min": r["shift_min"], "shift_high": r["shift_high"],
            "label": label_of("shift250" if st["level"] == 250 else "shift100") if st["level"] else "",
            "closed": bool(shift.get("ended_at")),
            "started_at": shift["started_at"].isoformat(),
            "ended_at": shift["ended_at"].isoformat() if shift.get("ended_at") else None}


def _bonus_released_at() -> datetime | None:
    """When shift 100+/250+ fixing appeared (the item 9 migration); older shifts are never offered."""
    def load():
        row = pg_one("SELECT updated_at FROM miniapp_schema_meta WHERE key='miniapp_bonus_system_v1'") or {}
        return row.get("updated_at")

    return _cached(("released",), 600, load)


def _shift_fix_window_start() -> datetime:
    """A closed shift can still be fixed for back_days days: late payments (долеты) come after the shift ended."""
    start = _now() - timedelta(days=int(rules()["back_days"]))
    released = _bonus_released_at()
    return max(start, released) if released else start


def _first_shift_day() -> date | None:
    """Shift dates before the bonus start (16.12.2026) never get a new shift KPI."""
    start = bonus_from() or _bonus_released_at()
    return start.astimezone(_tz()).date() if start else None


def _counts_tigers(operator_id: str) -> bool:
    return SCHEME_FLAGS.get(operator_scheme(operator_id), (False, False))[0]


def auto_fix_shift_at(operator_id: str, at: datetime | None):
    """A payment landed (sent, sent late or approved): the shift 100+/250+ of its date counts by itself.
    Only the shift that is running now keeps its own «Зафиксировать KPI» window until it is closed."""
    try:
        if not at or not operator_id:
            return None
        op_id = str(operator_id)
        max_hours = rules()["shift_max_hours"]
        now = _now()
        day = at.astimezone(_tz()).date()
        for s in _day_shifts(op_id, at - timedelta(hours=float(max_hours)), at + timedelta(seconds=1)):
            if s["started_at"] <= at <= _shift_end(s, now, max_hours):
                day = _shift_day(s)
        return count_shift_day(op_id, day)
    except Exception:
        log.exception("auto shift KPI failed")
        return None


def count_shift_day(operator_id: str, day: date):
    """Counts the shift KPI of one date if its money reached a higher level; None = nothing to count."""
    first = _first_shift_day()
    if first and day < first:
        return None
    max_hours = rules()["shift_max_hours"]
    now = _now()
    start, end = _day_bounds(day)
    if any(_shift_day(s) == day and _is_running(s, now, max_hours) for s in _day_shifts(operator_id, start, end)):
        return None
    money = day_money(operator_id, day)
    st = _day_state(operator_id, day, money, _day_kpi_entry(operator_id, day))
    if not st["can_fix"]:
        return None
    user = pg_one("SELECT user_id::text AS uid FROM operators WHERE id::text=%s", (str(operator_id),)) or {}
    payload, status = _save_day_kpi(operator_id, user.get("uid"), day, money, st)
    if status != 200:
        return None
    before = SHIFT_POINTS.get({250: "shift250", 100: "shift100"}.get(st["fixed"], ""), 0)
    added = SHIFT_POINTS["shift250" if st["level"] == 250 else "shift100"] - before
    _notify_operator(operator_id, f"Смена {day:%d.%m} засчитана: {st['level']}+",
                     f"Сумма ${st['total']:.2f} net" + (f", +{added} 🐯." if _counts_tigers(operator_id) else "."))
    return payload


def count_missed_shift_days(date_from: date | None = None) -> int:
    """Safety net (every half hour, last back_days days) and the one-time catch-up: dates of tiger chatters that
    reached 100+/250+ and were not counted, e.g. the shift was left open and nobody pressed the button."""
    today = _now().astimezone(_tz()).date()
    day = date_from or today - timedelta(days=int(rules()["back_days"]))
    n = 0
    ops = [str(o["id"]) for o in pg_fetch("SELECT id FROM operators WHERE is_active ORDER BY created_at") or []]
    ops = [o for o in ops if _counts_tigers(o)]
    while day <= today:
        for op_id in ops:
            try:
                if count_shift_day(op_id, day):
                    n += 1
            except Exception:
                log.exception("shift day count failed")
        day += timedelta(days=1)
    return n


def on_shift_closed(shift: dict | None):
    """The chatter closed the shift without «Зафиксировать KPI»: it counts anyway."""
    try:
        if shift and shift.get("started_at"):
            count_shift_day(str(shift["operator_id"]), _shift_day(shift))
    except Exception:
        log.exception("shift KPI on close failed")


def autofix_late_shifts_once() -> int:
    """One-time: closed shifts since the release that reached 100+/250+ only with late payments or with
    payments approved after the shift ended."""
    released = _bonus_released_at()
    if not released:
        return 0
    n = 0
    for sh in pg_fetch(
        """SELECT DISTINCT s.id, s.operator_id::text AS operator_id, s.started_at FROM shift_sessions s
           JOIN income_entries i ON i.operator_id=s.operator_id AND i.entry_type IN ('standard','alt')
                AND i.occurred_at BETWEEN s.started_at AND s.ended_at
                AND (COALESCE((i.meta_json->>'late_income')::boolean, false) OR i.created_at > s.ended_at
                     OR i.approved_at > s.ended_at)
           WHERE s.status <> 'rejected' AND s.ended_at IS NOT NULL AND s.ended_at >= %s
           ORDER BY s.started_at""",
        (released,),
    ) or []:
        if auto_fix_shift_at(sh["operator_id"], sh["started_at"] + timedelta(seconds=1)):
            n += 1
    return n


def fix_shift_kpi_payload(operator_id: str, user_id: str, shift_id: str | None = None):
    shift = pg_one("SELECT * FROM shift_sessions WHERE id::text=%s AND operator_id::text=%s", (str(shift_id), str(operator_id))) if shift_id else _shift_for(operator_id)
    if not shift or shift.get("status") == "rejected":
        return {"ok": False, "error": "no_shift"}, 400
    if shift.get("ended_at") and shift["ended_at"] < _shift_fix_window_start():
        return {"ok": False, "error": "shift_too_old"}, 409
    st = shift_kpi_state(operator_id, shift)
    if not st["can_fix"]:
        return {"ok": False, "error": "nothing_to_fix", "state": st}, 409
    day = _shift_day(shift)
    payload, status = _save_day_kpi(operator_id, user_id, day, day_money(operator_id, day), st)
    if status == 200:
        payload["state"] = shift_kpi_state(operator_id, shift)
    return payload, status


def _save_day_kpi(operator_id: str, user_id: str | None, day: date, money: dict, st: dict):
    shift = money["shift"]
    total = money["total"]
    label = label_of("shift250" if st["level"] == 250 else "shift100")
    when = f"{shift['started_at'].astimezone(_tz()):%d.%m %H:%M}" if shift else f"{day:%d.%m}"
    meta = {"auto_shift": True, "shift_total": round(total, 2), "shift_date": day.isoformat(),
            "note": f"Смена {when}: ${total:.2f} net"}
    if shift:
        meta["shift_id"] = str(shift["id"])
    occurred_at = min((shift.get("ended_at") if shift else money["last_at"]) or _now(), _now())
    with pg_conn() as conn:
        # Two requests (a payment and the half-hour check) must not create the entry twice.
        pg_one("SELECT pg_advisory_xact_lock(hashtext(%s)) IS NULL AS ok", (f"shift-kpi:{operator_id}:{day}",), conn=conn)
        existing = _day_kpi_entry(operator_id, day, conn=conn)
        if existing and SHIFT_POINTS.get(kind_of(existing.get("entry_subtype")), 0) >= SHIFT_POINTS["shift250" if st["level"] == 250 else "shift100"]:
            return {"ok": False, "error": "nothing_to_fix"}, 409
        if existing:
            # 100+ is replaced by 250+ (a shift gives at most 2 tigers).
            pg_exec("UPDATE income_entries SET entry_subtype=%s, meta_json=%s::jsonb, approved_at=now() WHERE id=%s",
                    (label, json.dumps({**_payload(existing.get("meta_json")), **meta}), existing["id"]), conn=conn)
            entry = existing
        else:
            if not money["model_id"]:
                return {"ok": False, "error": "no_payments"}, 400
            entry = pg_one(
                """INSERT INTO income_entries (operator_id, model_id, entry_type, entry_subtype, amount, meta_json, status,
                       occurred_at, approved_at)
                   VALUES (%s,%s,'kpi',%s,0,%s::jsonb,'approved',%s, now()) RETURNING *""",
                (str(operator_id), money["model_id"], label, json.dumps(meta), occurred_at),
                conn=conn,
            )
            pg_exec("INSERT INTO income_entry_events (income_entry_id, actor_user_id, event_type, comment) VALUES (%s,%s,'approved',%s)",
                    (entry["id"], user_id, "auto shift KPI"), conn=conn)
    clear_cache()
    notify_levels(str(operator_id))
    return {"ok": True, "entry_id": str(entry["id"])}, 200


def recheck_shift_for_entry(entry: dict):
    """A payment was rejected: the shift KPI goes down to 100+ or is removed (with a message to the chatter)."""
    occ = entry.get("occurred_at")
    if not occ:
        return
    op_id = str(entry["operator_id"])
    # The date the payment counted for: its shift's date, else its own (both are checked, only a real drop acts).
    shift = _shift_for(op_id, occ)
    for day in sorted({_shift_day(shift) if shift else occ.astimezone(_tz()).date(), occ.astimezone(_tz()).date()}):
        _recheck_shift_day(op_id, day)


def _recheck_shift_day(op_id: str, day: date):
    existing = _day_kpi_entry(op_id, day)
    if not existing or not _payload(existing.get("meta_json")).get("auto_shift"):
        return
    r = rules()
    total = day_money(op_id, day)["total"]
    cur = kind_of(existing.get("entry_subtype"))
    if total >= r["shift_high"] or (cur == "shift100" and total >= r["shift_min"]):
        return
    if total >= r["shift_min"]:
        pg_exec("UPDATE income_entries SET entry_subtype=%s WHERE id=%s", (label_of("shift100"), existing["id"]))
        _notify_operator(op_id, "KPI смены понижен до 100+", f"После отклонения платежа сумма смены ${total:.2f}.")
    else:
        pg_exec("""UPDATE income_entries SET status='rejected', rejected_at=now(),
                   meta_json = meta_json || jsonb_build_object('rejection', jsonb_build_object('code','other','label','Сумма смены ниже порога'))
                   WHERE id=%s""", (existing["id"],))
        _notify_operator(op_id, "KPI смены снят", f"После отклонения платежа сумма смены ${total:.2f}, меньше ${r['shift_min']}.")
    clear_cache()


# ---------------------------------------------------------------- payloads

def my_payload(operator_id: str):
    s = period_summary(operator_id)
    s["fixations"] = list_fixations(operator_id=operator_id, statuses=list(OPEN_FIX_STATUSES), limit=100)
    for r in s["fixations"]:
        r.pop("lead_uid", None)
        r.pop("lead_uids", None)
        r.pop("op_uid", None)
    s["shift_kpi"] = shift_kpi_state(operator_id)
    s["back_days"] = int(rules()["back_days"])
    return {"ok": True, "bonus": s}, 200


def _lead_ids(row: dict) -> list[str]:
    """Teamleads of the fixation's team (a team may have several)."""
    from app.repositories.teams_repo import team_lead_ids

    return team_lead_ids({"teamlead_user_id": row.get("lead_uid"), "teamlead_user_ids": row.get("lead_uids")})


def can_decide_row(row: dict, scope) -> bool:
    """Tiger: a teamlead of the team (any admin if it has none); King: its teamlead (Head); never one's own."""
    if getattr(scope, "is_owner", False):
        return True
    uid = str(getattr(scope, "user_id", "") or "")
    if row.get("op_uid") and str(row.get("op_uid")) == uid:
        return False
    leads = row.get("lead_uids") if isinstance(row.get("lead_uids"), list) else _lead_ids(row)
    if row.get("scheme") == "king":
        return uid in leads
    return row.get("scheme") == "tiger" and (not leads or uid in leads)


def fixations_payload(scope, mine: bool = False):
    """All fixations of the agency (spec: admins, teamleads, Head, owner). A teamlead sees his team(s) by
    default and can switch to the whole agency; others see everything at once."""
    team_ids = None
    own = [str(x) for x in (getattr(scope, "own_team_ids", ()) or ()) if x]
    if mine and own and not getattr(scope, "is_owner", False):
        team_ids = own
    rows = list_fixations(team_ids=team_ids)
    for r in rows:
        r["can_decide"] = can_decide_row(r, scope)
        r.pop("lead_uid", None)
        r.pop("lead_uids", None)
        r.pop("op_uid", None)
    teams = pg_fetch("SELECT id::text AS id, name FROM miniapp_teams WHERE is_active ORDER BY sort_order, name") or []
    return {"ok": True, "fixations": rows, "teams": teams, "mine": team_ids is not None,
            "can_switch": bool(own) and not getattr(scope, "is_owner", False)}, 200


def fan_history_payload(fan: str):
    fan = normalize_fan(fan)
    if not fan:
        return {"ok": False, "error": "fan_required"}, 400
    rows = pg_fetch(_FIX_SELECT + " WHERE f.fan=%s ORDER BY f.created_at DESC", (fan,)) or []
    return {"ok": True, "fan": fan, "history": [_fix_row_out(r) for r in rows]}, 200


def operator_payload(operator_id: str):
    """The same blocks the chatter sees, for his teamlead's card (one source of numbers)."""
    s = period_summary(operator_id)
    s["fixations"] = list_fixations(operator_id=operator_id, statuses=list(OPEN_FIX_STATUSES), limit=100)
    for r in s["fixations"]:
        r.pop("lead_uid", None)
        r.pop("lead_uids", None)
        r.pop("op_uid", None)
    return {"ok": True, "bonus": s}, 200


# ---------------------------------------------------------------- notifications / reminders

def _notify_operator(operator_id: str, title: str, body: str):
    try:
        from app.services.runtime_support_service import insert_operator_notification

        insert_operator_notification(operator_id, title, body, {"kind": "bonus_info"},
                                     related_entity_type="bonus", related_entity_id=None)
    except Exception:
        log.exception("bonus notify operator failed")


def _approver_chat_ids(operator_id: str) -> list:
    from app.services.access import OWNER_TELEGRAM_IDS
    from app.repositories.notification_rules_repo import target_teamlead_users

    team_id = operator_team_at(operator_id)
    ids = []
    if team_scheme(team_id) != "king":
        ids += [u.get("telegram_id") for u in target_teamlead_users(team_id) or [] if u.get("telegram_id")]
    if not ids:
        ids = list(OWNER_TELEGRAM_IDS)
    return ids


def _send_once(key: str, chat_ids, text: str) -> bool:
    row = pg_one("INSERT INTO miniapp_bonus_reminders (key) VALUES (%s) ON CONFLICT DO NOTHING RETURNING key", (key,))
    if not row:
        return False
    from app.services.runtime_support_service import _telegram_send_message

    for cid in chat_ids or []:
        try:
            _telegram_send_message(cid, text)
        except Exception:
            pass
    return True


def backfill_fixations(days: int = 14) -> int:
    """Once, at release: «Новый закреп 80+» entries of the last `days` days become fixation records, so
    chatters can confirm fixations they started before item 9. Confirmations already approved for the same
    fan close them. Fan = from the OnlyFans/Telegram note, else a placeholder with the entry number."""
    clear_cache()
    kinds = _kind_map()
    new_labels = [l for l, k in kinds.items() if k == "fix_new"]
    conf_labels = [l for l, k in kinds.items() if k == "fix_confirm"]
    if not new_labels:
        return 0
    n = 0
    rows = pg_fetch(
        """SELECT * FROM income_entries WHERE entry_type='kpi' AND entry_subtype = ANY(%s)
             AND (status='pending_admin' OR (status='approved' AND occurred_at > now() - (%s || ' days')::interval))
           ORDER BY occurred_at""",
        (new_labels, str(int(days))),
    ) or []
    for e in rows:
        if pg_one("SELECT 1 AS x FROM miniapp_fixations WHERE new_entry_id=%s", (e["id"],)):
            continue
        meta = _payload(e.get("meta_json"))
        fan = fan_from_note(meta.get("note")) or f"заявка-{str(e['id'])[:8]}"
        day = (e.get("occurred_at") or e["created_at"]).astimezone(_tz()).date()
        status = "pending_new" if e["status"] == "pending_admin" else ("overdue" if _deadline(day) < _now() else "active")
        conf = None
        if conf_labels and not fan.startswith("заявка-"):
            conf = pg_one(
                """SELECT id, status, approved_at, created_at FROM income_entries
                   WHERE entry_type='kpi' AND entry_subtype = ANY(%s) AND operator_id=%s AND status IN ('approved','pending_admin')
                     AND created_at >= %s AND lower(COALESCE(meta_json->>'note','')) LIKE %s
                   ORDER BY created_at LIMIT 1""",
                (conf_labels, e["operator_id"], e["created_at"], "%" + fan + "%"),
            )
        confirm_entry_id = confirmed_at = submitted = None
        if conf:
            confirm_entry_id, submitted = conf["id"], conf["created_at"]
            if conf["status"] == "approved":
                status, confirmed_at = "confirmed", conf.get("approved_at") or conf["created_at"]
            else:
                status = "pending_confirm"
        pg_exec(
            """INSERT INTO miniapp_fixations (operator_id, model_id, fan, reached80_on, deadline_at, status, new_entry_id,
                   confirm_entry_id, confirm_submitted_at, confirmed_at, decision_comment)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'перенесено из записей до запуска бонусов')""",
            (e["operator_id"], e.get("model_id"), fan, day, _deadline(day), status, e["id"],
             confirm_entry_id, submitted, confirmed_at),
        )
        n += 1
    return n


def _released_at():
    from app.services.payout_extras_service import get_setting

    raw = get_setting("bonus_released_at", "")
    try:
        return datetime.fromisoformat(raw) if raw else _now()
    except ValueError:
        return _now()


def run_reminders() -> int:
    """Day 3 / day 6 reminders, deadline passed, events waiting > 24 h / > 48 h. Each message once."""
    from app.services.access import OWNER_TELEGRAM_IDS

    sent = 0
    r = rules()
    mark_overdue()
    tz = _tz()
    today = _now().astimezone(tz).date()
    released = _released_at()
    for f in pg_fetch("SELECT * FROM miniapp_fixations WHERE status IN ('active','overdue') AND created_at > %s", (released,)) or []:
        op = str(f["operator_id"])
        day_no = (today - f["reached80_on"]).days
        days_total = int(r["fix_days"])
        target = int(r["fix_target"])
        reminders = sorted(int(x) for x in r.get("remind_days") or [])
        for i, rd in enumerate(reminders):
            if f["status"] != "active" or day_no < rd:
                continue
            last = i == len(reminders) - 1
            left = max(days_total - rd, 0) + (0 if last else 1)
            if _send_once(f"fix:{f['id']}:d{rd}", _approver_chat_ids(op) if last else [],
                          f"Закреп {f['fan']}: осталось {left} дн. до дедлайна."):
                _notify_operator(op, "Закреп: напоминание", f"Фан {f['fan']}: осталось {left} дн. до ${target} net.")
                sent += 1
        if f["status"] == "overdue":
            if _send_once(f"fix:{f['id']}:overdue", [], ""):
                _send_overdue_card(f, _approver_chat_ids(op))
                _notify_operator(op, "Дедлайн закрепа истёк", f"Фан {f['fan']}: решение за тимлидом.")
                sent += 1
            age = _now() - f["deadline_at"]
            if age > timedelta(hours=48) and _send_once(f"fix:{f['id']}:overdue48", list(OWNER_TELEGRAM_IDS),
                                                         f"Закреп {f['fan']} просрочен больше 48 часов без решения."):
                sent += 1
    # KPI events of the bonus system waiting for approval
    kinds = {lbl for lbl, k in _kind_map().items() if k in ("fix_new", "fix_confirm", "fix_growth")}
    if kinds:
        for e in pg_fetch("""SELECT id, operator_id, entry_subtype, created_at FROM income_entries
                             WHERE entry_type='kpi' AND status='pending_admin' AND entry_subtype = ANY(%s)
                               AND created_at > %s""", (list(kinds), released)) or []:
            age = _now() - e["created_at"]
            if age > timedelta(hours=24) and _send_once(f"ev:{e['id']}:24", _approver_chat_ids(str(e["operator_id"])),
                                                         f"KPI «{e['entry_subtype']}» ждёт подтверждения больше 24 часов."):
                sent += 1
            if age > timedelta(hours=48) and _send_once(f"ev:{e['id']}:48", list(OWNER_TELEGRAM_IDS),
                                                         f"KPI «{e['entry_subtype']}» ждёт подтверждения больше 48 часов."):
                sent += 1
    try:
        count_missed_shift_days()
    except Exception:
        log.exception("missed shift days check failed")
    try:
        sent += release_fired_operators()
        sent += close_finished_periods()
    except Exception:
        log.exception("bonus period close failed")
    return sent


_worker_started = False


def start_reminder_worker(interval_sec: int = 1800):
    """Background loop in the web process; a Postgres advisory lock keeps it to one worker at a time."""
    global _worker_started
    import os
    import threading

    if _worker_started or not os.getenv("BOT_TOKEN"):
        return
    _worker_started = True

    def loop():
        time.sleep(60)
        while True:
            try:
                with pg_conn() as conn:
                    got = pg_one("SELECT pg_try_advisory_xact_lock(90909) AS ok", conn=conn)
                    if got and got.get("ok"):
                        run_reminders()
            except Exception:
                log.exception("bonus reminders failed")
            time.sleep(interval_sec)

    threading.Thread(target=loop, name="bonus-reminders", daemon=True).start()


# ---------------------------------------------------------------- limits / notifications (spec item 9, part 2)

def growth_used(fix_id: str, period: dict | None = None) -> bool:
    """A growth for this fixation is already approved or waiting in the current period."""
    period = period or period_for()
    labels = [lbl for lbl, k in _kind_map().items() if k == "fix_growth"]
    if not labels:
        return False
    row = pg_one(
        """SELECT 1 AS ok FROM income_entries
           WHERE entry_type='kpi' AND entry_subtype = ANY(%s) AND meta_json->>'fixation_id'=%s
             AND COALESCE((meta_json->>'over_limit')::boolean, false) = false
             AND (status='pending_admin' OR (status='approved' AND COALESCE(approved_at, occurred_at) BETWEEN %s AND %s))
           LIMIT 1""",
        (labels, str(fix_id), period["from"], period["to"]),
    )
    return bool(row)


def notify_levels(operator_id: str):
    """«Достигнут порог бонуса»: once per threshold per period."""
    try:
        clear_cache()
        s = period_summary(operator_id)
        pf = s["period_from"]
        if s["tiger_on"] and s["tiger_bonus"] > 0:
            if _send_once(f"lvl:{operator_id}:{pf}:t:{s['tiger_bonus']:g}", [], ""):
                nxt = s.get("tiger_next")
                tail = f", до следующего порога {nxt['left']} тигр." if nxt else ", это максимум"
                _notify_operator(operator_id, "Достигнут порог бонуса", f"Tiger Bonus +${s['tiger_bonus']:g}{tail}")
        if s["fix_on"] and s["fix_bonus"] > 0:
            if _send_once(f"lvl:{operator_id}:{pf}:f:{s['fix_bonus']:g}", [], ""):
                nxt = s.get("fix_next")
                tail = f", до следующего порога {nxt['left']} закр." if nxt else ", это максимум"
                _notify_operator(operator_id, "Достигнут порог бонуса", f"Бонус за закрепы +${s['fix_bonus']:g}{tail}")
    except Exception:
        log.exception("bonus level notify failed")


def _tg_send(chat_id, text: str, markup: dict | None = None) -> bool:
    import urllib.parse
    import urllib.request
    from app.config import BOT_TOKEN

    if not BOT_TOKEN or not chat_id:
        return False
    body = {"chat_id": chat_id, "text": text, "parse_mode": "HTML", "disable_web_page_preview": "true"}
    if markup:
        body["reply_markup"] = json.dumps(markup)
    try:
        req = urllib.request.Request(f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage",
                                     data=urllib.parse.urlencode(body).encode(), method="POST")
        with urllib.request.urlopen(req, timeout=5) as resp:
            return bool(json.loads(resp.read().decode("utf-8")).get("ok"))
    except Exception:
        return False


def _send_overdue_card(f: dict, chat_ids):
    """Spec: overdue fixation -> card to the approver with «Подтверждаю» and «Снимаю».
    «Снимаю» works right in the bot; «Подтверждаю» needs a comment, so it opens the app."""
    try:
        from app.services.runtime_support_service import _miniapp_url
        url = _miniapp_url()
    except Exception:
        url = ""
    op = pg_one("SELECT display_name FROM operators WHERE id=%s", (f["operator_id"],)) or {}
    text = (f"<b>Закреп просрочен</b>\nЧатер: {op.get('display_name') or ''}\nФан: {f['fan']}\n"
            f"$80 net: {f['reached80_on']:%d.%m}, дедлайн {f['deadline_at'].astimezone(_tz()):%d.%m} прошёл.")
    row = [{"text": "Снимаю", "callback_data": f"fx:release:{f['id']}"}]
    if url:
        row.insert(0, {"text": "Подтверждаю", "web_app": {"url": url}})
    for cid in chat_ids or []:
        _tg_send(cid, text, {"inline_keyboard": [row]})


def decide_from_telegram(fix_id: str, decision: str, telegram_id: int):
    u = pg_one("SELECT id::text AS id FROM app_users WHERE telegram_id=%s", (int(telegram_id),))
    if not u:
        return {"ok": False, "error": "forbidden"}, 403
    return decide_fixation_payload(fix_id, decision, "снят из Telegram", u["id"])


# ---------------------------------------------------------------- period snapshot

def snapshot_row(operator_id: str, period_from) -> dict | None:
    return pg_one(
        """SELECT * FROM miniapp_bonus_snapshots
           WHERE operator_id::text=%s AND period_from=%s AND reopened_at IS NULL""",
        (str(operator_id), period_from),
    )


def _bonus_operators(at: datetime | None = None) -> list[dict]:
    """Active chatters with a bonus scheme (their team's or their own)."""
    out = []
    own = {str(x["operator_id"]) for x in pg_fetch("SELECT operator_id FROM miniapp_operator_bonus_scheme") or []}
    for o in pg_fetch("""SELECT o.id::text AS id, o.display_name FROM operators o WHERE o.is_active ORDER BY o.display_name""") or []:
        team_id = operator_team_at(o["id"], at)
        if (team_id and team_scheme(team_id) != "none") or o["id"] in own:
            o["team_id"] = str(team_id or "")
            out.append(o)
    return out


def snapshot_period(period: dict, user_id: str | None = None) -> int:
    """Fix the results of a finished period (rate is in payroll; here tigers, fixations and both bonuses)."""
    n = 0
    for o in _bonus_operators(period["from"]):
        s = period_summary(o["id"], period)
        if s["scheme"] == "none":
            continue
        pg_exec(
            """INSERT INTO miniapp_bonus_snapshots (operator_id, period_from, period_to, scheme, tigers, confirmed,
                   tiger_bonus, fix_bonus, total, data, created_by_user_id)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s)""",
            (o["id"], period["from"], period["to"], s["scheme"], s["tigers"], s["confirmed_fixations"],
             s["tiger_bonus"], s["fix_bonus"], s["bonus_total"],
             json.dumps({"breakdown": s.get("tigers_breakdown") or {}, "team_id": o["team_id"]}), user_id),
        )
        n += 1
    clear_cache()
    return n


def _period_closed(period_from) -> bool:
    return bool(pg_one("SELECT 1 AS ok FROM miniapp_bonus_snapshots WHERE period_from=%s AND reopened_at IS NULL LIMIT 1",
                       (period_from,))) or bool(pg_one("SELECT 1 AS ok FROM miniapp_bonus_reminders WHERE key=%s",
                                                       (f"closed:{period_from.isoformat()}",)))


def close_finished_periods() -> int:
    """After 23:59 of the last day (Kyiv): snapshot the period and send the period results."""
    start = bonus_from()
    if not start:
        return 0
    prev = period_for(period_for()["from"] - timedelta(seconds=1))
    if prev["from"] < start or _period_closed(prev["from"]):
        return 0
    if pg_one("SELECT 1 AS ok FROM miniapp_bonus_snapshots WHERE period_from=%s LIMIT 1", (prev["from"],)):
        return 0  # reopened by the owner: stays open until he closes it again
    if not _send_once(f"closed:{prev['from'].isoformat()}", [], ""):
        return 0
    snapshot_period(prev)
    send_period_results(prev)
    return 1


def send_period_results(period: dict):
    rows = period_rows(period)
    for r_ in rows:
        if r_["scheme"] == "tiger":
            body = (f"Тигрики {r_['tigers']}, подтверждённых закрепов {r_['confirmed']}. "
                    f"Tiger Bonus ${r_['tiger_bonus']:g} + закрепы ${r_['fix_bonus']:g} = ${r_['total']:g}.")
        elif r_["scheme"] == "tiger_only":
            body = f"Тигрики {r_['tigers']}. Tiger Bonus ${r_['tiger_bonus']:g}."
        else:
            body = f"Подтверждённых закрепов {r_['confirmed']}. Бонус за закрепы ${r_['fix_bonus']:g}."
        _notify_operator(r_["operator_id"], f"Итог периода {period.get('label') or ''}".strip(), body)
    if not rows:
        return
    lines = [f"<b>Итог периода {period.get('label') or ''}</b>"]
    for r_ in rows:
        lines.append(f"{r_['name']}: тигр. {r_['tigers'] if r_['scheme'] in ('tiger', 'tiger_only') else '—'}, закр. {r_['confirmed']}, "
                     f"${r_['tiger_bonus']:g} + ${r_['fix_bonus']:g} = ${r_['total']:g}")
    text = "\n".join(lines)[:3900]
    from app.services.access import OWNER_TELEGRAM_IDS

    ids = set(OWNER_TELEGRAM_IDS)
    for t in pg_fetch("""SELECT DISTINCT u.telegram_id FROM miniapp_teams t
                         JOIN app_users u ON (u.id::text = t.payload_json->>'teamlead_user_id'
                              OR COALESCE(t.payload_json->'teamlead_user_ids', '[]'::jsonb) ? u.id::text)
                         WHERE t.is_active AND u.telegram_id IS NOT NULL
                           AND u.role='admin' AND u.status='active'""") or []:
        ids.add(t["telegram_id"])
    for cid in ids:
        _tg_send(cid, text)


def reopen_period_payload(period_from_iso: str, reason: str, scope):
    if not getattr(scope, "is_owner", False):
        return {"ok": False, "error": "forbidden"}, 403
    reason = " ".join(str(reason or "").split())[:300]
    if not reason:
        return {"ok": False, "error": "reason_required"}, 400
    try:
        pf = datetime.fromisoformat(period_from_iso)
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_period"}, 400
    rows = pg_fetch("""UPDATE miniapp_bonus_snapshots SET reopened_at=now(), reopen_reason=%s, reopened_by_user_id=%s
                       WHERE period_from=%s AND reopened_at IS NULL RETURNING id""", (reason, scope.user_id, pf)) or []
    if not rows:
        return {"ok": False, "error": "not_closed"}, 409
    _log_period(pf, "закрыт", f"переоткрыт: {reason}", scope.user_id)
    clear_cache()
    return {"ok": True}, 200


def close_period_payload(period_from_iso: str, scope):
    if not getattr(scope, "is_owner", False):
        return {"ok": False, "error": "forbidden"}, 403
    try:
        pf = datetime.fromisoformat(period_from_iso)
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_period"}, 400
    period = period_for(pf + timedelta(hours=12))
    if period["to"] >= _now():
        return {"ok": False, "error": "period_running"}, 409
    if snapshot_row_any(pf):
        return {"ok": False, "error": "already_closed"}, 409
    snapshot_period(period, scope.user_id)
    _log_period(pf, "переоткрыт", "закрыт", scope.user_id)
    return {"ok": True}, 200


def snapshot_row_any(period_from) -> bool:
    return bool(pg_one("SELECT 1 AS ok FROM miniapp_bonus_snapshots WHERE period_from=%s AND reopened_at IS NULL LIMIT 1",
                       (period_from,)))


def _log_period(pf, before, after, user_id):
    try:
        from app.services.settings_log_service import record

        record("bonus_period", period_for(pf + timedelta(hours=12)).get("label") or str(pf), before, after, user_id)
    except Exception:
        pass


# ---------------------------------------------------------------- reports: «Команда сейчас», итог периода

def _operator_rate(operator_id: str) -> str:
    try:
        from app.repositories import payroll_repo

        pcts = sorted({round(float(x.get("payout_percent") or 0) * 100, 1)
                       for x in payroll_repo.list_operator_model_payout_settings(operator_id) or []
                       if float(x.get("payout_percent") or 0) > 0})
    except Exception:
        pcts = []
    if not pcts:
        return ""
    f = lambda v: f"{v:g}%"
    return f(pcts[0]) if len(pcts) == 1 else f"{f(pcts[0])}–{f(pcts[-1])}"


def period_rows(period: dict, team_ids=None) -> list[dict]:
    """One row per chatter with a scheme: closed periods from the snapshot, the running one live."""
    out = []
    team_names = {str(t["id"]): t["name"] for t in pg_fetch("SELECT id, name FROM miniapp_teams") or []}
    snaps = {str(x["operator_id"]): x for x in pg_fetch(
        "SELECT * FROM miniapp_bonus_snapshots WHERE period_from=%s AND reopened_at IS NULL", (period["from"],)) or []}
    names = {str(o["id"]): o["display_name"] for o in pg_fetch("SELECT id, display_name FROM operators") or []}
    if snaps:
        items = []
        for op_id, x in snaps.items():
            data = _payload(x.get("data"))
            items.append((op_id, str(data.get("team_id") or ""), x))
    else:
        items = [(o["id"], o["team_id"], None) for o in _bonus_operators(period["from"])]
    for op_id, team_id, x in items:
        if team_ids is not None and team_id not in team_ids:
            continue
        if x:
            row = {"scheme": x["scheme"], "tigers": int(x["tigers"]), "confirmed": int(x["confirmed"]),
                   "tiger_bonus": float(x["tiger_bonus"]), "fix_bonus": float(x["fix_bonus"]), "total": float(x["total"]),
                   "pending": 0, "closed": True}
        else:
            s = period_summary(op_id, period)
            if s["scheme"] == "none":
                continue
            row = {"scheme": s["scheme"], "tigers": s["tigers"], "confirmed": s["confirmed_fixations"],
                   "tiger_bonus": s["tiger_bonus"], "fix_bonus": s["fix_bonus"], "total": s["bonus_total"],
                   "pending": len(s.get("pending") or []), "closed": False}
        row.update({"operator_id": op_id, "name": names.get(op_id, ""), "team_id": team_id,
                    "team_name": team_names.get(team_id, ""), "role": SCHEME_LABELS.get(row["scheme"], ""),
                    "rate": _operator_rate(op_id)})
        out.append(row)
    out.sort(key=lambda r_: (-r_["total"], -r_["tigers"], r_["name"]))
    return out


def _report_scope(scope, mine: bool):
    own = [str(x) for x in (getattr(scope, "own_team_ids", ()) or ()) if x]
    if mine and own and not getattr(scope, "is_owner", False):
        return own
    return None


def team_now_payload(scope, which: str = "current", mine: bool = True):
    cur = period_for()
    period = cur if which != "previous" else period_for(cur["from"] - timedelta(seconds=1))
    team_ids = _report_scope(scope, mine)
    rows = period_rows(period, team_ids)
    fixes = list_fixations(team_ids=team_ids, statuses=["active", "overdue", "pending_new", "pending_confirm"])
    hot = [f for f in fixes if f["status"] == "overdue" or (f["status"] == "active" and (f.get("days_left") or 0) <= 1)]
    pending_by = {}
    for r_ in rows:
        if r_["pending"]:
            pending_by[r_["name"]] = r_["pending"]
    days_left = max(0, (period["to"].astimezone(_tz()).date() - _now().astimezone(_tz()).date()).days)
    own = [str(x) for x in (getattr(scope, "own_team_ids", ()) or ()) if x]
    snap = pg_one("""SELECT MIN(created_at) AS closed_at, BOOL_OR(reopened_at IS NOT NULL) AS any_reopened
                     FROM miniapp_bonus_snapshots WHERE period_from=%s""", (period["from"],)) or {}
    return {
        "ok": True,
        "period": {"from": period["from"].isoformat(), "to": period["to"].isoformat(), "label": period.get("label") or "",
                   "days_left": days_left if which != "previous" else 0, "which": which},
        "closed": snapshot_row_any(period["from"]),
        "reopened": bool(snap.get("any_reopened")) and not snapshot_row_any(period["from"]),
        "can_reopen": bool(getattr(scope, "is_owner", False)) and which == "previous"
                      and bool(bonus_from()) and period["from"] >= bonus_from(),
        "rows": rows,
        "total": {"tigers": sum(r_["tigers"] for r_ in rows), "confirmed": sum(r_["confirmed"] for r_ in rows),
                  "tiger_bonus": round(sum(r_["tiger_bonus"] for r_ in rows), 2),
                  "fix_bonus": round(sum(r_["fix_bonus"] for r_ in rows), 2),
                  "total": round(sum(r_["total"] for r_ in rows), 2)},
        "hot": [{"fan": f["fan"], "operator_name": f["operator_name"], "days_left": f.get("days_left"), "status": f["status"]}
                for f in hot],
        "pending_by": [{"name": k, "count": v} for k, v in sorted(pending_by.items(), key=lambda kv: -kv[1])],
        "mine": team_ids is not None,
        "can_switch": bool(own) and not getattr(scope, "is_owner", False),
    }, 200


def period_csv(scope, which: str = "current", mine: bool = False) -> tuple[str, str]:
    data, _ = team_now_payload(scope, which, mine)
    import csv
    import io

    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow(["Чатер", "Роль", "Тигрики", "Подтверждённых закрепов", "$ за тигрики", "$ за закрепы", "Ставка"])
    for r_ in data["rows"]:
        w.writerow([r_["name"], r_["role"], r_["tigers"] if r_["scheme"] in ("tiger", "tiger_only") else "", r_["confirmed"],
                    f"{r_['tiger_bonus']:.2f}".replace(".", ","), f"{r_['fix_bonus']:.2f}".replace(".", ","), r_["rate"]])
    label = (data["period"]["label"] or "period").replace(" ", "_").replace(".", "-")
    return "﻿" + buf.getvalue(), f"bonus_{label}.csv"


# ---------------------------------------------------------------- edge cases

def release_fired_operators() -> int:
    """Spec: a chatter left the agency -> his open fixations are released, the fans go back to the pool."""
    rows = pg_fetch(
        """UPDATE miniapp_fixations f SET status='released', released_at=now(), decision_comment='чатер больше не в агентстве',
                  updated_at=now()
           FROM operators o
           WHERE o.id=f.operator_id AND NOT o.is_active AND f.status IN ('pending_new','active','pending_confirm','overdue')
           RETURNING f.id"""
    ) or []
    if rows:
        clear_cache()
    return len(rows)


def on_entry_cancelled(entry: dict):
    """An approved KPI event was cancelled (chargeback / mistake): undo its effect on the fixation."""
    try:
        kind = kind_of(entry.get("entry_subtype"))
        if entry.get("entry_type") != "kpi" or not kind:
            return
        eid = str(entry["id"])
        if kind == "fix_new":
            pg_exec("""UPDATE miniapp_fixations SET status='released', released_at=now(),
                       decision_comment='заявка отменена', updated_at=now()
                       WHERE new_entry_id::text=%s AND status NOT IN ('released','rejected')""", (eid,))
        elif kind == "fix_confirm":
            pg_exec("""UPDATE miniapp_fixations SET status=CASE WHEN deadline_at < now() THEN 'overdue' ELSE 'active' END,
                       confirmed_at=NULL, confirm_entry_id=NULL, confirm_submitted_at=NULL, updated_at=now()
                       WHERE confirm_entry_id::text=%s""", (eid,))
            f = pg_one("SELECT fan FROM miniapp_fixations WHERE id::text=%s", (str(_payload(entry.get("meta_json")).get("fixation_id")),)) or {}
            _notify_operator(str(entry["operator_id"]), "Подтверждение закрепа отменено",
                             f"Фан {f.get('fan') or ''}: событие отменено, тигрик и бонус пересчитаны.")
        clear_cache()
    except Exception:
        log.exception("bonus on_entry_cancelled failed")


def send_csv_to_chat(scope, user_id: str, which: str, mine: bool):
    """In Telegram a file cannot be downloaded from the mini app: the bot sends it to the person's chat."""
    import urllib.request
    from uuid import uuid4 as _u
    from app.config import BOT_TOKEN

    u = pg_one("SELECT telegram_id FROM app_users WHERE id::text=%s", (str(user_id),)) or {}
    if not BOT_TOKEN or not u.get("telegram_id"):
        return {"ok": False, "error": "no_chat"}, 400
    body, name = period_csv(scope, which, mine)
    boundary = "----b" + _u().hex
    parts = []
    for k, v in (("chat_id", str(u["telegram_id"])), ("caption", "Итог периода: тигрики и бонусы")):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{name}"\r\n'
                 f'Content-Type: text/csv\r\n\r\n'.encode() + body.encode("utf-8") + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    try:
        req = urllib.request.Request(f"https://api.telegram.org/bot{BOT_TOKEN}/sendDocument", data=b"".join(parts),
                                     method="POST", headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            ok = bool(json.loads(resp.read().decode("utf-8")).get("ok"))
    except Exception:
        ok = False
    return ({"ok": True}, 200) if ok else ({"ok": False, "error": "send_failed"}, 502)
