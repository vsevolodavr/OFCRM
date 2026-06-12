#!/usr/bin/env python3
"""Re-send the latest admin_notifications row via Telegram with current bot formatter."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

load_dotenv(ROOT / ".env")

from app.db.pg import pg_fetch, pg_one
from app.services.admin_bot_message_service import format_admin_bot_message
from app.services.runtime_support_service import _admin_telegram_ids, _telegram_send_message


def _parse_payload(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            return json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            return {}
    return {}


def main() -> int:
    row = pg_one(
        """SELECT id, operator_id, title, body, payload_json, created_at
           FROM admin_notifications
           WHERE type = 'payment_confirmation'
             AND COALESCE(payload_json->>'target', 'admin') = 'admin'
             AND COALESCE(payload_json->>'kind', '') NOT IN ('payment_approved', 'payment_rejected')
           ORDER BY created_at DESC
           LIMIT 1"""
    )
    if not row:
        print("No admin_notifications rows found.")
        return 1

    payload = _parse_payload(row.get("payload_json"))
    operator_id = str(row.get("operator_id") or payload.get("operator_id") or "").strip() or None
    title = (row.get("title") or "").strip()
    body = (row.get("body") or "").strip()
    text = format_admin_bot_message(payload, operator_id=operator_id, title=title, body=body)

    admin_ids = _admin_telegram_ids()
    if not admin_ids:
        print("No admin telegram ids with notifications enabled.")
        return 1

    print(f"Notification id={row.get('id')} created_at={row.get('created_at')}")
    print(f"Sending preview:\n{text}\n")
    ok = 0
    for tg_id in admin_ids:
        if _telegram_send_message(tg_id, text):
            ok += 1
            print(f"Sent to {tg_id}")
        else:
            print(f"Failed to send to {tg_id}")

    print(f"Done: {ok}/{len(admin_ids)}")
    return 0 if ok else 2


if __name__ == "__main__":
    raise SystemExit(main())
