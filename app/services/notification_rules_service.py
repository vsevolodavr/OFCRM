"""Notification rules, anti-spam, and Telegram push dispatch."""

from __future__ import annotations

import hashlib
import json
import os
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from app.repositories import notification_rules_repo


def _serialize(row: dict):
    return {
        "id": str(row.get("id")),
        "rule_type": row.get("rule_type") or "",
        "enabled": bool(row.get("enabled", True)),
        "scope_type": row.get("scope_type") or "agency",
        "scope_id": row.get("scope_id"),
        "config": row.get("config_json") or {},
        "created_at": row.get("created_at"),
        "updated_at": row.get("updated_at"),
    }


def list_rules_payload():
    return {"ok": True, "rules": [_serialize(r) for r in notification_rules_repo.list_rules()]}, 200


def save_rule_payload(data: dict, user_id: str):
    rule_type = (data.get("rule_type") or "").strip()
    if not rule_type:
        return {"ok": False, "error": "rule_type_required"}, 400
    scope_type = (data.get("scope_type") or "agency").strip()
    if scope_type not in ("agency", "team", "operator"):
        return {"ok": False, "error": "invalid_scope_type"}, 400
    config = data.get("config") or {}
    if not isinstance(config, dict):
        return {"ok": False, "error": "invalid_config"}, 400
    row = notification_rules_repo.upsert_rule(
        rule_id=(data.get("id") or "").strip() or None,
        rule_type=rule_type,
        enabled=bool(data.get("enabled", True)),
        scope_type=scope_type,
        scope_id=(data.get("scope_id") or "").strip() or None,
        config_json=json.dumps(config, ensure_ascii=False),
        user_id=user_id,
    )
    return {"ok": True, "rule": _serialize(row)}, 200


def delete_rule_payload(rule_id: str):
    row = notification_rules_repo.delete_rule(rule_id)
    if not row:
        return {"ok": False, "error": "not_found"}, 404
    return {"ok": True}, 200


def _message_for_event(rule: dict, event: dict):
    cfg = rule.get("config_json") or {}
    operator = event.get("operator_name") or "Оператор"
    team = event.get("team_name") or "команда"
    amount = f"${float(event.get('amount') or 0):,.0f}".replace(",", " ")
    kpi = int(event.get("kpi_count") or 0)
    template = cfg.get("template") or "{operator} из {team}: новое достижение"
    return template.format(operator=operator, team=team, amount=amount, kpi=kpi, pct=(event.get("payload_json") or {}).get("pct", ""))


def _targets(rule: dict, event: dict):
    cfg = rule.get("config_json") or {}
    requested = cfg.get("targets") or ["owners"]
    out = []
    if "owners" in requested or "admins" in requested:
        out.extend(notification_rules_repo.target_owner_users())
    if "teamleads" in requested:
        out.extend(notification_rules_repo.target_teamlead_users(str(event.get("team_id")) if event.get("team_id") else None))
    if "operator" in requested and event.get("operator_user_id"):
        out.append({"id": event.get("operator_user_id"), "telegram_id": event.get("operator_tg_id"), "display_name": event.get("operator_name")})
    unique = {}
    for row in out:
        if row.get("id") and row.get("telegram_id"):
            unique[str(row["id"])] = row
    return list(unique.values())


def _send_telegram(chat_id, text: str):
    token = os.getenv("BOT_TOKEN", "").strip()
    if not token or not chat_id:
        return False, "bot_token_or_chat_missing"
    data = urlencode({"chat_id": int(chat_id), "text": text}).encode("utf-8")
    req = Request(f"https://api.telegram.org/bot{token}/sendMessage", data=data, method="POST")
    try:
        with urlopen(req, timeout=8) as resp:
            if resp.status >= 300:
                return False, f"telegram_status_{resp.status}"
        return True, ""
    except Exception as exc:
        return False, str(exc)[:500]


def dispatch_event(event_id: str):
    event = notification_rules_repo.event_by_id(event_id)
    if not event:
        return {"ok": False, "error": "event_not_found"}, 404
    rules = notification_rules_repo.active_rules_for_event(event.get("event_type") or "")
    sent = 0
    suppressed = 0
    failed = 0
    for rule in rules:
        cfg = rule.get("config_json") or {}
        if rule.get("rule_type") == "big_sale" and float(event.get("amount") or 0) < float(cfg.get("min_amount") or 0):
            continue
        text = _message_for_event(rule, event)
        msg_hash = hashlib.sha256(f"{rule.get('id')}:{event.get('event_type')}:{text}".encode("utf-8")).hexdigest()
        cooldown = int(cfg.get("cooldown_minutes") or 60)
        for target in _targets(rule, event):
            if notification_rules_repo.recent_log(str(rule["id"]), str(target["id"]), msg_hash, cooldown):
                notification_rules_repo.insert_log(str(rule["id"]), str(event["id"]), str(target["id"]), target.get("telegram_id"), msg_hash, "suppressed")
                suppressed += 1
                continue
            ok, err = _send_telegram(target.get("telegram_id"), text)
            notification_rules_repo.insert_log(str(rule["id"]), str(event["id"]), str(target["id"]), target.get("telegram_id"), msg_hash, "sent" if ok else "failed", err)
            sent += 1 if ok else 0
            failed += 0 if ok else 1
    return {"ok": True, "sent": sent, "suppressed": suppressed, "failed": failed}, 200
