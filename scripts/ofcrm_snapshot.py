#!/usr/bin/env python3
"""Save the JSON every read-only Mini App API endpoint returns, for every active user.

Run it from a code tree (the tree this file lives in is the code under test):
    python scripts/ofcrm_snapshot.py OUT_DIR

Normally called by scripts/ofcrm_compare.sh, which runs it once on the reference
code (main) and once on the dev code against the same test database, then diffs.

Only GET endpoints under /api/miniapp without URL parameters are called. Requests go
through Flask's test client in-process; nothing is sent over the network.
Refuses to run unless DATABASE_URL points to a *_test database.
"""

from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

db_name = urlparse(os.environ.get("DATABASE_URL", "")).path.lstrip("/")
if not db_name.endswith("_test"):
    raise SystemExit(f"ofcrm_snapshot: refusing, DATABASE_URL db '{db_name}' is not *_test")

# Endpoints that are not plain reads or are not deterministic by nature.
SKIP_ENDPOINT = re.compile(r"(logout|export|download|stream|events|poll|ping|health|ready|challenge|token)", re.I)
# Extra query variants for screens whose output depends on the period.
VARIANTS = {
    "/api/miniapp/screens/analytics": ["", "?period=week", "?period=month"],
}
# Keys whose values change between runs without any code change.
VOLATILE_KEYS = re.compile(
    r"^(generated_at|server_time|server_now|now|now_iso|ts|timestamp|elapsed(_ms)?|duration(_ms)?|"
    r"timing(s)?|took_ms|as_of|max_time|updated_at|request_id|trace_id|cache(_hit|_age|_key|ed_at)?|csrf.*|.*_token|nonce|version|build)$",
    re.I,
)


ISO_DT = re.compile(r"^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(\.\d+)?)?([+-]\d{2}:?\d{2}|Z)?$")


# Keys that hold the bounds of a window computed from the clock ("last 24h", "last 7 days").
ROLLING_KEYS = re.compile(r"^(date_from|date_to|from|to|range_from|range_to|window_from|window_to|since|until)$", re.I)


def normalize(value, key: str = ""):
    if isinstance(value, dict):
        return {
            k: ("<volatile>" if VOLATILE_KEYS.match(str(k)) else normalize(v, str(k)))
            for k, v in sorted(value.items())
        }
    if isinstance(value, list):
        items = [normalize(v, key) for v in value]
        # Row order of equal-ranked items is not stable in SQL; compare lists as sets of rows.
        if items and all(isinstance(v, dict) for v in items):
            items.sort(key=lambda v: json.dumps(v, ensure_ascii=False, sort_keys=True))
        return items
    if isinstance(value, str):
        m = ISO_DT.match(value)
        if m:  # same instant printed as "YYYY-MM-DD HH:MM:SS" or ISO "T"
            if ROLLING_KEYS.match(key):
                rolling = _rolling_now_label(value)
                if rolling:
                    return rolling
            return f"{m.group(1)}T{m.group(2)}{m.group(5) or ''}"
    return value


RUN_STARTED = datetime.now(timezone.utc)


def _rolling_now_label(text: str) -> str | None:
    """'now', 'now-1d', 'now-7d'...: windows computed from the clock differ on every run."""
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00").replace(" ", "T"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        return None
    delta = RUN_STARTED - dt
    for days in range(0, 32):
        if abs(delta - timedelta(days=days)) < timedelta(minutes=15):
            return f"<now-{days}d>" if days else "<now>"
    return None


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    out_dir = Path(sys.argv[1])
    out_dir.mkdir(parents=True, exist_ok=True)

    from main_web import app
    from app.db.pg import pg_fetch

    users = pg_fetch(
        """SELECT u.id::text AS id, u.telegram_id, u.role
           FROM app_users u
           WHERE u.status='active' AND u.role IN ('admin','operator')
           ORDER BY u.role, u.telegram_id"""
    )
    routes = sorted(
        {
            rule.rule
            for rule in app.url_map.iter_rules()
            if rule.rule.startswith("/api/miniapp/")
            and "GET" in (rule.methods or set())
            and not rule.arguments
            and not SKIP_ENDPOINT.search(rule.rule)
        }
    )
    total = 0
    for user in users:
        client = app.test_client()
        with client.session_transaction() as sess:
            sess["ma_tg_id"] = int(user["telegram_id"])
            sess["ma_user_id"] = user["id"]
        user_dir = out_dir / f"{user['role']}_{user['telegram_id']}"
        user_dir.mkdir(exist_ok=True)
        for route in routes:
            for suffix in VARIANTS.get(route, [""]):
                resp = client.get(route + suffix)
                try:
                    body = normalize(resp.get_json(silent=True))
                except Exception:  # noqa: BLE001
                    body = None
                if body is None:
                    body = {"_non_json_bytes": len(resp.data)}
                name = (route.removeprefix("/api/miniapp/") + suffix).replace("/", "__").replace("?", "__q_")
                (user_dir / f"{name}.json").write_text(
                    json.dumps({"status": resp.status_code, "body": body}, ensure_ascii=False, indent=1, sort_keys=True)
                    + "\n",
                    encoding="utf-8",
                )
                total += 1
    print(f"ofcrm_snapshot: {len(users)} users x {len(routes)} endpoints -> {total} responses in {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
