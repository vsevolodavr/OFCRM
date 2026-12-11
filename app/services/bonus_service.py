"""Spec item 9: bonus system — tiger points (тигрики), fixations (закрепы), Tiger Bonus and fixation bonus.

Decisions where the spec is unclear (owner: "сделать логично"):
* The scheme belongs to the TEAM (team setting "Бонусы": tiger / king / none); a chatter gets the scheme of the
  team he was in at the start of the payroll period, so moving teams changes it from the next period only.
* Tiger events are approved by the chatter's teamlead (or an owner); King events only by an owner (Head).
* Operator salary percentages stay as they are (owner): the 20/23 % rule of the spec is not applied.
* Shifts 100+/250+ are fixed by the chatter from his payments (no admin approval), the KPI entry is approved
  at once. A fixation is its own record with a 7-day timer.
* An event counts in the period in which it was approved (approved_at), so closed periods never change.
* Numbers (thresholds, sums, days) are agency settings; defaults are the SYNDICATE values of the spec.
"""

from __future__ import annotations

import json
import logging
import re
import time
from datetime import date, datetime, time as dtime, timedelta, timezone
from uuid import uuid4

from app.db.pg import pg_conn, pg_exec, pg_fetch, pg_one

log = logging.getLogger(__name__)

SCHEMES = ("tiger", "king", "none")
SCHEME_LABELS = {"tiger": "Тигрики + закрепы", "king": "Только закрепы", "none": "Без бонусов"}

DEFAULT_RULES = {
    "tiger_levels": [[7, 20], [10, 40], [14, 70], [18, 100]],
    "fix_levels": [[3, 20], [5, 40]],
    "shift_min": 100,
    "shift_high": 250,
    "fix_days": 7,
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
        for k in ("shift_min", "shift_high", "fix_days"):
            if k in data and str(data[k]).strip() != "":
                new[k] = int(float(str(data[k]).replace(",", ".")))
    except (ValueError, TypeError):
        return {"ok": False, "error": "invalid_rules"}, 400
    if new["shift_min"] <= 0 or new["shift_high"] <= new["shift_min"] or not (1 <= new["fix_days"] <= 60):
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


def operator_scheme(operator_id: str, period_from: datetime | None = None) -> str:
    """Scheme of the team the chatter was in at the start of the period."""
    pf = period_from or period_for()["from"]
    return _cached(("scheme", str(operator_id), pf.isoformat()), 10,
                   lambda: team_scheme(operator_team_at(operator_id, pf)))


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
    rows = pg_fetch(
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
        if kind in SHIFT_POINTS:
            occ = e.get("occurred_at")
            key = meta.get("shift_id") or (occ.astimezone(tz).date().isoformat() if occ else e["id"])
            shift_groups[key] = max(shift_groups.get(key, 0), SHIFT_POINTS[kind])
        elif kind == "fix_confirm":
            fixes += 1
        elif kind == "fix_growth":
            growth_keys.add(meta.get("fixation_id") or fan_from_note(meta.get("note")) or e["id"])
    decided = pg_one(
        """SELECT COUNT(*) AS n FROM miniapp_fixations
           WHERE operator_id::text=%s AND confirmed_by_decision AND confirmed_at BETWEEN %s AND %s""",
        (str(operator_id), pf, pt),
    ) or {}
    decided_n = int(decided.get("n") or 0)
    shift_points = sum(min(2, v) for v in shift_groups.values())
    confirmed = fixes + decided_n
    tigers = shift_points + confirmed + len(growth_keys)
    tiger_on = scheme == "tiger"
    fix_on = scheme in ("tiger", "king")
    tiger_bonus = level_bonus(tigers, r["tiger_levels"]) if tiger_on else 0.0
    fix_bonus = level_bonus(confirmed, r["fix_levels"]) if fix_on else 0.0
    return {
        "scheme": scheme,
        "scheme_label": SCHEME_LABELS[scheme],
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
    """Bonuses that go into the payout of this period (0 before item 9 was released or without a scheme)."""
    start = bonus_from()
    if not period_from or not start or period_from < start:
        return {"tiger": 0.0, "fix": 0.0}

    def load():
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
    }


_FIX_SELECT = """
    SELECT f.*, COALESCE(o.display_name, u.display_name, o.telegram_username, 'Оператор') AS operator_name,
           mo.name AS model_name,
           t.id::text AS team_id, t.name AS team_name, COALESCE(t.payload_json->>'bonus_scheme','none') AS scheme,
           t.payload_json->>'teamlead_user_id' AS lead_uid,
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
        if day > _now().astimezone(_tz()).date():
            return "invalid_fan_date", {}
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
        return None, {"fixation_id": str(f["id"]), "fan": f["fan"]}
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


def approver_error(entry: dict, user_id: str, conn=None) -> str | None:
    """Tiger events: the chatter's teamlead or an owner. King events: only an owner."""
    kind = kind_of(entry.get("entry_subtype"))
    if not kind or kind in SHIFT_POINTS:
        return None
    u = pg_one("SELECT telegram_id FROM app_users WHERE id::text=%s", (str(user_id),), conn=conn) or {}
    from app.services.access import OWNER_TELEGRAM_IDS

    if int(u.get("telegram_id") or 0) in OWNER_TELEGRAM_IDS:
        return None
    team_id = operator_team_at(str(entry["operator_id"]))
    scheme = team_scheme(team_id)
    if scheme == "king":
        return "king_events_owner_only"
    if scheme == "tiger":
        lead = pg_one("SELECT payload_json->>'teamlead_user_id' AS uid FROM miniapp_teams WHERE id::text=%s", (str(team_id),), conn=conn) or {}
        if lead.get("uid") and lead["uid"] != str(user_id):
            return "not_your_chatter"
    return None


def on_entry_decided(entry: dict, decision: str, user_id: str | None = None, conn=None):
    """After an admin approved/rejected an income entry."""
    try:
        etype = entry.get("entry_type")
        if etype in ("standard", "alt") and decision == "rejected":
            recheck_shift_for_entry(entry)
            return
        kind = kind_of(entry.get("entry_subtype"))
        if etype != "kpi" or not kind:
            return
        eid = str(entry["id"])
        op_id = str(entry["operator_id"])
        if kind == "fix_new":
            f = pg_one("SELECT * FROM miniapp_fixations WHERE new_entry_id::text=%s", (eid,), conn=conn)
            if not f:
                return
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
        if s["scheme"] == "tiger":
            _notify_operator(operator_id, title, f"+1 тигрик, всего за период {s['tigers']}.")
        else:
            _notify_operator(operator_id, title, f"Подтверждённых закрепов за период: {s['confirmed_fixations']}.")
    except Exception:
        log.exception("tiger notify failed")


def decide_fixation_payload(fix_id: str, decision: str, comment: str, user_id: str):
    """Overdue fixation: «Подтверждаю» (comment required) -> confirmed, «Снимаю» -> released."""
    f = pg_one("SELECT * FROM miniapp_fixations WHERE id::text=%s", (str(fix_id),))
    if not f:
        return {"ok": False, "error": "not_found"}, 404
    mark_overdue()
    f = pg_one("SELECT * FROM miniapp_fixations WHERE id::text=%s", (str(fix_id),))
    err = approver_error({"entry_subtype": label_of("fix_confirm"), "operator_id": f["operator_id"]}, user_id)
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


def shift_total(operator_id: str, shift: dict) -> tuple[float, str | None]:
    """Net of the shift: platform payments count at once, Crypto/TG Wallet/PayPal/card when approved."""
    end = shift.get("ended_at") or _now()
    row = pg_one(
        """SELECT COALESCE(SUM(amount) FILTER (WHERE entry_type='standard' AND status IN ('approved','pending_admin','cancel_requested')),0)
                + COALESCE(SUM(amount) FILTER (WHERE entry_type='alt' AND status='approved'),0) AS total
           FROM income_entries WHERE operator_id::text=%s AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s""",
        (str(operator_id), shift["started_at"], end),
    ) or {}
    top = pg_one(
        """SELECT model_id::text AS model_id FROM income_entries
           WHERE operator_id::text=%s AND entry_type IN ('standard','alt') AND status IN ('approved','pending_admin','cancel_requested')
             AND occurred_at BETWEEN %s AND %s GROUP BY model_id ORDER BY SUM(amount) DESC LIMIT 1""",
        (str(operator_id), shift["started_at"], end),
    ) or {}
    return float(row.get("total") or 0), top.get("model_id")


def _shift_kpi_entry(operator_id: str, shift_id: str):
    return pg_one(
        """SELECT * FROM income_entries WHERE operator_id::text=%s AND entry_type='kpi'
             AND meta_json->>'shift_id'=%s AND status IN ('approved','pending_admin') ORDER BY created_at DESC LIMIT 1""",
        (str(operator_id), str(shift_id)),
    )


def shift_kpi_state(operator_id: str, shift: dict | None = None) -> dict:
    shift = shift or _shift_for(operator_id)
    if not shift:
        return {"ok": True, "shift_id": None, "level": 0, "fixed": 0, "can_fix": False}
    r = rules()
    total, _ = shift_total(operator_id, shift)
    level = 250 if total >= r["shift_high"] else (100 if total >= r["shift_min"] else 0)
    existing = _shift_kpi_entry(operator_id, str(shift["id"]))
    fixed = 0
    if existing:
        fixed = 250 if kind_of(existing.get("entry_subtype")) == "shift250" else 100
    return {"ok": True, "shift_id": str(shift["id"]), "total": round(total, 2), "level": level, "fixed": fixed,
            "can_fix": level > fixed, "shift_min": r["shift_min"], "shift_high": r["shift_high"],
            "label": label_of("shift250" if level == 250 else "shift100") if level else ""}


def fix_shift_kpi_payload(operator_id: str, user_id: str, shift_id: str | None = None):
    shift = pg_one("SELECT * FROM shift_sessions WHERE id::text=%s AND operator_id::text=%s", (str(shift_id), str(operator_id))) if shift_id else _shift_for(operator_id)
    if not shift:
        return {"ok": False, "error": "no_shift"}, 400
    st = shift_kpi_state(operator_id, shift)
    if not st["can_fix"]:
        return {"ok": False, "error": "nothing_to_fix", "state": st}, 409
    kind = "shift250" if st["level"] == 250 else "shift100"
    label = label_of(kind)
    total, model_id = shift_total(operator_id, shift)
    existing = _shift_kpi_entry(operator_id, str(shift["id"]))
    meta = {"auto_shift": True, "shift_id": str(shift["id"]), "shift_total": round(total, 2),
            "note": f"Смена {shift['started_at'].astimezone(_tz()):%d.%m %H:%M}: ${total:.2f} net"}
    with pg_conn() as conn:
        if existing:
            # 100+ is replaced by 250+ (a shift gives at most 2 tigers).
            pg_exec("UPDATE income_entries SET entry_subtype=%s, meta_json=%s::jsonb, approved_at=now() WHERE id=%s",
                    (label, json.dumps({**_payload(existing.get("meta_json")), **meta}), existing["id"]), conn=conn)
            entry = pg_one("SELECT * FROM income_entries WHERE id=%s", (existing["id"],), conn=conn)
        else:
            if not model_id:
                return {"ok": False, "error": "no_payments"}, 400
            entry = pg_one(
                """INSERT INTO income_entries (operator_id, model_id, entry_type, entry_subtype, amount, meta_json, status,
                       occurred_at, approved_at)
                   VALUES (%s,%s,'kpi',%s,0,%s::jsonb,'approved',%s, now()) RETURNING *""",
                (str(operator_id), model_id, label, json.dumps(meta), min(shift.get("ended_at") or _now(), _now())),
                conn=conn,
            )
            pg_exec("INSERT INTO income_entry_events (income_entry_id, actor_user_id, event_type, comment) VALUES (%s,%s,'approved',%s)",
                    (entry["id"], user_id, "auto shift KPI"), conn=conn)
    clear_cache()
    return {"ok": True, "entry_id": str(entry["id"]), "state": shift_kpi_state(operator_id, shift)}, 200


def recheck_shift_for_entry(entry: dict):
    """A payment was rejected: the shift KPI goes down to 100+ or is removed (with a message to the chatter)."""
    occ = entry.get("occurred_at")
    if not occ:
        return
    shift = _shift_for(str(entry["operator_id"]), occ)
    if not shift:
        return
    existing = _shift_kpi_entry(str(entry["operator_id"]), str(shift["id"]))
    if not existing or not _payload(existing.get("meta_json")).get("auto_shift"):
        return
    r = rules()
    total, _ = shift_total(str(entry["operator_id"]), shift)
    cur = kind_of(existing.get("entry_subtype"))
    if total >= r["shift_high"] or (cur == "shift100" and total >= r["shift_min"]):
        return
    if total >= r["shift_min"]:
        pg_exec("UPDATE income_entries SET entry_subtype=%s WHERE id=%s", (label_of("shift100"), existing["id"]))
        _notify_operator(str(entry["operator_id"]), "KPI смены понижен до 100+", f"После отклонения платежа сумма смены ${total:.2f}.")
    else:
        pg_exec("""UPDATE income_entries SET status='rejected', rejected_at=now(),
                   meta_json = meta_json || jsonb_build_object('rejection', jsonb_build_object('code','other','label','Сумма смены ниже порога'))
                   WHERE id=%s""", (existing["id"],))
        _notify_operator(str(entry["operator_id"]), "KPI смены снят", f"После отклонения платежа сумма смены ${total:.2f}, меньше ${r['shift_min']}.")
    clear_cache()


# ---------------------------------------------------------------- payloads

def my_payload(operator_id: str):
    s = period_summary(operator_id)
    s["fixations"] = list_fixations(operator_id=operator_id, statuses=list(OPEN_FIX_STATUSES), limit=100)
    for r in s["fixations"]:
        r.pop("lead_uid", None)
    s["shift_kpi"] = shift_kpi_state(operator_id)
    return {"ok": True, "bonus": s}, 200


def can_decide_row(row: dict, scope) -> bool:
    if getattr(scope, "is_owner", False):
        return True
    return row.get("scheme") == "tiger" and (not row.get("lead_uid") or row.get("lead_uid") == str(getattr(scope, "user_id", "")))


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
    mark_overdue()
    tz = _tz()
    today = _now().astimezone(tz).date()
    released = _released_at()
    for f in pg_fetch("SELECT * FROM miniapp_fixations WHERE status IN ('active','overdue') AND created_at > %s", (released,)) or []:
        op = str(f["operator_id"])
        day_no = (today - f["reached80_on"]).days
        if f["status"] == "active" and day_no >= 3:
            if _send_once(f"fix:{f['id']}:d3", [], ""):
                _notify_operator(op, "Закреп: напоминание", f"Фан {f['fan']}: осталось {max(7 - day_no, 0) + 1} дн. до $150 net.")
                sent += 1
        if f["status"] == "active" and day_no >= 6:
            if _send_once(f"fix:{f['id']}:d6", _approver_chat_ids(op), f"Закреп {f['fan']}: остался 1 день до дедлайна."):
                _notify_operator(op, "Закреп: остался 1 день", f"Фан {f['fan']}: последний день, чтобы дойти до $150 net.")
                sent += 1
        if f["status"] == "overdue":
            if _send_once(f"fix:{f['id']}:overdue", _approver_chat_ids(op),
                          f"<b>Закреп просрочен</b>\nФан {f['fan']}: 7 дней прошли без подтверждения. Решение в приложении: «Подтверждаю» или «Снимаю»."):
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
