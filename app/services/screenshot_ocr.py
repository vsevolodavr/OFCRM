"""Money-screenshot OCR for standard income proofs.

Paddle OCR on server 130 used to read OnlyFans-style tables and return NET
amounts. That remote service is unreachable from newserv (firewall), and the
local Paddle binary dies with SIGILL. This module keeps the same JSON contract:

    {"provider": str, "ok": bool, "error": str, "amounts": [float], "raw_text": str}

`amounts` is the list of per-row NET values. The caller sums them and compares
to the operator-entered total.

Default provider is OpenAI Vision. Paddle remains available if
MINIAPP_SHIFT_OCR_PROVIDER=paddle.
"""
from __future__ import annotations

import base64
import json
import logging
import re
import subprocess
import sys
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import httpx

from app.config import (
    MINIAPP_SHIFT_OCR_PROVIDER,
    OPENAI_API_KEY,
    OPENAI_BASE_URL,
    OPENAI_OCR_MODEL,
    OPENAI_OCR_TIMEOUT_SEC,
    PADDLE_OCR_PYTHON,
    PADDLE_OCR_RUNNER,
    PADDLE_OCR_URL,
)

logger = logging.getLogger(__name__)

MONEY_LIMIT = 100000.0
VISION_PROMPT = """You extract money from an OnlyFans (or similar creator-platform) earnings screenshot.

Typical table columns, left to right:
- date/time
- AMOUNT = gross, often green
- FEE = platform commission, usually about 20% of AMOUNT
- NET = what the creator received, rightmost money column, often bold

Task:
1. Read every visible TRANSACTION ROW. Ignore headers like AMOUNT/FEE/NET, usernames, and navigation chrome.
2. For each row return amount, fee, net as numbers (no $).
3. If NET is unreadable but AMOUNT and FEE are readable, still return amount and fee and set net to null.
4. If the screenshot is a single payment/payout with no table, return one row with the received/NET value.
5. Do NOT add a grand-total row when individual transaction rows are visible.
6. Do NOT return AMOUNT (gross) as net.
7. Skip rows that are clearly not money transactions.

Return ONLY JSON with this shape:
{
  "ok": true,
  "error": "",
  "rows": [
    {"kind": "row", "amount": 30.00, "fee": 6.00, "net": 24.00}
  ],
  "raw_text": "short transcription of the money rows"
}

If you cannot read any money:
{"ok": false, "error": "no_amounts", "rows": [], "raw_text": "..."}
"""


def cents(value) -> int:
    try:
        return int(round(float(value or 0) * 100))
    except Exception:
        return 0


def amount(value) -> float:
    return round(cents(value) / 100.0, 2)


def _positive_money(value) -> float | None:
    try:
        parsed = amount(value)
    except Exception:
        return None
    if parsed <= 0 or parsed > MONEY_LIMIT:
        return None
    return parsed


def choose_net(amount_candidates, fee_candidates, net_candidates):
    """Same row rule as scripts/ocr_paddle_runner.py.

    1. Use OCR NET if it matches AMOUNT-FEE within 8% and fee is 12..28%.
    2. Else NET = AMOUNT - FEE when fee rate is 12..28%.
    3. Else raw NET if AMOUNT/FEE are missing.
    """
    nets = [n for n in (net_candidates or []) if n and n > 0]
    amounts = [a for a in (amount_candidates or []) if a and a > 0]
    fees = [f for f in (fee_candidates or []) if f and f > 0]

    for net in nets:
        for am in amounts:
            for fee in fees:
                expected = amount(am - fee)
                fee_rate = fee / am if am else 0
                if expected <= 0 or not (0.12 <= fee_rate <= 0.28):
                    continue
                if abs(net - expected) / expected < 0.08:
                    return amount(net)
        if not amounts and not fees:
            return amount(net)

    for am in amounts:
        for fee in fees:
            expected = amount(am - fee)
            fee_rate = fee / am if am else 0
            if expected <= 0 or not (0.12 <= fee_rate <= 0.28):
                continue
            return expected

    if nets and not amounts and not fees:
        return amount(nets[0])

    return None


def amounts_from_rows(rows) -> list[float]:
    found: list[float] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        kind = str(row.get("kind") or "row").strip().lower()
        if kind in {"total", "header", "ignore"}:
            continue
        net = choose_net(
            [_positive_money(row.get("amount"))] if row.get("amount") not in (None, "") else [],
            [_positive_money(row.get("fee"))] if row.get("fee") not in (None, "") else [],
            [_positive_money(row.get("net"))] if row.get("net") not in (None, "") else [],
        )
        if net is None:
            net = _positive_money(row.get("net"))
        if net is not None:
            found.append(net)
    return found


def extract_json_object(text: str) -> dict:
    raw = str(text or "").strip()
    if not raw:
        raise ValueError("empty_response")
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL | re.IGNORECASE)
    if fence:
        raw = fence.group(1)
    try:
        payload = json.loads(raw)
        if isinstance(payload, dict):
            return payload
    except Exception:
        pass
    start = raw.find("{")
    end = raw.rfind("}")
    if start >= 0 and end > start:
        payload = json.loads(raw[start : end + 1])
        if isinstance(payload, dict):
            return payload
    raise ValueError("json_not_found")


def _fail(provider: str, error: str, raw_text: str = "") -> dict:
    return {
        "provider": provider,
        "ok": False,
        "error": str(error or "ocr_failed"),
        "amounts": [],
        "raw_text": str(raw_text or ""),
    }


def _ok(provider: str, amounts: list[float], raw_text: str = "", error: str = "") -> dict:
    clean = [amount(x) for x in amounts if _positive_money(x) is not None]
    return {
        "provider": provider,
        "ok": bool(clean) and not error,
        "error": str(error or ("" if clean else "no_amounts")),
        "amounts": clean,
        "raw_text": str(raw_text or ""),
    }


def _image_payload(screen_file: Path) -> tuple[str, str]:
    suffix = screen_file.suffix.lower()
    mime = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
    }.get(suffix, "image/jpeg")
    try:
        from PIL import Image

        img = Image.open(screen_file)
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        longest = max(img.size)
        if longest > 2048:
            scale = 2048 / float(longest)
            img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))))
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=85, optimize=True)
        return "image/jpeg", base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception:
        return mime, base64.b64encode(screen_file.read_bytes()).decode("ascii")


def _run_openai_vision(screen_file: Path) -> dict:
    provider = "openai"
    if not OPENAI_API_KEY:
        return _fail(provider, "missing_api_key")

    mime, image_b64 = _image_payload(screen_file)
    url = f"{OPENAI_BASE_URL.rstrip('/')}/chat/completions"
    payload = {
        "model": OPENAI_OCR_MODEL,
        "temperature": 0,
        "max_completion_tokens": 1800,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": "You are a careful OCR parser for creator-platform money screenshots. Reply with JSON only.",
            },
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": VISION_PROMPT},
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:{mime};base64,{image_b64}",
                            "detail": "high",
                        },
                    },
                ],
            },
        ],
    }
    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }
    timeout = httpx.Timeout(
        connect=15.0,
        write=30.0,
        read=float(OPENAI_OCR_TIMEOUT_SEC),
        pool=15.0,
    )
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("openai vision ocr failed: %s", exc)
        print(f"[OCR] openai request failed: {exc}", file=sys.stderr, flush=True)
        return _fail(provider, f"openai_error:{exc.__class__.__name__}")

    choices = data.get("choices") or []
    message = (choices[0].get("message") or {}) if choices else {}
    content = message.get("content") or ""
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text") or ""))
        content = "".join(parts)
    try:
        parsed = extract_json_object(str(content))
    except Exception as exc:
        print(f"[OCR] openai bad json: {str(content)[:500]}", file=sys.stderr, flush=True)
        return _fail(provider, f"openai_bad_json:{exc}", str(content)[:2000])

    rows = parsed.get("rows") if isinstance(parsed.get("rows"), list) else []
    amounts = amounts_from_rows(rows)
    if not amounts:
        amounts = [_positive_money(x) for x in (parsed.get("amounts") or [])]
        amounts = [x for x in amounts if x is not None]
    raw_text = str(parsed.get("raw_text") or "")
    error = str(parsed.get("error") or "")
    if not amounts:
        return _fail(provider, error or "no_amounts", raw_text)
    return _ok(provider, amounts, raw_text, error="")


def _ocr_url_is_remote(url: str) -> bool:
    host = (urlsplit(url).hostname or "").strip().lower()
    return bool(host) and host not in {"127.0.0.1", "localhost", "::1"}


def _run_paddle(screen_file: Path) -> dict:
    provider = "paddle"
    if PADDLE_OCR_URL:
        try:
            image_b64 = base64.b64encode(screen_file.read_bytes()).decode("ascii")
            payload = {"image_b64": image_b64}
            if not _ocr_url_is_remote(PADDLE_OCR_URL):
                payload["path"] = str(screen_file)
            body = json.dumps(payload).encode("utf-8")
            req = Request(
                PADDLE_OCR_URL,
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(req, timeout=90) as resp:
                payload = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
            amounts = [amount(x) for x in (payload.get("amounts") or []) if _positive_money(x)]
            return {
                "provider": provider,
                "ok": bool(payload.get("ok")) and bool(amounts),
                "error": str(payload.get("error") or ("" if amounts else "no_amounts")),
                "amounts": amounts,
                "raw_text": str(payload.get("raw_text") or ""),
            }
        except Exception as exc:
            print(f"[OCR] paddle service failed: {exc}", file=sys.stderr, flush=True)

    runner = Path(PADDLE_OCR_RUNNER)
    python_bin = PADDLE_OCR_PYTHON
    if not runner.exists():
        return _fail(provider, "paddle_runner_not_found")
    try:
        proc = subprocess.run(
            [python_bin, str(runner), str(screen_file)],
            capture_output=True,
            timeout=180,
            check=False,
        )
    except FileNotFoundError:
        return _fail(provider, "paddle_python_not_found")
    except subprocess.TimeoutExpired:
        return _fail(provider, "paddle_timeout")
    except Exception as exc:
        return _fail(provider, f"paddle_error:{exc}")

    stdout = (proc.stdout or b"").decode("utf-8", errors="replace").strip()
    stderr = (proc.stderr or b"").decode("utf-8", errors="replace").strip()
    if proc.returncode != 0:
        print(f"[OCR] paddle rc={proc.returncode}: {stderr[:500]}", file=sys.stderr, flush=True)
        return _fail(provider, f"paddle_rc:{proc.returncode}", stdout)
    try:
        payload = json.loads(stdout.splitlines()[-1] if stdout else "{}")
    except Exception as exc:
        print(f"[OCR] paddle bad json: {stdout[:500]} / {stderr[:300]}", file=sys.stderr, flush=True)
        return _fail(provider, f"paddle_bad_json:{exc}", stdout)
    amounts = [amount(x) for x in (payload.get("amounts") or []) if _positive_money(x)]
    return {
        "provider": provider,
        "ok": bool(payload.get("ok")) and bool(amounts),
        "error": str(payload.get("error") or ("" if amounts else "no_amounts")),
        "amounts": amounts,
        "raw_text": str(payload.get("raw_text") or ""),
    }


def run_money_ocr(screen_file) -> dict:
    path = Path(screen_file)
    if not path.exists():
        return _fail(MINIAPP_SHIFT_OCR_PROVIDER or "openai", "screen_file_not_found")
    provider = (MINIAPP_SHIFT_OCR_PROVIDER or "openai").strip().lower()
    if provider in {"paddle", "paddleocr"}:
        return _run_paddle(path)
    return _run_openai_vision(path)
