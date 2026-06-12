"""
api_miniapp.py — REST API Blueprint для нового miniapp (PostgreSQL).
Все маршруты под префиксом /api/miniapp/
"""
import base64
import hashlib, hmac, json, os
import random
import re
import shutil
from html import escape
from pathlib import Path
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal, ROUND_HALF_UP
from urllib.parse import parse_qsl, urlencode, urlsplit
from urllib.request import Request, urlopen
from uuid import UUID
from uuid import uuid4
from zoneinfo import ZoneInfo

from flask import Blueprint, request, session, g, send_file
from app.db.pg import pg_conn, pg_fetch, pg_one, pg_exec
from app.web.common.responses import jsonify_safe
from app.web.common.decorators import build_require_auth, build_require_admin
from app.web.routes.miniapp_read import register_miniapp_read_routes
from app.web.routes.miniapp_goal_read import register_miniapp_goal_read_routes
from app.services.operator_service import (
    create_operator_payload,
    deactivate_operator_payload,
    get_operators_payload,
    update_operator_payload,
)
from app.services.model_service import create_model_payload, delete_model_payload, get_models_payload, update_model_payload
from app.services.requisite_service import (
    delete_payment_requisite_payload,
    get_payment_requisites_payload,
    update_payment_requisite_payload,
    create_payment_requisite_payload,
)
from app.services.payroll_service import (
    create_model_payout_payload,
    create_operator_payout_payload,
    list_operator_payroll_payload,
    list_model_payroll_payload,
    model_payout_history_payload,
    my_operator_payroll_payload,
    operator_payout_history_payload,
    update_model_payroll_payload,
    validate_late_income_occurred_at,
)
from app.repositories.operators_repo import list_active_operators
from app.services.shift_service import (
    close_shift_session_payload,
    get_shift_session_payload,
    list_shifts_payload,
    open_shift_session_payload,
    resolve_shift_submission_payload,
    submit_shift_schedule_payload,
)
from app.services.income_service import (
    create_expense_payload,
    list_expenses_payload,
    list_income_payload,
)
from app.repositories import income_repo
from app.services.notification_service import (
    admin_notifications_payload,
    approve_notification_payload,
    dismiss_admin_notification_payload,
    operator_notifications_payload,
    read_all_operator_notifications_payload,
    read_operator_notification_payload,
    reject_notification_payload,
)
from app.services.goal_service import (
    fix_agency_goal_payload,
    fix_team_goal_payload,
    get_kpi_goals_payload,
    get_team_goal_history_payload,
    get_team_goal_payload,
    save_kpi_goals_payload,
    upsert_agency_goal_payload,
    upsert_team_goal_payload,
)

api_miniapp = Blueprint("api_miniapp", __name__, url_prefix="/api/miniapp")

BOT_TOKEN    = os.getenv("BOT_TOKEN", "")
MINI_APP_URL = os.getenv("MINI_APP_URL", "https://45-130-127-118.sslip.io:8443/miniapp")
SUPER_ADMINS = [int(x) for x in os.getenv("SUPER_ADMIN_IDS", "").split(",") if x.strip()]
PAYROLL_TIMEZONE = os.getenv("PAYROLL_TIMEZONE", "Europe/Moscow")
AGENCY_GOAL_EDITOR_IDS = {8325953717, 5521486242}

_storage_root = Path(os.getenv("MINIAPP_STORAGE_DIR", Path.cwd() / "storage" / "miniapp"))
_screen_tmp_dir = _storage_root / "income_screens" / "tmp"
_screen_final_dir = _storage_root / "income_screens" / "final"
_screen_retention_days = max(1, int(os.getenv("MINIAPP_SCREEN_RETENTION_DAYS", "183") or "183"))
_allowed_screen_ext = {".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif", ".jfif"}
_allowed_screen_mime = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/heic": ".heic",
    "image/heif": ".heif",
}
_max_screen_size = 25 * 1024 * 1024
_ocr_paddle_python = os.getenv("PADDLE_OCR_PYTHON", "/opt/of_bot_main/ocr_venv/bin/python").strip()
_ocr_paddle_runner = os.getenv("PADDLE_OCR_RUNNER", "/opt/of_bot_main/scripts/ocr_paddle_runner.py").strip()
_ocr_paddle_url = os.getenv("PADDLE_OCR_URL", "http://127.0.0.1:5017/ocr").strip()


# ── helpers ──────────────────────────────────────────────────────────────────
def _str(v):
    """UUID → str safe."""
    return str(v) if v is not None else None


_jsonify = jsonify_safe


def _clear_miniapp_session():
    for k in ("ma_tg_id", "ma_user_id", "ma_is_admin", "ma_display_name", "ma_operator_id"):
        session.pop(k, None)


def _resolve_miniapp_access(tg_id: int) -> tuple[bool, dict | None, dict | None, bool, str, int]:
    """Resolve current Mini App access from PostgreSQL only."""
    try:
        tg_id = int(tg_id)
    except Exception:
        return False, None, None, False, "access_denied", 403

    user = pg_one("SELECT * FROM app_users WHERE telegram_id=%s", (tg_id,))
    if not user:
        return False, None, None, False, "access_denied", 403
    if (user.get("status") or "active") != "active":
        return False, user, None, False, "access_denied", 403

    role = user.get("role") or ""
    if role == "admin":
        return True, user, None, True, "", 200
    if role != "operator":
        return False, user, None, False, "access_denied", 403

    operator = pg_one(
        "SELECT * FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
        (_str(user["id"]),),
    )
    if not operator:
        return False, user, None, False, "operator_not_configured", 403
    return True, user, operator, False, "", 200


def _apply_miniapp_session(tg_id: int, user: dict, operator: dict | None, is_admin: bool) -> None:
    session["ma_tg_id"] = int(tg_id)
    session["ma_user_id"] = _str(user["id"])
    session["ma_is_admin"] = bool(is_admin)
    session["ma_display_name"] = user.get("display_name")
    session["ma_operator_id"] = _str(operator["id"]) if operator else None


def _restore_session_from_init_data(init_data: str) -> tuple[bool, str, int]:
    init_data = (init_data or "").strip()
    if not init_data:
        return False, "unauthorized", 401

    tg_user = _validate_init_data(init_data)
    if not tg_user:
        _clear_miniapp_session()
        return False, "invalid_init_data", 403

    tg_id = int(tg_user["id"])
    ok, user, operator, is_admin, err, status = _resolve_miniapp_access(tg_id)
    if not ok:
        _clear_miniapp_session()
        return False, err, status

    _apply_miniapp_session(tg_id, user, operator, is_admin)
    return True, "", 200


def _ensure_runtime_dirs():
    for folder in (_screen_tmp_dir, _screen_final_dir):
        folder.mkdir(parents=True, exist_ok=True)
    probe = _screen_tmp_dir / ".write_probe"
    try:
        probe.write_bytes(b"")
        probe.unlink(missing_ok=True)
    except OSError:
        pass


# DDL migrations are run explicitly from app.db.miniapp_migrations on service
# startup/deploy. Request handlers keep these compatibility hooks as no-ops.
def _ensure_miniapp_schema():
    return


def _ensure_payroll_schema():
    return


def _month_last_day(year: int, month: int) -> int:
    if month == 12:
        nxt = date(year + 1, 1, 1)
    else:
        nxt = date(year, month + 1, 1)
    return (nxt - timedelta(days=1)).day


def _payroll_period_for(dt: datetime | None = None) -> dict:
    try:
        payroll_tz = ZoneInfo(PAYROLL_TIMEZONE)
    except Exception:
        payroll_tz = timezone(timedelta(hours=3))
    now = dt or datetime.now(payroll_tz)
    if now.tzinfo is None:
        now = now.replace(tzinfo=payroll_tz)
    now = now.astimezone(payroll_tz)
    if now.day <= 15:
        start = datetime(now.year, now.month, 1, 0, 0, 0, tzinfo=payroll_tz)
        end = datetime(now.year, now.month, 15, 23, 59, 59, tzinfo=payroll_tz)
        label = f"1-15 {now.strftime('%m.%Y')}"
        period_no = 1
    else:
        last_day = _month_last_day(now.year, now.month)
        start = datetime(now.year, now.month, 16, 0, 0, 0, tzinfo=payroll_tz)
        end = datetime(now.year, now.month, last_day, 23, 59, 59, tzinfo=payroll_tz)
        label = f"16-{last_day} {now.strftime('%m.%Y')}"
        period_no = 2
    return {
        "from": start.astimezone(timezone.utc),
        "to": end.astimezone(timezone.utc),
        "label": label,
        "period_no": period_no,
    }


def _previous_payroll_periods(now: datetime | None = None, count: int = 6) -> list[dict]:
    cur = _payroll_period_for(now)
    cursor = cur["from"] - timedelta(seconds=1)
    out = []
    for _ in range(count):
        p = _payroll_period_for(cursor)
        out.append(p)
        cursor = p["from"] - timedelta(seconds=1)
    return list(reversed(out))


def _payout_status(row: dict | None) -> str:
    if not row:
        return ""
    payload = row.get("payload_json") or {}
    status = (payload.get("status") or "").strip()
    if status:
        return status
    return "paid" if row.get("created_by_user_id") else "pending"


def _payroll_period_payload(period: dict, status: str = "pending", extra: dict | None = None) -> dict:
    payload = {
        "period_kind": "semimonthly",
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "status": status,
    }
    if extra:
        payload.update(extra)
    return payload


def _money_round(value) -> float:
    return float(Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _operator_period_calc(operator_id: str, period: dict, op: dict | None = None) -> dict:
    if op is None:
        op = pg_one(
            """SELECT o.*, u.telegram_id, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
               FROM operators o
               LEFT JOIN app_users u ON u.id=o.user_id
               WHERE o.id=%s""",
            (operator_id,),
        )
    if not op:
        return {}
    row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS revenue
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s""",
        (operator_id, period["from"], period["to"]),
    )
    revenue = float((row or {}).get("revenue") or 0)
    salary_pct = float(op.get("salary_percent") or 0)
    manual_bonus_pct = float(op.get("bonus_percent") or 0)
    goal_state = _operator_goal_state(operator_id)
    goal_amount = float(goal_state.get("target_amount") or 0)
    goal_period_total = float(goal_state.get("period_total") or 0)
    goal_reached = goal_amount > 0 and goal_period_total >= goal_amount
    bonus_pct = max(manual_bonus_pct, 0.05) if goal_reached else manual_bonus_pct
    model_rows = pg_fetch(
        """SELECT ie.model_id,
                  COALESCE(SUM(ie.amount),0) AS revenue,
                  MAX(s.payout_percent) AS payout_percent
           FROM income_entries ie
           LEFT JOIN miniapp_operator_model_payout_settings s
             ON s.operator_id=ie.operator_id AND s.model_id=ie.model_id
           WHERE ie.operator_id=%s
             AND ie.status='approved'
             AND ie.entry_type IN ('standard','alt')
             AND ie.occurred_at BETWEEN %s AND %s
           GROUP BY ie.model_id""",
        (operator_id, period["from"], period["to"]),
    )
    model_payout_details = []
    weighted_base = 0.0
    has_model_override = False
    for model_row in model_rows:
        model_revenue = float(model_row.get("revenue") or 0)
        model_pct = model_row.get("payout_percent")
        if model_pct is not None:
            has_model_override = True
        pct = float(model_pct if model_pct is not None else salary_pct)
        weighted_base += model_revenue * pct
        model_payout_details.append(
            {
                "model_id": _str(model_row.get("model_id")),
                "revenue_amount": model_revenue,
                "payout_percent": pct,
                "has_override": model_pct is not None,
            }
        )
    base_amount = _money_round(weighted_base if has_model_override else revenue * salary_pct)
    bonus_amount = _money_round(revenue * bonus_pct) if goal_reached else 0
    return {
        "operator_id": _str(operator_id),
        "operator_name": op.get("operator_name") or "Оператор",
        "telegram_id": int(op.get("telegram_id") or 0),
        "period_from": period["from"],
        "period_to": period["to"],
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "revenue_amount": revenue,
        "base_percent": salary_pct,
        "bonus_percent": bonus_pct,
        "base_amount": base_amount,
        "model_payout_details": model_payout_details,
        "bonus_amount": bonus_amount,
        "total_amount": _money_round(base_amount + bonus_amount),
        "goal_amount": goal_amount,
        "goal_period_total": goal_period_total,
        "goal_reached": goal_reached,
    }


def _model_period_calc(model_id: str, period: dict, model: dict | None = None) -> dict:
    if model is None:
        model = pg_one("SELECT * FROM models WHERE id=%s AND is_active=true", (model_id,))
    if not model:
        return {}
    setting = pg_one(
        "SELECT payout_percent FROM miniapp_model_payout_settings WHERE model_id=%s",
        (model_id,),
    )
    pct = float((setting or {}).get("payout_percent") or 0)
    row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS revenue
           FROM income_entries
           WHERE model_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at BETWEEN %s AND %s""",
        (model_id, period["from"], period["to"]),
    )
    revenue = float((row or {}).get("revenue") or 0)
    return {
        "model_id": _str(model_id),
        "model_name": model.get("name") or "Модель",
        "period_from": period["from"],
        "period_to": period["to"],
        "period_label": period.get("label") or "",
        "period_no": period.get("period_no") or 0,
        "revenue_amount": revenue,
        "payout_percent": pct,
        "total_amount": _money_round(revenue * pct),
    }


def _materialize_operator_payroll_periods(operator_id: str | None = None):
    _ensure_payroll_schema()
    periods = _previous_payroll_periods()
    params = []
    where_sql = "WHERE o.is_active=true"
    if operator_id:
        where_sql = "WHERE o.id=%s"
        params.append(operator_id)
    ops = pg_fetch(
        f"""SELECT o.*, u.telegram_id, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
            FROM operators o
            LEFT JOIN app_users u ON u.id=o.user_id
            {where_sql}""",
        tuple(params),
    )
    for op in ops:
        for period in periods:
            existing = pg_one(
                """SELECT id FROM miniapp_operator_payouts
                   WHERE operator_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly'
                   LIMIT 1""",
                (_str(op["id"]), period["from"], period["to"]),
            )
            if existing:
                continue
            calc = _operator_period_calc(_str(op["id"]), period, op)
            if float(calc.get("total_amount") or 0) <= 0:
                continue
            pg_exec(
                """INSERT INTO miniapp_operator_payouts
                   (id, operator_id, period_from, period_to, revenue_amount,
                    base_percent, bonus_percent, base_amount, bonus_amount, total_amount,
                    goal_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
                   ON CONFLICT DO NOTHING""",
                (
                    str(uuid4()),
                    _str(op["id"]),
                    period["from"],
                    period["to"],
                    calc.get("revenue_amount") or 0,
                    calc.get("base_percent") or 0,
                    calc.get("bonus_percent") or 0,
                    calc.get("base_amount") or 0,
                    calc.get("bonus_amount") or 0,
                    calc.get("total_amount") or 0,
                    calc.get("goal_amount") or 0,
                    json.dumps(_payroll_period_payload(period, "pending", {"goal_reached": bool(calc.get("goal_reached"))})),
                ),
            )


def _materialize_model_payroll_periods(model_id: str | None = None):
    _ensure_payroll_schema()
    periods = _previous_payroll_periods()
    params = []
    model_filter = ""
    if model_id:
        model_filter = "AND id=%s"
        params.append(model_id)
    models = pg_fetch(
        f"SELECT * FROM models WHERE is_active=true {model_filter}",
        tuple(params),
    )
    for model in models:
        for period in periods:
            existing = pg_one(
                """SELECT id FROM miniapp_model_payouts
                   WHERE model_id=%s
                     AND period_from=%s
                     AND period_to=%s
                     AND payload_json->>'period_kind'='semimonthly'
                   LIMIT 1""",
                (_str(model["id"]), period["from"], period["to"]),
            )
            if existing:
                continue
            calc = _model_period_calc(_str(model["id"]), period, model)
            if float(calc.get("total_amount") or 0) <= 0:
                continue
            pg_exec(
                """INSERT INTO miniapp_model_payouts
                   (id, model_id, period_from, period_to, revenue_amount,
                    payout_percent, total_amount, created_by_user_id, payload_json)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,NULL,%s::jsonb)
                   ON CONFLICT DO NOTHING""",
                (
                    str(uuid4()),
                    _str(model["id"]),
                    period["from"],
                    period["to"],
                    calc.get("revenue_amount") or 0,
                    calc.get("payout_percent") or 0,
                    calc.get("total_amount") or 0,
                    json.dumps(_payroll_period_payload(period, "pending")),
                ),
            )


def _safe_token(token: str) -> str:
    t = (token or "").strip()
    if not re.match(r"^[a-f0-9]{32}$", t):
        return ""
    return t


def _parse_iso_date(value: str):
    v = (value or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
        return None
    try:
        return datetime.strptime(v, "%Y-%m-%d").date()
    except Exception:
        return None


def _meta_path(token: str, final: bool) -> Path:
    folder = _screen_final_dir if final else _screen_tmp_dir
    return folder / f"{token}.json"


def _read_screen_meta(token: str) -> tuple[dict | None, bool]:
    token = _safe_token(token)
    if not token:
        return None, False
    for final in (False, True):
        p = _meta_path(token, final)
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8")), final
            except Exception:
                return None, final
    return None, False


def _write_screen_meta(token: str, meta: dict, final: bool):
    p = _meta_path(token, final)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")


def _screen_file_from_meta(meta: dict) -> Path | None:
    rel = (meta or {}).get("storage_rel_path") or ""
    if not rel:
        return None
    p = (_storage_root / rel).resolve()
    root = _storage_root.resolve()
    try:
        p.relative_to(root)
    except Exception:
        return None
    return p


def _cleanup_screen_token(token: str):
    meta, _ = _read_screen_meta(token)
    if meta:
        f = _screen_file_from_meta(meta)
        if f and f.exists():
            try:
                f.unlink()
            except Exception:
                pass
    for final in (False, True):
        p = _meta_path(token, final)
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass


def _parse_screen_dt(value: str | None):
    if not value:
        return None
    try:
        v = str(value).replace("Z", "+00:00")
        dt = datetime.fromisoformat(v)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _cleanup_expired_income_screens(retention_days: int = _screen_retention_days):
    """Best-effort cleanup: old tmp uploads and old final screens."""
    _ensure_runtime_dirs()
    now = datetime.now(timezone.utc)
    tmp_cutoff = now - timedelta(days=1)
    final_cutoff = now - timedelta(days=retention_days)

    for meta_file in list(_screen_tmp_dir.glob("*.json")):
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        uploaded_at = _parse_screen_dt(meta.get("uploaded_at"))
        if uploaded_at and uploaded_at < tmp_cutoff:
            _cleanup_screen_token(meta.get("screen_token") or meta_file.stem)

    for meta_file in list(_screen_final_dir.glob("*.json")):
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        uploaded_at = _parse_screen_dt(meta.get("uploaded_at"))
        if uploaded_at and uploaded_at < final_cutoff:
            _cleanup_screen_token(meta.get("screen_token") or meta_file.stem)


def _cleanup_expired_income_screens_throttled():
    try:
        row = pg_one("SELECT value FROM miniapp_schema_meta WHERE key='income_screens_cleanup_at'")
        last = _parse_screen_dt((row or {}).get("value"))
        now = datetime.now(timezone.utc)
        if last and (now - last).total_seconds() < 24 * 3600:
            return
        _cleanup_expired_income_screens()
        pg_exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES ('income_screens_cleanup_at', %s)
               ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()""",
            (now.isoformat(),),
        )
    except Exception:
        pass


def _amount_to_cents(value) -> int:
    try:
        return int(round(float(value or 0) * 100))
    except Exception:
        return 0


def _cents_to_amount(cents: int) -> float:
    return round((int(cents or 0)) / 100.0, 2)


def _format_amount(value) -> str:
    try:
        return f"{float(value):.2f}"
    except Exception:
        return "0.00"


def _ocr_url_is_remote(url: str) -> bool:
    host = (urlsplit(url).hostname or "").strip().lower()
    return bool(host) and host not in {"127.0.0.1", "localhost", "::1"}


def _run_shift_ocr_paddle(screen_file) -> dict:
    import subprocess, sys as _sys
    if _ocr_paddle_url:
        try:
            screen_path = Path(screen_file)
            if not screen_path.exists():
                return {"provider": "paddle", "ok": False, "error": "screen_file_not_found", "amounts": [], "raw_text": ""}
            image_b64 = base64.b64encode(screen_path.read_bytes()).decode("ascii")
            payload = {"image_b64": image_b64}
            if not _ocr_url_is_remote(_ocr_paddle_url):
                payload["path"] = str(screen_path)
            body = json.dumps(payload).encode("utf-8")
            req = Request(
                _ocr_paddle_url,
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(req, timeout=90) as resp:
                payload = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
            amounts = [_cents_to_amount(_amount_to_cents(x)) for x in (payload.get("amounts") or []) if float(x or 0) > 0]
            return {
                "provider": "paddle",
                "ok": bool(payload.get("ok")),
                "error": str(payload.get("error") or ""),
                "amounts": amounts,
                "raw_text": str(payload.get("raw_text") or ""),
            }
        except Exception as exc:
            print(f"[OCR] paddle service failed: {exc}", file=_sys.stderr, flush=True)

    runner = Path(_ocr_paddle_runner)
    python_bin = _ocr_paddle_python
    if not runner.exists():
        return {"provider": "paddle", "ok": False, "error": "paddle_runner_not_found", "amounts": [], "raw_text": ""}
    try:
        proc = subprocess.run(
            [python_bin, str(runner), str(screen_file)],
            capture_output=True,
            timeout=180,
            check=False,
        )
    except FileNotFoundError:
        return {"provider": "paddle", "ok": False, "error": "paddle_python_not_found", "amounts": [], "raw_text": ""}
    except subprocess.TimeoutExpired:
        return {"provider": "paddle", "ok": False, "error": "paddle_timeout", "amounts": [], "raw_text": ""}
    except Exception as exc:
        return {"provider": "paddle", "ok": False, "error": f"paddle_error:{exc}", "amounts": [], "raw_text": ""}

    stdout = (proc.stdout or b"").decode("utf-8", errors="replace").strip()
    stderr = (proc.stderr or b"").decode("utf-8", errors="replace").strip()
    if proc.returncode != 0:
        print(f"[OCR] paddle rc={proc.returncode}: {stderr[:500]}", file=_sys.stderr, flush=True)
        return {"provider": "paddle", "ok": False, "error": f"paddle_rc:{proc.returncode}", "amounts": [], "raw_text": stdout}
    try:
        payload = json.loads(stdout.splitlines()[-1] if stdout else "{}")
    except Exception as exc:
        print(f"[OCR] paddle bad json: {stdout[:500]} / {stderr[:300]}", file=_sys.stderr, flush=True)
        return {"provider": "paddle", "ok": False, "error": f"paddle_bad_json:{exc}", "amounts": [], "raw_text": stdout}
    amounts = [_cents_to_amount(_amount_to_cents(x)) for x in (payload.get("amounts") or []) if float(x or 0) > 0]
    return {
        "provider": "paddle",
        "ok": bool(payload.get("ok")),
        "error": str(payload.get("error") or ""),
        "amounts": amounts,
        "raw_text": str(payload.get("raw_text") or ""),
    }


def _run_money_ocr(screen_meta: dict) -> dict:
    """PaddleOCR for OF money screenshots. Raw OCR text is kept out of DB payloads."""
    screen_file = _screen_file_from_meta(screen_meta)
    if not screen_file or not screen_file.exists():
        return {"provider": "paddle", "ok": False, "error": "screen_file_not_found", "amounts": [], "raw_text": ""}
    return _run_shift_ocr_paddle(screen_file)


def _build_standard_income_ocr_review(amount: float, screen_token: str, screen_meta: dict) -> dict:
    ocr = _run_money_ocr(screen_meta)
    entered_cents = _amount_to_cents(amount)
    detected_amounts = [_cents_to_amount(_amount_to_cents(x)) for x in (ocr.get("amounts") or []) if float(x or 0) > 0]
    detected_cents = sum(_amount_to_cents(x) for x in detected_amounts)
    matched = entered_cents > 0 and entered_cents == detected_cents
    return {
        "kind": "standard_income_ocr",
        "screen_token": screen_token,
        "entered_total": _format_amount(_cents_to_amount(entered_cents)),
        "detected_total": _format_amount(_cents_to_amount(detected_cents)),
        "detected_amounts": [_format_amount(x) for x in detected_amounts],
        "detected_count": len(detected_amounts),
        "difference": _format_amount(_cents_to_amount(entered_cents - detected_cents)),
        "matched": matched,
        "ocr_ok": bool(ocr.get("ok")),
        "ocr_provider": ocr.get("provider") or "paddle",
        "ocr_error": ocr.get("error") or "",
    }


def _operator_telegram_info(operator_id: str) -> dict:
    row = pg_one(
        """SELECT o.id AS operator_id,
                  u.telegram_id,
                  u.username,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS display_name
           FROM operators o
           JOIN app_users u ON u.id = o.user_id
           WHERE o.id = %s""",
        (operator_id,),
    )
    if not row:
        return {"telegram_id": None, "username": None, "display_name": "Оператор"}
    return {
        "telegram_id": int(row["telegram_id"]) if row.get("telegram_id") else None,
        "username": (row.get("username") or "").strip().lstrip("@") or None,
        "display_name": row.get("display_name") or "Оператор",
    }


def _miniapp_url() -> str:
    version = os.getenv("MINI_APP_VERSION", "").strip()
    return f"{MINI_APP_URL}?v={version}" if version else MINI_APP_URL


def _telegram_send_message(chat_id: int | str | None, text: str, button_text: str = "Открыть приложение") -> bool:
    if not BOT_TOKEN or not chat_id:
        return False
    payload = {
        "chat_id": str(chat_id),
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
        "reply_markup": json.dumps({
            "inline_keyboard": [[{
                "text": button_text,
                "web_app": {"url": _miniapp_url()},
                "style": "primary",
            }]]
        }),
    }
    try:
        req = Request(
            f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage",
            data=urlencode(payload).encode(),
            method="POST",
        )
        with urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return bool(data.get("ok"))
    except Exception as e:
        print(f"[miniapp] telegram notification failed for {chat_id}: {e}")
        return False


def _admin_telegram_ids() -> list[int]:
    rows = pg_fetch(
        """SELECT u.telegram_id, COALESCE(s.notifications_enabled, true) AS notifications_enabled
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           WHERE u.role='admin'
             AND COALESCE(u.status,'active')='active'
             AND u.telegram_id IS NOT NULL"""
    )
    ids = {
        int(r.get("telegram_id"))
        for r in rows
        if r.get("telegram_id") and bool(r.get("notifications_enabled", True))
    }
    return sorted(ids)


def _admin_settings_for_user(user_id: str | None = None) -> dict:
    uid = user_id or getattr(g, "user_id", None)
    if not uid:
        return {"notifications_enabled": True, "can_approve": True}
    row = pg_one(
        """SELECT COALESCE(s.notifications_enabled, true) AS notifications_enabled,
                  COALESCE(s.can_approve, true) AS can_approve,
                  u.telegram_id
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           WHERE u.id=%s""",
        (_str(uid),),
    )
    if not row:
        return {"notifications_enabled": True, "can_approve": True}
    return {
        "notifications_enabled": bool(row.get("notifications_enabled", True)),
        "can_approve": bool(row.get("can_approve", True)),
    }


def _require_admin_can_approve():
    settings = _admin_settings_for_user()
    if not settings.get("can_approve", True):
        return _jsonify({"ok": False, "error": "admin_approve_disabled"}, 403)
    return None


def _notify_admins_bot(title: str, body: str, payload: dict | None = None, operator_id: str | None = None):
    from app.services.admin_bot_message_service import format_admin_bot_message

    p = payload or {}
    op_id = operator_id or p.get("operator_id")
    text = format_admin_bot_message(p, operator_id=op_id, title=title, body=body)
    for tg_id in _admin_telegram_ids():
        _telegram_send_message(tg_id, text)


def _notify_operator_bot(operator_id: str | None, title: str, body: str, payload: dict | None = None):
    if not operator_id:
        return
    op = _operator_telegram_info(operator_id)
    text = f"<b>{title}</b>\n{body or ''}\n\nОткройте Mini App для деталей."
    _telegram_send_message(op.get("telegram_id"), text)


def _insert_operator_notification(operator_id: str, title: str, body: str, payload: dict,
                                  related_entity_type: str = "income_entry",
                                  related_entity_id: str | None = None,
                                  conn=None):
    p = dict(payload or {})
    p["target"] = "operator"
    p["require_action"] = False
    rel_id = related_entity_id if related_entity_id is not None else p.get("entry_id")
    pg_exec(
        """INSERT INTO admin_notifications
           (type, related_entity_type, related_entity_id, operator_id, status, title, body, payload_json)
           VALUES ('payment_confirmation',%s,%s,%s,'new',%s,%s,%s::jsonb)""",
        (related_entity_type, rel_id, operator_id, title, body, json.dumps(p)),
        conn=conn,
    )
    _notify_operator_bot(operator_id, title, body, p)


def _income_note_details_text(note: str) -> str:
    raw = (note or "").strip()
    if not raw:
        return ""
    labels = {
        "paypal_sender": "Имя отправителя",
        "card_comment": "Комментарий",
        "of": "OnlyFans",
        "tg": "Telegram",
    }
    lines = []
    unknown = []
    for part in re.split(r"\s*\|\s*", raw):
        p = (part or "").strip()
        if not p:
            continue
        if ":" not in p:
            unknown.append(p)
            continue
        key, value = p.split(":", 1)
        key = key.strip().lower()
        value = value.strip()
        if key == "paypal_recipient":
            continue
        label = labels.get(key)
        if label and value:
            lines.append(f"{label}: {escape(value)}")
        else:
            unknown.append(p)
    if unknown:
        lines.append(f"Доп. инфо: {escape(' | '.join(unknown))}")
    return ("\n" + "\n".join(lines)) if lines else ""


def _shift_submission_payload(submission_id: str, operator_id: str, dates, period_start, period_end):
    op_user = pg_one(
        """SELECT u.telegram_id, u.username, u.display_name
           FROM operators o JOIN app_users u ON u.id=o.user_id
           WHERE o.id=%s""",
        (operator_id,),
    ) or {}
    return {
        "kind": "shift_request",
        "target": "admin",
        "require_action": True,
        "submission_id": submission_id,
        "dates": list(dates),
        "period_start": str(period_start),
        "period_end": str(period_end),
        "operator_tg_id": int(op_user.get("telegram_id") or 0) or None,
        "operator_username": (op_user.get("username") or "").lstrip("@") or "",
        "operator_display_name": op_user.get("display_name") or "Оператор",
    }

# ── Telegram initData validation ──────────────────────────────────────────────
def _validate_init_data(init_data: str) -> dict | None:
    if not init_data or not BOT_TOKEN:
        return None
    try:
        parsed = dict(parse_qsl(init_data, keep_blank_values=True))
        hash_  = parsed.pop("hash", None)
        if not hash_:
            return None
        check_str = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
        secret    = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
        calc      = hmac.new(secret, check_str.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calc, hash_):
            return None
        return json.loads(parsed.get("user", "{}"))
    except Exception:
        return None


def _fetch_telegram_user_profile(tg_id: int) -> dict | None:
    """Fetch Telegram profile by tg id via Bot API. Returns username/display_name/photo_url when available."""
    if not BOT_TOKEN or not tg_id:
        return None
    def _file_url_by_id(file_id: str) -> str:
        if not file_id:
            return ""
        try:
            f_req = Request(
                f"https://api.telegram.org/bot{BOT_TOKEN}/getFile",
                data=urlencode({"file_id": str(file_id)}).encode(),
                method="POST",
            )
            with urlopen(f_req, timeout=5) as f_resp:
                f_payload = json.loads(f_resp.read().decode("utf-8"))
            file_path = (f_payload.get("result") or {}).get("file_path") or ""
            if not file_path:
                return ""
            return f"https://api.telegram.org/file/bot{BOT_TOKEN}/{file_path}"
        except Exception:
            return ""
    try:
        req = Request(
            f"https://api.telegram.org/bot{BOT_TOKEN}/getChat",
            data=urlencode({"chat_id": str(tg_id)}).encode(),
            method="POST",
        )
        with urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        if not payload.get("ok"):
            return None
        r = payload.get("result") or {}
        display_name = ((r.get("first_name") or "") + " " + (r.get("last_name") or "")).strip()
        username = (r.get("username") or "").strip().lstrip("@")
        photo_url = _file_url_by_id(((r.get("photo") or {}).get("big_file_id") or ""))
        try:
            if not photo_url:
                p_req = Request(
                    f"https://api.telegram.org/bot{BOT_TOKEN}/getUserProfilePhotos",
                    data=urlencode({"user_id": str(tg_id), "limit": "1"}).encode(),
                    method="POST",
                )
                with urlopen(p_req, timeout=5) as p_resp:
                    p_payload = json.loads(p_resp.read().decode("utf-8"))
                if p_payload.get("ok"):
                    photos = (p_payload.get("result") or {}).get("photos") or []
                    if photos and photos[0]:
                        best = photos[0][-1] or {}
                        photo_url = _file_url_by_id(best.get("file_id") or "")
        except Exception:
            pass
        return {"display_name": display_name, "username": username, "photo_url": photo_url}
    except Exception:
        return None


def _clean_name(v: str | None) -> str:
    name = (v or "").strip().lstrip("@").strip()
    if re.match(r"^op_\d+$", name, flags=re.IGNORECASE):
        return ""
    return name


def _clean_username(v: str | None) -> str:
    u = (v or "").strip().lstrip("@")
    if not u:
        return ""
    if re.match(r"^op_\d+$", u, flags=re.IGNORECASE):
        return ""
    if not re.match(r"^[A-Za-z][A-Za-z0-9_]{4,31}$", u):
        return ""
    return u


# ── Auth decorators ───────────────────────────────────────────────────────────
require_auth = build_require_auth(
    jsonify_fn=_jsonify,
    ensure_runtime_dirs_fn=_ensure_runtime_dirs,
    ensure_schema_fn=_ensure_miniapp_schema,
    cleanup_screens_fn=_cleanup_expired_income_screens_throttled,
    restore_session_fn=_restore_session_from_init_data,
    clear_session_fn=_clear_miniapp_session,
    to_str_fn=_str,
)

require_admin = build_require_admin(require_auth, _jsonify)


# ══════════════════════════════════════════════════════════════════════════════
# AUTH
# ══════════════════════════════════════════════════════════════════════════════

@api_miniapp.route("/auth", methods=["POST"])
def auth():
    data      = request.get_json(silent=True) or {}
    # accept both init_data and initData
    init_data = data.get("init_data") or data.get("initData") or ""

    if not init_data:
        _clear_miniapp_session()
        return _jsonify({"ok": False, "error": "unauthorized"}, 401)

    tg_user = _validate_init_data(init_data)

    if not tg_user:
        return _jsonify({"ok": False, "error": "invalid_init_data"}, 403)

    tg_id    = int(tg_user["id"])

    ok, user, operator, is_admin, err, status = _resolve_miniapp_access(tg_id)
    if not ok:
        _clear_miniapp_session()
        return _jsonify({"ok": False, "error": err}, status)

    # Update name/photo on every login for already registered users.
    name      = ((tg_user.get("first_name") or "") + " " + (tg_user.get("last_name") or "")).strip()
    username  = tg_user.get("username", "")
    photo_url = tg_user.get("photo_url", "")
    if not photo_url:
        profile = _fetch_telegram_user_profile(tg_id) or {}
        photo_url = profile.get("photo_url") or ""
    if name or photo_url:
        pg_exec(
            """UPDATE app_users SET display_name=COALESCE(NULLIF(%s,''), display_name),
               username=COALESCE(NULLIF(%s,''), username),
               photo_url=COALESCE(NULLIF(%s,''), photo_url)
               WHERE id=%s""",
            (name, username, photo_url, _str(user["id"])),
        )
        if name: user = dict(user); user["display_name"] = name

    # Set session
    _apply_miniapp_session(tg_id, user, operator, is_admin)

    return _jsonify({
        "ok":           True,
        "role":         "admin" if is_admin else "operator",
        "tg_id":        tg_id,
        "user_id":      _str(user["id"]),
        "display_name": user["display_name"],
        "photo_url":    user.get("photo_url") or "",
        "operator_id":  _str(operator["id"]) if operator else None,
    })


register_miniapp_read_routes(
    bp=api_miniapp,
    require_auth=require_auth,
    jsonify_fn=_jsonify,
    pg_fetch=pg_fetch,
    g_obj=g,
    session_obj=session,
)


# ══════════════════════════════════════════════════════════════════════════════
# OPERATORS
# ══════════════════════════════════════════════════════════════════════════════
@api_miniapp.route("/operators", methods=["GET"])
@require_auth
def list_operators():
    payload, status = get_operators_payload()
    return _jsonify(payload, status)


@api_miniapp.route("/operators", methods=["POST"])
@require_admin
def add_operator():
    payload, status = create_operator_payload(
        data=request.get_json(silent=True) or {},
        to_str_fn=_str,
        fetch_telegram_user_profile_fn=_fetch_telegram_user_profile,
        clean_name_fn=_clean_name,
        clean_username_fn=_clean_username,
        actor_user_id=g.user_id,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/operators/<op_id>", methods=["PUT"])
@require_admin
def update_operator(op_id):
    payload, status = update_operator_payload(op_id, request.get_json(silent=True) or {})
    return _jsonify(payload, status)


@api_miniapp.route("/operators/<op_id>", methods=["DELETE"])
@require_admin
def deactivate_operator(op_id):
    payload, status = deactivate_operator_payload(op_id, to_str_fn=_str)
    return _jsonify(payload, status)


# ══════════════════════════════════════════════════════════════════════════════
# MODELS
# ══════════════════════════════════════════════════════════════════════════════

@api_miniapp.route("/models", methods=["GET"])
@require_auth
def list_models():
    payload, status = get_models_payload()
    return _jsonify(payload, status)


@api_miniapp.route("/models", methods=["POST"])
@require_admin
def add_model():
    payload, status = create_model_payload(request.get_json(silent=True) or {}, actor_user_id=g.user_id)
    return _jsonify(payload, status)


@api_miniapp.route("/models/<model_id>", methods=["PUT"])
@require_admin
def update_model(model_id):
    payload, status = update_model_payload(model_id, request.get_json(silent=True) or {})
    return _jsonify(payload, status)


@api_miniapp.route("/models/<model_id>", methods=["DELETE"])
@require_admin
def delete_model(model_id):
    payload, status = delete_model_payload(model_id)
    return _jsonify(payload, status)


# ══════════════════════════════════════════════════════════════════════════════
def _normalize_requisite_network(payment_type: str, value: str) -> str:
    network = (value or "").strip()
    if payment_type != "crypto":
        return ""
    aliases = {
        "usdt trc20": "USDT TRC 20",
        "usdt trc-20": "USDT TRC 20",
        "usdt trc 20": "USDT TRC 20",
        "usdc ethereum erc20": "USDC Ethereum erc 20",
        "usdc ethereum erc 20": "USDC Ethereum erc 20",
        "btc": "Bitcoin",
        "bitcoin": "Bitcoin",
        "eth": "Ethereum",
        "ethereum": "Ethereum",
        "sol": "Solana",
        "solana": "Solana",
    }
    return aliases.get(network.lower(), network)


@api_miniapp.route("/payment-requisites", methods=["GET"])
@require_auth
def list_payment_requisites():
    payload, status = get_payment_requisites_payload(
        is_admin=bool(g.is_admin),
        include_inactive_query=request.args.get("include_inactive"),
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payment-requisites", methods=["POST"])
@require_admin
def create_payment_requisite():
    payload, status = create_payment_requisite_payload(
        data=request.get_json(silent=True) or {},
        user_id=g.user_id,
        req_id=str(uuid4()),
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payment-requisites/<req_id>", methods=["PUT"])
@require_admin
def update_payment_requisite(req_id):
    payload, status = update_payment_requisite_payload(
        req_id=req_id,
        data=request.get_json(silent=True) or {},
        user_id=g.user_id,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payment-requisites/<req_id>", methods=["DELETE"])
@require_admin
def delete_payment_requisite(req_id):
    payload, status = delete_payment_requisite_payload(req_id=req_id, user_id=g.user_id, to_str_fn=_str)
    return _jsonify(payload, status)


# INCOME ENTRIES
# ══════════════════════════════════════════════════════════════════════════════

@api_miniapp.route("/income/screens/upload", methods=["POST"])
@require_auth
def upload_income_screen():
    if not g.operator_id and not g.is_admin:
        return _jsonify({"ok": False, "error": "not an operator"}, 403)
    f = request.files.get("screen")
    if not f or not f.filename:
        return _jsonify({"ok": False, "error": "screen_required"}, 400)

    ext = Path(f.filename or "").suffix.lower()
    if not ext and (f.mimetype or "").lower() in _allowed_screen_mime:
        ext = _allowed_screen_mime[(f.mimetype or "").lower()]
    if ext not in _allowed_screen_ext:
        return _jsonify({"ok": False, "error": "invalid_file_type"}, 400)

    raw = f.read()
    if not raw:
        return _jsonify({"ok": False, "error": "empty_file"}, 400)
    if len(raw) > _max_screen_size:
        return _jsonify({"ok": False, "error": "file_too_large"}, 400)

    operator_id = g.operator_id
    if g.is_admin and request.form.get("operator_id"):
        operator_id = request.form.get("operator_id")
    if not operator_id:
        return _jsonify({"ok": False, "error": "operator_id_required"}, 400)

    token = uuid4().hex
    _ensure_runtime_dirs()
    bin_path = _screen_tmp_dir / f"{token}{ext}"
    try:
        bin_path.write_bytes(raw)
    except OSError as exc:
        return _jsonify({"ok": False, "error": "storage_write_failed", "details": str(exc)}, 500)
    uploaded_at = datetime.now(timezone.utc).isoformat()
    meta = {
        "screen_token": token,
        "operator_id": operator_id,
        "entry_type": (request.form.get("entry_type") or "").strip(),
        "entry_subtype": (request.form.get("entry_subtype") or "").strip(),
        "uploaded_at": uploaded_at,
        "mime_type": f.mimetype or "application/octet-stream",
        "original_name": f.filename,
        "size": len(raw),
        "storage_rel_path": str(bin_path.relative_to(_storage_root)).replace("\\", "/"),
        "status": "tmp",
    }
    try:
        _write_screen_meta(token, meta, final=False)
    except OSError as exc:
        try:
            bin_path.unlink(missing_ok=True)
        except OSError:
            pass
        return _jsonify({"ok": False, "error": "storage_write_failed", "details": str(exc)}, 500)
    return _jsonify({
        "ok": True,
        "screen_token": token,
        "uploaded_at": uploaded_at,
        "view_url": f"/api/miniapp/income/screens/{token}",
    })


@api_miniapp.route("/income/screens/<token>", methods=["GET"])
@require_auth
def view_income_screen(token):
    meta, _ = _read_screen_meta(token)
    if not meta:
        return _jsonify({"ok": False, "error": "screen_not_found"}, 404)
    owner_operator = _str(meta.get("operator_id"))
    if not g.is_admin and owner_operator != _str(g.operator_id):
        return _jsonify({"ok": False, "error": "forbidden"}, 403)
    f = _screen_file_from_meta(meta)
    if not f or not f.exists():
        return _jsonify({"ok": False, "error": "screen_not_found"}, 404)
    return send_file(str(f), mimetype=(meta.get("mime_type") or "application/octet-stream"))


@api_miniapp.route("/admin/screens", methods=["GET"])
@require_admin
def list_admin_screens():
    status_filter = request.args.get("status", "all")
    rows = pg_fetch(
        """SELECT ie.id,
                  ie.operator_id,
                  ie.entry_type,
                  ie.entry_subtype,
                  ie.amount,
                  ie.status,
                  ie.created_at,
                  ie.meta_json,
                  o.display_name AS operator_name,
                  m.name AS model_name
           FROM income_entries ie
           JOIN operators o ON o.id = ie.operator_id
           JOIN models m ON m.id = ie.model_id
           WHERE COALESCE(ie.meta_json->'proof'->>'screen_token','') <> ''
             AND (%s = 'all' OR ie.status::text = %s)
           ORDER BY ie.created_at DESC
           LIMIT 200""",
        (status_filter, status_filter),
    )
    out = []
    for r in rows:
        proof = (r.get("meta_json") or {}).get("proof") or {}
        token = proof.get("screen_token")
        if not token:
            continue
        out.append({
            "entry_id": _str(r.get("id")),
            "operator_id": _str(r.get("operator_id")),
            "operator_name": r.get("operator_name") or "Оператор",
            "model_name": r.get("model_name") or "—",
            "entry_type": r.get("entry_type") or "",
            "entry_subtype": r.get("entry_subtype") or "",
            "amount": r.get("amount") or 0,
            "status": r.get("status") or "",
            "created_at": r.get("created_at"),
            "screen_token": token,
            "uploaded_at": proof.get("uploaded_at"),
            "view_url": f"/api/miniapp/income/screens/{token}",
        })
    return _jsonify({"ok": True, "screens": out})


@api_miniapp.route("/income", methods=["GET"])
@require_auth
def list_income():
    payload, status = list_income_payload(
        is_admin=bool(g.is_admin),
        operator_id=g.operator_id,
        date_from=request.args.get("from") or "",
        date_to=request.args.get("to") or "",
    )
    return _jsonify(payload, status)


@api_miniapp.route("/expenses", methods=["GET"])
@require_admin
def list_expenses():
    payload, status = list_expenses_payload(request.args.get("month") or "")
    return _jsonify(payload, status)


@api_miniapp.route("/expenses", methods=["POST"])
@require_admin
def create_expense():
    payload, status = create_expense_payload(
        data=request.get_json(silent=True) or {},
        expense_id=str(uuid4()),
        user_id=g.user_id,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/team-goal", methods=["GET"])
@require_auth
def get_team_goal():
    payload, status = get_team_goal_payload()
    return _jsonify(payload, status)


@api_miniapp.route("/team-goal", methods=["POST"])
@require_admin
def upsert_team_goal():
    payload, status = upsert_team_goal_payload(request.get_json(silent=True) or {}, g.user_id)
    return _jsonify(payload, status)


def _can_edit_agency_goal() -> bool:
    try:
        return int(g.tg_id or 0) in AGENCY_GOAL_EDITOR_IDS
    except Exception:
        return False


def _agency_goal_row():
    pg_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_agency_goal_settings (
               id smallint PRIMARY KEY CHECK (id = 1),
               goal_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (goal_amount >= 0),
               date_from date NOT NULL DEFAULT date_trunc('month', now())::date,
               date_to date NOT NULL DEFAULT (date_trunc('month', now()) + interval '1 month - 1 day')::date,
               photo_url text NOT NULL DEFAULT '',
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    pg_exec("ALTER TABLE miniapp_agency_goal_settings ADD COLUMN IF NOT EXISTS photo_url text NOT NULL DEFAULT ''")
    pg_exec(
        """INSERT INTO miniapp_agency_goal_settings (id, goal_amount, date_from, date_to)
           VALUES (
             1,
             0,
             date_trunc('month', now())::date,
             (date_trunc('month', now()) + interval '1 month - 1 day')::date
           )
           ON CONFLICT (id) DO NOTHING"""
    )
    return pg_one("SELECT * FROM miniapp_agency_goal_settings WHERE id=1")


def _agency_goal_progress(row: dict | None = None) -> dict:
    row = row or _agency_goal_row() or {}
    goal_amount = float(row.get("goal_amount") or 0)
    date_from = row.get("date_from")
    date_to = row.get("date_to")
    total_row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS total
           FROM income_entries
           WHERE status='approved'
             AND occurred_at::date BETWEEN %s::date AND %s::date""",
        (str(date_from), str(date_to)),
    )
    total = float((total_row or {}).get("total") or 0)
    try:
        dt_to = datetime.strptime(str(date_to), "%Y-%m-%d").date()
    except Exception:
        dt_to = datetime.now(timezone.utc).date()
    today = datetime.now(timezone.utc).date()
    days_left = max(0, (dt_to - today).days + (1 if today <= dt_to else 0))
    pct = int(round((total / goal_amount) * 100)) if goal_amount > 0 else 0
    return {
        "goal_amount": goal_amount,
        "total": total,
        "pct": pct,
        "date_from": str(date_from),
        "date_to": str(date_to),
        "days_left": days_left,
    }


@api_miniapp.route("/agency-goal", methods=["POST"])
@require_auth
def upsert_agency_goal():
    if not _can_edit_agency_goal():
        return _jsonify({"ok": False, "error": "forbidden"}, 403)
    payload, status = upsert_agency_goal_payload(
        request.get_json(silent=True) or {},
        g.user_id,
        ensure_agency_goal_row_fn=_agency_goal_row,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/agency-goal/fix", methods=["POST"])
@require_auth
def fix_agency_goal():
    if not _can_edit_agency_goal():
        return _jsonify({"ok": False, "error": "forbidden"}, 403)
    payload, status = fix_agency_goal_payload(g.user_id)
    return _jsonify(payload, status)


register_miniapp_goal_read_routes(
    bp=api_miniapp,
    require_auth=require_auth,
    jsonify_fn=_jsonify,
    to_str_fn=_str,
    can_edit_agency_goal_fn=_can_edit_agency_goal,
    maybe_auto_fix_expired_goal_fn=lambda: _maybe_auto_fix_expired_goal(),
)


def _active_team_goal_row():
    return pg_one(
        """SELECT goal_amount, date_from, date_to, created_at
           FROM miniapp_team_goal_settings
           WHERE id=1"""
    )


def _operator_goal_state(operator_id: str, conn=None) -> dict:
    from app.repositories import teams_repo

    if conn is not None:
        row = pg_one(
            """SELECT COALESCE(t.target_amount,0) AS target_amount,
                      g.date_from,
                      g.date_to,
                      COALESCE(SUM(ie.amount),0) AS period_total
               FROM miniapp_team_members tm
               JOIN miniapp_team_goals g
                 ON g.team_id = tm.team_id
                AND g.status = 'active'
               LEFT JOIN miniapp_team_goal_targets t
                 ON t.goal_id = g.id
                AND t.operator_id = tm.operator_id
               LEFT JOIN income_entries ie
                 ON ie.operator_id = tm.operator_id
                AND ie.status = 'approved'
                AND ie.entry_type IN ('standard','alt')
                AND ie.occurred_at::date BETWEEN g.date_from AND g.date_to
               WHERE tm.operator_id = %s
                 AND tm.is_active = true
                 AND tm.is_primary = true
                 AND tm.left_at IS NULL
               GROUP BY t.target_amount, g.date_from, g.date_to
               LIMIT 1""",
            (operator_id,),
            conn=conn,
        ) or {}
        return {
            "target_amount": float(row.get("target_amount") or 0),
            "period_total": float(row.get("period_total") or 0),
            "date_from": row.get("date_from"),
            "date_to": row.get("date_to"),
        }
    return teams_repo.get_operator_active_goal_state(operator_id)


_GOAL_MILESTONE_STEPS = (25, 50, 75, 100)
_GOAL_MILESTONE_MESSAGES = {
    25: [
        "Хорошее начало! Ты уже на четверти пути к цели - продолжай в том же духе 💪",
        "25% готово! Разогрев прошёл, теперь не останавливайся 🔥",
        "Четверть цели закрыта! Ты на правильном треке, так держать 👊",
        "Первый рубеж взят - 25%! Темп хороший, продолжай давить 🚀",
        "Уже 25%! Маленькие шаги складываются в большой результат - вперёд 💰",
    ],
    50: [
        "Половина сделана! Ты уже на экваторе! 💪",
        "50%! Ровно посередине. Финишная прямая ближе, чем кажется 💪",
        "Половина цели в кармане! Не сбавляй - ты в отличном темпе 🔥",
        "Экватор пройден! 50% - серьёзная заявка, теперь дожать 💰",
        "Уже половина! Ты молодец - не тормози, добьём цель вместе 🚀",
    ],
    75: [
        "75%! Финал близко - осталось совсем чуть-чуть, не отпускай 💪",
        "Три четверти позади! Ещё один рывок и цель твоя 🏆",
        "75%! Дожимай, финиш уже виден 🔥",
        "Почти финиш! 75% закрыто - последний отрезок самый легкий 🎯",
        "Три четверти цели закрыты! Остался финальный рывок - держи темп 💰",
    ],
    100: [
        "ЦЕЛЬ ВЫПОЛНЕНА! Ты это сделал - 100%! Отличная работа, так держать 🏆🔥",
        "100%! Цель закрыта полностью - ты выложился и это видно. Уважение 💪",
        "Есть! Цель достигнута - 100%! Молодец, результат говорит сам за себя 🎯",
        "Финиш! Ты добрался до 100% - это не случайность, это работа. Браво 🏆",
        "Цель пробита! 100% выполнено - заслуженный результат. Ты на уровне 🔥💰",
    ],
}
_GOAL_MILESTONE_TITLES = {
    25: "🎯 25% выполнено",
    50: "💥 50% выполнено",
    75: "🔥 75% выполнено",
    100: "🏆 100% выполнено",
}


def _goal_milestone_messages(milestone: int) -> list[str]:
    fallback = _GOAL_MILESTONE_MESSAGES.get(int(milestone)) or []
    row = pg_one(
        "SELECT messages_json FROM miniapp_goal_milestone_templates WHERE milestone=%s",
        (int(milestone),),
    )
    messages = (row or {}).get("messages_json") or []
    if not isinstance(messages, list):
        return fallback
    cleaned = [str(x).strip() for x in messages if str(x).strip()]
    return cleaned or fallback


def _choose_goal_milestone_template(operator_id: str, milestone: int, conn=None) -> int:
    templates = _goal_milestone_messages(int(milestone))
    if not templates:
        return 0
    pg_exec(
        "SELECT pg_advisory_xact_lock(hashtext(%s))",
        (f"goal_milestone_template:{operator_id}:{milestone}",),
        conn=conn,
    )
    rows = pg_fetch(
        """SELECT template_index
           FROM miniapp_goal_milestone_template_usage
           WHERE operator_id=%s AND milestone=%s""",
        (operator_id, milestone),
        conn=conn,
    )
    used = {int(r.get("template_index") or 0) for r in rows}
    if len(used) >= len(templates):
        pg_exec(
            """DELETE FROM miniapp_goal_milestone_template_usage
               WHERE operator_id=%s AND milestone=%s""",
            (operator_id, milestone),
            conn=conn,
        )
        used = set()
    available = [i for i in range(len(templates)) if i not in used]
    idx = random.choice(available)
    pg_exec(
        """INSERT INTO miniapp_goal_milestone_template_usage
           (operator_id, milestone, template_index)
           VALUES (%s, %s, %s)
           ON CONFLICT (operator_id, milestone, template_index)
           DO UPDATE SET used_at=now()""",
        (operator_id, milestone, idx),
        conn=conn,
    )
    return idx


def _maybe_send_goal_milestone_bot(entry: dict | None, conn=None):
    if not entry:
        return
    if entry.get("status") != "approved":
        return
    if entry.get("entry_type") not in ("standard", "alt"):
        return
    operator_id = _str(entry.get("operator_id") or "")
    if not operator_id:
        return

    goal = _operator_goal_state(operator_id, conn=conn)
    target = float(goal.get("target_amount") or 0)
    if target <= 0 or not goal.get("date_from") or not goal.get("date_to"):
        return

    date_from = goal["date_from"]
    date_to = goal["date_to"]
    if isinstance(date_from, str):
        date_from = datetime.strptime(date_from, "%Y-%m-%d").date()
    if isinstance(date_to, str):
        date_to = datetime.strptime(date_to, "%Y-%m-%d").date()

    occurred = entry.get("occurred_at") or entry.get("created_at")
    if occurred and hasattr(occurred, "date"):
        occurred_date = occurred.date()
        if occurred_date < date_from or occurred_date > date_to:
            return

    amount = float(entry.get("amount") or 0)
    new_total = float(goal.get("period_total") or 0)
    old_total = max(new_total - amount, 0)
    old_pct = (old_total / target) * 100
    new_pct = (new_total / target) * 100
    crossed = [step for step in _GOAL_MILESTONE_STEPS if old_pct < step <= new_pct]
    if not crossed:
        return
    milestone = max(crossed)
    template_index = _choose_goal_milestone_template(operator_id, milestone, conn=conn)
    reserved = pg_exec(
        """INSERT INTO miniapp_goal_milestone_sent
           (id, operator_id, goal_date_from, goal_date_to, target_amount,
            milestone, template_index, income_entry_id)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (operator_id, goal_date_from, goal_date_to, target_amount, milestone)
           DO NOTHING
           RETURNING id""",
        (
            _str(uuid4()),
            operator_id,
            date_from,
            date_to,
            round(target, 2),
            milestone,
            template_index,
            _str(entry.get("id")),
        ),
        conn=conn,
    )
    if not reserved:
        return
    messages = _goal_milestone_messages(milestone)
    if template_index >= len(messages):
        template_index = 0
    message = messages[template_index]
    _notify_operator_bot(operator_id, _GOAL_MILESTONE_TITLES[milestone], message)


def _operator_payout_calc(operator_id: str) -> dict:
    _ensure_payroll_schema()
    period = _payroll_period_for()
    calc = _operator_period_calc(operator_id, period)
    if not calc:
        return {}
    last = pg_one(
        """SELECT *
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
           ORDER BY period_to DESC, created_at DESC
           LIMIT 1""",
        (operator_id,),
    )
    calc["is_current_period"] = True
    calc["last_payout"] = last
    return calc


@api_miniapp.route("/payroll/me", methods=["GET"])
@require_auth
def my_operator_payroll():
    payload, status = my_operator_payroll_payload(
        operator_id=g.operator_id,
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_operator_periods_fn=_materialize_operator_payroll_periods,
        operator_payout_calc_fn=_operator_payout_calc,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payroll/operators", methods=["GET"])
@require_admin
def list_operator_payroll():
    payload, status = list_operator_payroll_payload(
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_operator_periods_fn=_materialize_operator_payroll_periods,
        list_active_operators_fn=list_active_operators,
        to_str_fn=_str,
        payroll_period_for_fn=_payroll_period_for,
        operator_period_calc_fn=_operator_period_calc,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payroll/operators/<operator_id>/history", methods=["GET"])
@require_admin
def operator_payout_history(operator_id):
    payload, status = operator_payout_history_payload(
        operator_id=operator_id,
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_operator_periods_fn=_materialize_operator_payroll_periods,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payroll/operators/<operator_id>/pay", methods=["POST"])
@require_admin
def create_operator_payout(operator_id):
    payload, status = create_operator_payout_payload(
        operator_id=operator_id,
        data=request.get_json(silent=True) or {},
        user_id=g.user_id,
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_operator_periods_fn=_materialize_operator_payroll_periods,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


def _model_payout_calc(model_id: str) -> dict:
    _ensure_payroll_schema()
    period = _payroll_period_for()
    calc = _model_period_calc(model_id, period)
    if not calc:
        return {}
    last = pg_one(
        """SELECT *
           FROM miniapp_model_payouts
           WHERE model_id=%s
           ORDER BY period_to DESC, created_at DESC
           LIMIT 1""",
        (model_id,),
    )
    calc["is_current_period"] = True
    calc["last_payout"] = last
    return calc


@api_miniapp.route("/payroll/models", methods=["GET"])
@require_admin
def list_model_payroll():
    payload, status = list_model_payroll_payload(
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_model_periods_fn=_materialize_model_payroll_periods,
        to_str_fn=_str,
        payroll_period_for_fn=_payroll_period_for,
        model_period_calc_fn=_model_period_calc,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payroll/models/<model_id>", methods=["PUT"])
@require_admin
def update_model_payroll(model_id):
    payload, status = update_model_payroll_payload(
        model_id=model_id,
        data=request.get_json(silent=True) or {},
        user_id=g.user_id,
        ensure_payroll_schema_fn=_ensure_payroll_schema,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payroll/models/<model_id>/history", methods=["GET"])
@require_admin
def model_payout_history(model_id):
    payload, status = model_payout_history_payload(
        model_id=model_id,
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_model_periods_fn=_materialize_model_payroll_periods,
        payout_status_fn=_payout_status,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/payroll/models/<model_id>/pay", methods=["POST"])
@require_admin
def create_model_payout(model_id):
    payload, status = create_model_payout_payload(
        model_id=model_id,
        data=request.get_json(silent=True) or {},
        user_id=g.user_id,
        ensure_payroll_schema_fn=_ensure_payroll_schema,
        materialize_model_periods_fn=_materialize_model_payroll_periods,
        to_str_fn=_str,
        payout_status_fn=_payout_status,
    )
    return _jsonify(payload, status)


def _build_team_goal_snapshot() -> dict:
    """Снимок текущей team-goal: общий результат + детализация по операторам."""
    goal = pg_one(
        """SELECT goal_amount, date_from, date_to, created_at
           FROM miniapp_team_goal_settings
           WHERE id=1"""
    ) or {}
    if not goal:
        return {}
    try:
        dt_from = datetime.strptime(str(goal["date_from"]), "%Y-%m-%d").date()
        dt_to = datetime.strptime(str(goal["date_to"]), "%Y-%m-%d").date()
    except Exception:
        return {}
    goal_amount = float(goal.get("goal_amount") or 0)
    team_total_row = pg_one(
        """SELECT COALESCE(SUM(amount),0) AS total
           FROM income_entries ie
           JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=ie.operator_id
            AND t.goal_id=1
            AND t.target_amount > 0
           WHERE ie.status='approved'
             AND ie.occurred_at::date BETWEEN %s::date AND %s::date""",
        (str(dt_from), str(dt_to)),
    )
    team_total = float((team_total_row or {}).get("total") or 0)
    team_pct = int(round((team_total / goal_amount) * 100)) if goal_amount > 0 else 0

    now_d = datetime.now(timezone.utc).date()
    days_total = (dt_to - dt_from).days + 1
    used_to = min(now_d, dt_to)
    days_used = max(0, (used_to - dt_from).days + 1) if used_to >= dt_from else 0
    days_ahead = max(0, (dt_to - now_d).days) if team_total >= goal_amount and now_d <= dt_to else 0

    op_rows = pg_fetch(
        """SELECT o.id AS operator_id,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id,
                  COALESCE(t.target_amount, 0) AS target_amount,
                  COALESCE(ie.total, 0) AS total,
                  COALESCE(ie.max_day, 0) AS max_day,
                  COALESCE(ie.max_day_date, '') AS max_day_date
           FROM operators o
           JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=o.id AND t.goal_id=1
           LEFT JOIN (
             SELECT operator_id,
                    SUM(daily) AS total,
                    MAX(daily) AS max_day,
                    (ARRAY_AGG(d ORDER BY daily DESC))[1]::text AS max_day_date
             FROM (
               SELECT operator_id, occurred_at::date AS d, SUM(amount) AS daily
               FROM income_entries
               WHERE status='approved'
                 AND occurred_at::date BETWEEN %s::date AND %s::date
               GROUP BY operator_id, occurred_at::date
             ) per_day
             GROUP BY operator_id
           ) ie ON ie.operator_id=o.id
           WHERE o.is_active=true
           ORDER BY total DESC, operator_name ASC""",
        (str(dt_from), str(dt_to)),
    )
    operators = []
    for r in op_rows:
        target = float(r.get("target_amount") or 0)
        total = float(r.get("total") or 0)
        if target > 0:
            pct = int(round((total / target) * 100))
            if total >= target * 1.0001:
                status = "overperformed"
            elif total >= target:
                status = "completed"
            else:
                status = "underperformed"
        else:
            pct = 0
            status = "no_target"
        operators.append({
            "operator_id": _str(r.get("operator_id")),
            "name": r.get("operator_name") or "Оператор",
            "telegram_id": int(r.get("telegram_id") or 0),
            "target": round(target, 2),
            "total": round(total, 2),
            "pct": pct,
            "max_day": round(float(r.get("max_day") or 0), 2),
            "max_day_date": str(r.get("max_day_date") or ""),
            "status": status,
        })
    return {
        "goal_amount": round(goal_amount, 2),
        "date_from": str(dt_from),
        "date_to": str(dt_to),
        "team_total": round(team_total, 2),
        "team_pct": team_pct,
        "days_total": days_total,
        "days_used": days_used,
        "days_ahead": days_ahead,
        "operators": operators,
    }


def _persist_team_goal_snapshot(snap: dict, fixed_by_user_id) -> dict:
    """Сохранить snapshot в историю; идемпотентно по (date_from, date_to, goal_amount)."""
    existing = pg_one(
        """SELECT * FROM miniapp_team_goal_history
           WHERE date_from=%s::date AND date_to=%s::date AND goal_amount=%s
           ORDER BY fixed_at DESC LIMIT 1""",
        (snap["date_from"], snap["date_to"], snap["goal_amount"]),
    )
    if existing:
        return existing
    return pg_exec(
        """INSERT INTO miniapp_team_goal_history
           (goal_amount, date_from, date_to, team_total, team_pct,
            days_total, days_used, days_ahead, operators_json,
            fixed_by_user_id, fixed_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, now())
           RETURNING *""",
        (
            snap["goal_amount"], snap["date_from"], snap["date_to"],
            snap["team_total"], snap["team_pct"],
            snap["days_total"], snap["days_used"], snap["days_ahead"],
            json.dumps(snap["operators"]),
            fixed_by_user_id,
        ),
    )


def _maybe_auto_fix_expired_goal():
    """Если срок текущей цели прошёл и в истории нет соответствующей записи —
    автоматически создаём snapshot. Вызывается из read-эндпоинтов."""
    try:
        snap = _build_team_goal_snapshot()
        if not snap:
            return
        try:
            dt_to = datetime.strptime(str(snap["date_to"]), "%Y-%m-%d").date()
        except Exception:
            return
        if datetime.now(timezone.utc).date() <= dt_to:
            return  # срок ещё не истёк
        existing = pg_one(
            """SELECT id FROM miniapp_team_goal_history
               WHERE date_from=%s::date AND date_to=%s::date AND goal_amount=%s
               LIMIT 1""",
            (snap["date_from"], snap["date_to"], snap["goal_amount"]),
        )
        if existing:
            return
        _persist_team_goal_snapshot(snap, None)
    except Exception:
        # автофикс — best-effort, не должен ломать чтение
        pass


@api_miniapp.route("/team-goal/fix", methods=["POST"])
@require_admin
def fix_team_goal():
    payload, status = fix_team_goal_payload(
        g.user_id,
        build_snapshot_fn=_build_team_goal_snapshot,
        persist_snapshot_fn=_persist_team_goal_snapshot,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/team-goal/history", methods=["GET"])
@require_admin
def list_team_goal_history():
    payload, status = get_team_goal_history_payload()
    return _jsonify(payload, status)


@api_miniapp.route("/kpi-goals", methods=["GET"])
@require_auth
def list_kpi_goals():
    payload, status = get_kpi_goals_payload(bool(g.is_admin), g.operator_id)
    return _jsonify(payload, status)


@api_miniapp.route("/kpi-goals", methods=["POST"])
@require_admin
def save_kpi_goals():
    payload, status = save_kpi_goals_payload(request.get_json(silent=True) or {}, g.user_id, _str)
    return _jsonify(payload, status)


@api_miniapp.route("/shifts", methods=["GET"])
@require_auth
def list_shifts():
    payload, status = list_shifts_payload(
        is_admin=bool(g.is_admin),
        operator_id=g.operator_id,
        date_from=request.args.get("from") or "",
        date_to=request.args.get("to") or "",
        parse_iso_date_fn=_parse_iso_date,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/shifts/submissions", methods=["POST"])
@require_auth
def submit_shift_schedule():
    payload, status = submit_shift_schedule_payload(
        is_admin=bool(g.is_admin),
        operator_id=g.operator_id,
        user_id=g.user_id,
        data=request.get_json(silent=True) or {},
        parse_iso_date_fn=_parse_iso_date,
        shift_submission_payload_fn=_shift_submission_payload,
        notify_admins_fn=_notify_admins_bot,
    )
    return _jsonify(payload, status)


def _resolve_shift_submission(submission_id: str, approve: bool, comment: str = "") -> dict | None:
    payload, status = resolve_shift_submission_payload(
        submission_id=submission_id,
        approve=approve,
        user_id=g.user_id,
        comment=comment,
        insert_operator_notification_fn=_insert_operator_notification,
        to_str_fn=_str,
    )
    if status == 404:
        return None
    return payload.get("submission")


@api_miniapp.route("/shifts/submissions/<submission_id>/approve", methods=["POST"])
@require_admin
def approve_shift_submission(submission_id):
    denied = _require_admin_can_approve()
    if denied:
        return denied
    row = _resolve_shift_submission(submission_id, approve=True)
    if row is None:
        return _jsonify({"ok": False, "error": "not_found"}, 404)
    return _jsonify({"ok": True, "submission": row})


@api_miniapp.route("/shifts/submissions/<submission_id>/reject", methods=["POST"])
@require_admin
def reject_shift_submission(submission_id):
    denied = _require_admin_can_approve()
    if denied:
        return denied
    d = request.get_json(silent=True) or {}
    comment = (d.get("comment", "") or "").strip()
    row = _resolve_shift_submission(submission_id, approve=False, comment=comment)
    if row is None:
        return _jsonify({"ok": False, "error": "not_found"}, 404)
    return _jsonify({"ok": True, "submission": row})


@api_miniapp.route("/shifts/session", methods=["GET"])
@require_auth
def get_shift_session():
    payload, status = get_shift_session_payload(
        is_admin=bool(g.is_admin),
        operator_id=g.operator_id,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/shifts/session/open", methods=["POST"])
@require_auth
def open_shift_session():
    payload, status = open_shift_session_payload(
        is_admin=bool(g.is_admin),
        operator_id=g.operator_id,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/shifts/session/close", methods=["POST"])
@require_auth
def close_shift_session():
    d = request.get_json(silent=True) or {}
    payload, status = close_shift_session_payload(
        is_admin=bool(g.is_admin),
        operator_id=g.operator_id,
        screen_token=(d.get("screen_token") or ""),
        safe_token_fn=_safe_token,
        read_screen_meta_fn=_read_screen_meta,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)

@api_miniapp.route("/income", methods=["POST"])
@require_auth
def create_income():
    if not g.operator_id and not g.is_admin:
        return _jsonify({"ok": False, "error": "not an operator"}, 403)

    d             = request.get_json(silent=True) or {}
    model_name    = (d.get("model_name") or "").strip()
    entry_type    = d.get("entry_type", "standard")
    entry_subtype = d.get("entry_subtype", "")
    try:
        amount = float(d.get("amount") or 0)
    except Exception:
        return _jsonify({"ok": False, "error": "invalid_amount"}, 400)
    screen_token  = _safe_token((d.get("screen_token") or "").strip())
    submit_for_review = bool(d.get("submit_for_review"))
    late_income = bool(d.get("late_income"))
    occurred_at_override = None
    if late_income:
        raw_late_dt = (d.get("late_income_occurred_at") or d.get("occurred_at") or "").strip()
        if not raw_late_dt:
            return _jsonify({"ok": False, "error": "late_income_datetime_required"}, 400)
        occurred_at_override, late_income_error, late_income_details = validate_late_income_occurred_at(raw_late_dt)
        if late_income_error:
            return _jsonify(
                {
                    "ok": False,
                    "error": late_income_error,
                    "details": late_income_details or {},
                },
                400,
            )

    if not model_name:
        return _jsonify({"ok": False, "error": "model_name required"}, 400)
    if entry_type not in ("standard", "kpi", "alt"):
        return _jsonify({"ok": False, "error": "invalid entry_type"}, 400)
    if amount < 0:
        return _jsonify({"ok": False, "error": "amount_must_not_be_negative"}, 400)
    if entry_type != "kpi" and amount <= 0:
        return _jsonify({"ok": False, "error": "amount_must_be_positive"}, 400)
    model = income_repo.get_active_model_by_name(model_name)
    if not model:
        return _jsonify({"ok": False, "error": "model not found"}, 404)

    operator_id = g.operator_id
    if g.is_admin and d.get("operator_id"):
        operator_id = d["operator_id"]
    if not operator_id:
        return _jsonify({"ok": False, "error": "operator_id required"}, 400)

    if not g.is_admin:
        from app.services.access import primary_team_id

        if not primary_team_id(operator_id):
            return _jsonify({"ok": False, "error": "operator_not_in_team"}, 403)

    if entry_type == "standard" and not screen_token and not g.is_admin:
        return _jsonify({"ok": False, "error": "proof_required"}, 400)

    # Без открытой смены оператор может вносить только долеты.
    # Админ может бэкфиллить (например, поправить за оператора) — для него гард не действует.
    if not g.is_admin:
        open_shift = income_repo.has_open_shift(operator_id)
        if not open_shift and not late_income:
            return _jsonify({"ok": False, "error": "shift_not_open"}, 409)

    meta = {}
    if d.get("note"):
        meta["note"] = d["note"]
    if late_income:
        meta["late_income"] = True
        meta["late_income_occurred_at"] = occurred_at_override.isoformat()
    if entry_type == "alt":
        requisite_id = (d.get("requisite_id") or "").strip()
        if requisite_id:
            req = income_repo.get_active_payment_requisite(requisite_id)
            if not req:
                return _jsonify({"ok": False, "error": "requisite_not_active"}, 409)
            req_type = req.get("payment_type") or ""
            req_network = req.get("network") or ""
            subtype_norm = _normalize_requisite_network("crypto", entry_subtype) if req_type == "crypto" else ""
            if req_type == "paypal" and entry_subtype != "PayPal":
                return _jsonify({"ok": False, "error": "requisite_type_mismatch"}, 400)
            if req_type == "card" and entry_subtype != "Карта":
                return _jsonify({"ok": False, "error": "requisite_type_mismatch"}, 400)
            if req_type == "crypto" and req_network != subtype_norm:
                return _jsonify({"ok": False, "error": "requisite_network_mismatch"}, 400)
            meta["requisite"] = {
                "id": _str(req.get("id")),
                "payment_type": req_type,
                "network": req_network,
                "title": req.get("title") or "",
                "value": req.get("value") or "",
                "note": req.get("note") or "",
                "selected_at": datetime.now(timezone.utc).isoformat(),
            }
        else:
            active_req = income_repo.get_matching_active_payment_requisite(
                entry_subtype,
                _normalize_requisite_network("crypto", entry_subtype),
            )
            if active_req:
                return _jsonify({"ok": False, "error": "requisite_required"}, 400)

    split_enabled = bool(d.get("split")) and entry_type in ("standard", "alt")
    split_with = (d.get("split_with_operator_id") or "").strip()
    if split_enabled:
        if not split_with:
            return _jsonify({"ok": False, "error": "split_partner_required"}, 400)
        from app.services.income_split_service import create_split_income_entries

        meta_base = dict(meta)
        if late_income:
            meta_base["occurred_at_override"] = occurred_at_override
        result, status = create_split_income_entries(
            primary_operator_id=_str(operator_id),
            partner_operator_id=split_with,
            model_id=_str(model["id"]),
            model_name=model_name,
            entry_type=entry_type,
            entry_subtype=entry_subtype or "",
            total_amount=amount,
            meta_base=meta_base,
            screen_token=screen_token or None,
            actor_user_id=_str(g.user_id),
            insert_admin_notification_fn=income_repo.insert_admin_income_notification,
            notify_admins_bot_fn=_notify_admins_bot,
            operator_telegram_info_fn=_operator_telegram_info,
        )
        return _jsonify(result, status)

    target_status = (
        "pending_admin"
        if entry_type in ("alt", "kpi") or (entry_type == "standard" and submit_for_review)
        else "approved"
    )

    dup = income_repo.find_recent_duplicate_income(
        operator_id,
        _str(model["id"]),
        entry_type,
        entry_subtype or "",
        amount,
        target_status,
    )
    if dup:
        if screen_token:
            _cleanup_screen_token(screen_token)
        if target_status == "pending_admin":
            dup_id = _str(dup.get("id"))
            dup_meta = dup.get("meta_json") or {}
            dup_note = (dup_meta.get("note") or "").strip()
            existing_new = income_repo.get_new_admin_notification_for_income(dup_id)
            if not existing_new:
                op_data = _operator_telegram_info(operator_id)
                op_name = op_data.get("display_name") or "Operator"
                title_prefix = "Долет · " if dup_meta.get("late_income") else ""
                title = f"{title_prefix}{op_name} -> {model_name} · {entry_subtype or entry_type} · ${amount:.2f}"
                payload = {
                    "entry_id": dup_id,
                    "operator_id": _str(operator_id),
                    "amount": amount,
                    "model": model_name,
                    "type": entry_type,
                    "subtype": entry_subtype,
                    "operator_tg_id": op_data.get("telegram_id"),
                    "operator_username": op_data.get("username"),
                    "target": "admin",
                    "require_action": True,
                    "kind": (
                        "standard_ocr_review"
                        if entry_type == "standard"
                        else ("kpi_review" if entry_type == "kpi" else "payment_request")
                    ),
                }
                if dup_note:
                    payload["note"] = dup_note
                if dup_meta.get("requisite"):
                    payload["requisite"] = dup_meta.get("requisite")
                if dup_meta.get("late_income"):
                    payload["late_income"] = True
                    payload["late_income_occurred_at"] = dup_meta.get("late_income_occurred_at")
                if entry_type == "kpi":
                    title = f"KPI · {title_prefix}{op_name} -> {model_name} · {entry_subtype or 'kpi'}"
                income_repo.insert_admin_income_notification(
                    dup_id,
                    operator_id,
                    title,
                    f"Повторная отправка от {op_name}",
                    json.dumps(payload),
                )
                _notify_admins_bot(title, f"Повторная отправка от {op_name}", payload)
        return _jsonify({"ok": True, "entry": dup, "deduplicated": True})

    proof = None
    standard_ocr_review = None
    if screen_token:
        uploaded_meta, is_final = _read_screen_meta(screen_token)
        if not uploaded_meta:
            return _jsonify({"ok": False, "error": "screen_not_found"}, 400)
        if _str(uploaded_meta.get("operator_id")) != _str(operator_id):
            return _jsonify({"ok": False, "error": "screen_owner_mismatch"}, 400)
        if uploaded_meta.get("entry_type") and uploaded_meta.get("entry_type") != entry_type:
            return _jsonify({"ok": False, "error": "screen_type_mismatch"}, 400)

        f = _screen_file_from_meta(uploaded_meta)
        if not f or not f.exists():
            return _jsonify({"ok": False, "error": "screen_not_found"}, 400)

        if entry_type == "standard":
            standard_ocr_review = _build_standard_income_ocr_review(amount, screen_token, uploaded_meta)
            if not standard_ocr_review.get("matched") and not submit_for_review:
                return _jsonify({"ok": True, "status": "review_required", "review": standard_ocr_review})

        ext = f.suffix.lower()
        now = datetime.now(timezone.utc)
        day = now.strftime("%Y/%m/%d")
        subtype_part = (entry_subtype or "none").replace(" ", "_").replace("/", "_")
        final_dir = (_screen_final_dir / day / _str(operator_id) / entry_type / subtype_part)
        final_dir.mkdir(parents=True, exist_ok=True)
        final_name = f"{screen_token}{ext}"
        final_path = final_dir / final_name
        if not is_final:
            shutil.move(str(f), str(final_path))
        else:
            final_path = f

        uploaded_meta["status"] = "final"
        uploaded_meta["entry_type"] = entry_type
        uploaded_meta["entry_subtype"] = entry_subtype or ""
        uploaded_meta["storage_rel_path"] = str(final_path.relative_to(_storage_root)).replace("\\", "/")
        _write_screen_meta(screen_token, uploaded_meta, final=True)
        tmp_meta = _meta_path(screen_token, final=False)
        if tmp_meta.exists():
            try:
                tmp_meta.unlink()
            except Exception:
                pass

        proof = {
            "screen_token": screen_token,
            "uploaded_at": uploaded_meta.get("uploaded_at"),
            "entry_type": entry_type,
            "entry_subtype": entry_subtype or "",
            "operator_id": _str(operator_id),
        }
        meta["proof"] = proof
        if standard_ocr_review:
            meta["ocr_review"] = standard_ocr_review

    entry = income_repo.insert_income_entry(
        operator_id,
        _str(model["id"]),
        entry_type,
        entry_subtype,
        amount,
        json.dumps(meta),
        target_status,
        occurred_at_override,
    )

    entry_id = _str(entry["id"])

    income_repo.insert_income_event(entry_id, g.user_id, "created")

    if target_status == "approved":
        _maybe_send_goal_milestone_bot(entry)
        from app.services.payroll_service import reconcile_operator_payroll_after_income

        reconcile_operator_payroll_after_income(operator_id)

    if target_status == "pending_admin":
        op_data = _operator_telegram_info(operator_id)
        op_name = op_data.get("display_name") or "Operator"
        title_prefix = "Долет · " if late_income else ""
        if entry_type == "kpi":
            title = f"KPI · {title_prefix}{op_name} -> {model_name} · {entry_subtype or 'kpi'}"
        else:
            title = f"{title_prefix}{op_name} -> {model_name} · {entry_subtype or entry_type} · ${amount:.2f}"
        payload = {
            "entry_id": entry_id,
            "operator_id": _str(operator_id),
            "amount": amount,
            "model": model_name,
            "type": entry_type,
            "subtype": entry_subtype,
            "operator_tg_id": op_data.get("telegram_id"),
            "operator_username": op_data.get("username"),
            "target": "admin",
            "require_action": True,
            "kind": (
                "standard_ocr_review"
                if entry_type == "standard"
                else ("kpi_review" if entry_type == "kpi" else "payment_request")
            ),
        }
        if meta.get("note"):
            payload["note"] = meta["note"]
        if meta.get("requisite"):
            payload["requisite"] = meta["requisite"]
        if meta.get("late_income"):
            payload["late_income"] = True
            payload["late_income_occurred_at"] = meta.get("late_income_occurred_at")
        if proof and not (entry_type == "standard" and target_status == "approved"):
            payload["screen_token"] = proof["screen_token"]
        if standard_ocr_review:
            payload["ocr_review"] = standard_ocr_review
        income_repo.insert_admin_income_notification(
            entry_id,
            operator_id,
            title,
            f"New entry from {op_name}",
            json.dumps(payload),
        )
        _notify_admins_bot(title, f"New entry from {op_name}", payload)
    elif late_income:
        op_data = _operator_telegram_info(operator_id)
        op_name = op_data.get("display_name") or "Operator"
        payload = {
            "entry_id": entry_id,
            "operator_id": _str(operator_id),
            "amount": amount,
            "model": model_name,
            "type": entry_type,
            "subtype": entry_subtype,
            "operator_tg_id": op_data.get("telegram_id"),
            "operator_username": op_data.get("username"),
            "target": "admin",
            "require_action": False,
            "kind": "late_income_info",
            "late_income": True,
            "late_income_occurred_at": meta.get("late_income_occurred_at"),
        }
        if meta.get("note"):
            payload["note"] = meta["note"]
        if meta.get("requisite"):
            payload["requisite"] = meta["requisite"]
        if proof:
            payload["screen_token"] = proof["screen_token"]
        income_repo.insert_admin_income_notification(
            entry_id,
            operator_id,
            f"Долет · {op_name} -> {model_name} · {entry_subtype or entry_type} · ${amount:.2f}",
            f"{op_name} внес долет по модели {model_name}",
            json.dumps(payload),
        )
        _notify_admins_bot(
            f"Долет · {op_name} -> {model_name} · {entry_subtype or entry_type} · ${amount:.2f}",
            f"{op_name} внес долет по модели {model_name}",
            payload,
        )

    return _jsonify({"ok": True, "entry": entry})


@api_miniapp.route("/income/<entry_id>/cancel", methods=["POST"])
@require_auth
def cancel_income(entry_id):
    d = request.get_json(silent=True) or {}
    comment = (d.get("comment") or "").strip()
    entry = income_repo.get_income_entry(entry_id)
    if not entry:
        return _jsonify({"ok": False, "error": "not found"}, 404)
    if not g.is_admin and _str(entry["operator_id"]) != g.operator_id:
        return _jsonify({"ok": False, "error": "forbidden"}, 403)
    if entry["status"] not in ("pending_admin", "approved"):
        return _jsonify({"ok": False, "error": "cannot cancel"}, 400)

    income_repo.set_income_status(entry_id, "cancel_requested")
    income_repo.insert_income_event(entry_id, g.user_id, "cancel_requested", comment)

    model = income_repo.get_model_name(_str(entry["model_id"]))
    op_data = _operator_telegram_info(_str(entry["operator_id"]))
    entry_meta = entry.get("meta_json") or {}
    entry_note = (entry_meta.get("note") or "").strip()
    payload = {
        "entry_id": _str(entry["id"]),
        "operator_id": _str(entry["operator_id"]),
        "amount": float(entry.get("amount") or 0),
        "model": (model or {}).get("name") or "—",
        "type": entry.get("entry_type") or "",
        "subtype": entry.get("entry_subtype") or "",
        "cancel": True,
        "comment": comment,
        "previous_status": entry.get("status") or "approved",
        "operator_tg_id": op_data.get("telegram_id"),
        "operator_username": op_data.get("username"),
        "target": "admin",
        "require_action": True,
        "kind": "cancel_request",
    }
    if entry_note:
        payload["note"] = entry_note
    proof = (entry_meta.get("proof") or {})
    if proof.get("screen_token"):
        payload["screen_token"] = proof.get("screen_token")
    income_repo.insert_admin_income_notification(
        _str(entry["id"]),
        _str(entry["operator_id"]),
        f"Запрос на отмену · {(model or {}).get('name') or '—'} · ${float(entry.get('amount') or 0):.2f}",
        f"{op_data.get('display_name') or 'Оператор'} запросил отмену платежа",
        json.dumps(payload),
    )
    _notify_admins_bot(
        f"Запрос на отмену · {(model or {}).get('name') or '—'} · ${float(entry.get('amount') or 0):.2f}",
        f"{op_data.get('display_name') or 'Оператор'} запросил отмену платежа",
        payload,
    )
    return _jsonify({"ok": True})


# ══════════════════════════════════════════════════════════════════════════════
# ADMIN NOTIFICATIONS
# ══════════════════════════════════════════════════════════════════════════════

@api_miniapp.route("/admin/notifications", methods=["GET"])
@require_admin
def admin_notifications():
    status_filter = request.args.get("status", "new")
    settings = _admin_settings_for_user()
    payload, status = admin_notifications_payload(status_filter, settings)
    return _jsonify(payload, status)


@api_miniapp.route("/admin/notifications/history", methods=["GET"])
@require_admin
def admin_notifications_history():
    date_from = (request.args.get("date_from") or "").strip()
    date_to = (request.args.get("date_to") or date_from).strip()
    kind = (request.args.get("kind") or "all").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return _jsonify({"ok": False, "error": "invalid_date_from"}, 400)
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return _jsonify({"ok": False, "error": "invalid_date_to"}, 400)
    if kind not in {"all", "standard", "alt", "kpi", "late", "cancel"}:
        return _jsonify({"ok": False, "error": "invalid_kind"}, 400)

    kind_sql = ""
    if kind == "standard":
        kind_sql = "AND COALESCE(n.payload_json->>'type','')='standard' AND COALESCE(n.payload_json->>'cancel','false') <> 'true'"
    elif kind == "alt":
        kind_sql = "AND COALESCE(n.payload_json->>'type','')='alt' AND COALESCE(n.payload_json->>'cancel','false') <> 'true'"
    elif kind == "kpi":
        kind_sql = (
            "AND (COALESCE(n.payload_json->>'kind','') IN ('kpi_info','kpi_review') "
            "OR COALESCE(n.payload_json->>'type','')='kpi')"
        )
    elif kind == "late":
        kind_sql = "AND COALESCE(n.payload_json->>'late_income','false')='true'"
    elif kind == "cancel":
        kind_sql = "AND COALESCE(n.payload_json->>'kind','')='cancel_history'"

    notif_rows = pg_fetch(
        f"""SELECT n.*, o.display_name AS operator_name
            FROM admin_notifications n
            LEFT JOIN operators o ON o.id = n.operator_id
            WHERE n.type = 'payment_confirmation'
              AND COALESCE(n.payload_json->>'target','admin') = 'admin'
              AND n.related_entity_type <> 'shift_submission'
              AND COALESCE(n.payload_json->>'kind','') <> 'shift_request'
              AND (
                COALESCE(n.payload_json->>'cancel','false') <> 'true'
                OR COALESCE(n.payload_json->>'kind','')='cancel_history'
              )
              AND n.created_at::date BETWEEN %s::date AND %s::date
              {kind_sql}
            ORDER BY n.created_at DESC
            LIMIT 500""",
        (date_from, date_to),
    )
    income_kind_sql = ""
    if kind == "standard":
        income_kind_sql = "AND ie.entry_type='standard'"
    elif kind == "alt":
        income_kind_sql = "AND ie.entry_type='alt'"
    elif kind == "kpi":
        income_kind_sql = "AND ie.entry_type='kpi'"
    elif kind == "late":
        income_kind_sql = "AND COALESCE(ie.meta_json->>'late_income','false')='true'"
    elif kind == "cancel":
        income_kind_sql = "AND false"

    income_rows = pg_fetch(
        f"""SELECT ie.id,
                  ie.operator_id,
                  ie.status,
                  ie.created_at,
                  ie.updated_at,
                  ie.occurred_at,
                  ie.entry_type,
                  ie.entry_subtype,
                  ie.amount,
                  ie.meta_json,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id AS operator_tg_id,
                  u.username AS operator_username,
                  m.name AS model_name
           FROM income_entries ie
           JOIN operators o ON o.id=ie.operator_id
           JOIN app_users u ON u.id=o.user_id
           JOIN models m ON m.id=ie.model_id
           WHERE ie.created_at::date BETWEEN %s::date AND %s::date
             {income_kind_sql}
           ORDER BY ie.created_at DESC
           LIMIT 500""",
        (date_from, date_to),
    )
    notif_income_ids = {
        _str((r.get("payload_json") or {}).get("entry_id") or r.get("related_entity_id") or "")
        for r in notif_rows
        if r.get("related_entity_type") == "income_entry" or (r.get("payload_json") or {}).get("entry_id")
    }
    synthetic = []
    for r in income_rows:
        entry_id = _str(r.get("id"))
        if entry_id in notif_income_ids:
            continue
        meta = r.get("meta_json") or {}
        proof = meta.get("proof") or {}
        payload = {
            "entry_id": entry_id,
            "amount": float(r.get("amount") or 0),
            "model": r.get("model_name") or "—",
            "type": r.get("entry_type") or "standard",
            "subtype": r.get("entry_subtype") or "",
            "operator_tg_id": r.get("operator_tg_id"),
            "operator_username": r.get("operator_username"),
            "target": "admin",
            "require_action": False,
            "kind": "income_record",
        }
        if meta.get("note"):
            payload["note"] = meta.get("note")
        if meta.get("requisite"):
            payload["requisite"] = meta.get("requisite")
        if meta.get("late_income"):
            payload["late_income"] = True
            payload["late_income_occurred_at"] = meta.get("late_income_occurred_at")
        if proof.get("screen_token"):
            payload["screen_token"] = proof.get("screen_token")
        synthetic.append({
            "id": f"income:{entry_id}",
            "type": "payment_confirmation",
            "related_entity_type": "income_entry",
            "related_entity_id": entry_id,
            "operator_id": r.get("operator_id"),
            "status": r.get("status") or "approved",
            "title": "Доход",
            "body": "Запись дохода",
            "payload_json": payload,
            "created_at": r.get("created_at"),
            "resolved_at": r.get("updated_at"),
            "operator_name": r.get("operator_name"),
        })
    rows = sorted([*notif_rows, *synthetic], key=lambda x: x.get("created_at") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)[:500]
    return _jsonify({"ok": True, "notifications": rows})


@api_miniapp.route("/admin/notifications/<notif_id>/approve", methods=["POST"])
@require_admin
def approve_notification(notif_id):
    denied = _require_admin_can_approve()
    if denied:
        return denied
    payload, status = approve_notification_payload(
        notif_id=notif_id,
        user_id=g.user_id,
        tg_id=g.tg_id,
        resolve_shift_submission_fn=_resolve_shift_submission,
        insert_operator_notification_fn=_insert_operator_notification,
        maybe_send_goal_milestone_fn=_maybe_send_goal_milestone_bot,
        cleanup_screen_token_fn=_cleanup_screen_token,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/admin/notifications/<notif_id>/reject", methods=["POST"])
@require_admin
def reject_notification(notif_id):
    denied = _require_admin_can_approve()
    if denied:
        return denied
    payload, status = reject_notification_payload(
        notif_id=notif_id,
        data=request.get_json(silent=True) or {},
        user_id=g.user_id,
        tg_id=g.tg_id,
        resolve_shift_submission_fn=_resolve_shift_submission,
        insert_operator_notification_fn=_insert_operator_notification,
        cleanup_screen_token_fn=_cleanup_screen_token,
        to_str_fn=_str,
    )
    return _jsonify(payload, status)


@api_miniapp.route("/admin/notifications/<notif_id>/dismiss", methods=["POST"])
@require_admin
def dismiss_notification(notif_id):
    payload, status = dismiss_admin_notification_payload(notif_id)
    return _jsonify(payload, status)


@api_miniapp.route("/operator/notifications", methods=["GET"])
@require_auth
def operator_notifications():
    status_filter = request.args.get("status", "all")
    payload, status = operator_notifications_payload(bool(g.is_admin), g.operator_id, status_filter)
    return _jsonify(payload, status)


@api_miniapp.route("/operator/notifications/history", methods=["GET"])
@require_auth
def operator_notifications_history():
    if g.is_admin or not g.operator_id:
        return _jsonify({"ok": False, "error": "forbidden"}, 403)
    date_from = (request.args.get("date_from") or "").strip()
    date_to = (request.args.get("date_to") or date_from).strip()
    kind = (request.args.get("kind") or "all").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return _jsonify({"ok": False, "error": "invalid_date_from"}, 400)
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return _jsonify({"ok": False, "error": "invalid_date_to"}, 400)
    if kind not in {"all", "standard", "alt", "kpi", "late", "cancel"}:
        return _jsonify({"ok": False, "error": "invalid_kind"}, 400)

    kind_sql = ""
    if kind == "standard":
        kind_sql = "AND COALESCE(n.payload_json->>'type','')='standard' AND COALESCE(n.payload_json->>'cancel','false') <> 'true'"
    elif kind == "alt":
        kind_sql = "AND COALESCE(n.payload_json->>'type','')='alt' AND COALESCE(n.payload_json->>'cancel','false') <> 'true'"
    elif kind == "kpi":
        kind_sql = (
            "AND (COALESCE(n.payload_json->>'kind','') IN ('kpi_info','kpi_review') "
            "OR COALESCE(n.payload_json->>'type','')='kpi')"
        )
    elif kind == "late":
        kind_sql = "AND COALESCE(n.payload_json->>'late_income','false')='true'"
    elif kind == "cancel":
        kind_sql = "AND COALESCE(n.payload_json->>'kind','')='cancel_history'"

    notif_rows = pg_fetch(
        f"""SELECT n.*, o.display_name AS operator_name
            FROM admin_notifications n
            LEFT JOIN operators o ON o.id = n.operator_id
            WHERE n.type = 'payment_confirmation'
              AND n.operator_id = %s
              AND COALESCE(n.payload_json->>'target','admin') = 'admin'
              AND n.related_entity_type <> 'shift_submission'
              AND COALESCE(n.payload_json->>'kind','') <> 'shift_request'
              AND (
                COALESCE(n.payload_json->>'cancel','false') <> 'true'
                OR COALESCE(n.payload_json->>'kind','')='cancel_history'
              )
              AND n.created_at::date BETWEEN %s::date AND %s::date
              {kind_sql}
            ORDER BY n.created_at DESC
            LIMIT 500""",
        (g.operator_id, date_from, date_to),
    )

    income_kind_sql = ""
    if kind == "standard":
        income_kind_sql = "AND ie.entry_type='standard'"
    elif kind == "alt":
        income_kind_sql = "AND ie.entry_type='alt'"
    elif kind == "kpi":
        income_kind_sql = "AND ie.entry_type='kpi'"
    elif kind == "late":
        income_kind_sql = "AND COALESCE(ie.meta_json->>'late_income','false')='true'"
    elif kind == "cancel":
        income_kind_sql = "AND false"

    income_rows = pg_fetch(
        f"""SELECT ie.id,
                  ie.operator_id,
                  ie.status,
                  ie.created_at,
                  ie.updated_at,
                  ie.occurred_at,
                  ie.entry_type,
                  ie.entry_subtype,
                  ie.amount,
                  ie.meta_json,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id AS operator_tg_id,
                  u.username AS operator_username,
                  m.name AS model_name
           FROM income_entries ie
           JOIN operators o ON o.id=ie.operator_id
           JOIN app_users u ON u.id=o.user_id
           JOIN models m ON m.id=ie.model_id
           WHERE ie.operator_id=%s
             AND ie.created_at::date BETWEEN %s::date AND %s::date
             {income_kind_sql}
           ORDER BY ie.created_at DESC
           LIMIT 500""",
        (g.operator_id, date_from, date_to),
    )
    notif_income_ids = {
        _str((r.get("payload_json") or {}).get("entry_id") or r.get("related_entity_id") or "")
        for r in notif_rows
        if r.get("related_entity_type") == "income_entry" or (r.get("payload_json") or {}).get("entry_id")
    }
    synthetic = []
    for r in income_rows:
        entry_id = _str(r.get("id"))
        if entry_id in notif_income_ids:
            continue
        meta = r.get("meta_json") or {}
        proof = meta.get("proof") or {}
        payload = {
            "entry_id": entry_id,
            "amount": float(r.get("amount") or 0),
            "model": r.get("model_name") or "—",
            "type": r.get("entry_type") or "standard",
            "subtype": r.get("entry_subtype") or "",
            "operator_tg_id": r.get("operator_tg_id"),
            "operator_username": r.get("operator_username"),
            "target": "admin",
            "require_action": False,
            "kind": "income_record",
        }
        if meta.get("note"):
            payload["note"] = meta.get("note")
        if meta.get("requisite"):
            payload["requisite"] = meta.get("requisite")
        if meta.get("late_income"):
            payload["late_income"] = True
            payload["late_income_occurred_at"] = meta.get("late_income_occurred_at")
        if proof.get("screen_token"):
            payload["screen_token"] = proof.get("screen_token")
        synthetic.append({
            "id": f"income:{entry_id}",
            "type": "payment_confirmation",
            "related_entity_type": "income_entry",
            "related_entity_id": entry_id,
            "operator_id": r.get("operator_id"),
            "status": r.get("status") or "approved",
            "title": "Доход",
            "body": "Запись дохода",
            "payload_json": payload,
            "created_at": r.get("created_at"),
            "resolved_at": r.get("updated_at"),
            "operator_name": r.get("operator_name"),
        })
    rows = sorted([*notif_rows, *synthetic], key=lambda x: x.get("created_at") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)[:500]
    return _jsonify({"ok": True, "notifications": rows})


@api_miniapp.route("/operator/notifications/<notif_id>/read", methods=["POST"])
@require_auth
def operator_notification_read(notif_id):
    payload, status = read_operator_notification_payload(bool(g.is_admin), g.operator_id, notif_id)
    return _jsonify(payload, status)


@api_miniapp.route("/operator/notifications/read-all", methods=["POST"])
@require_auth
def operator_notifications_read_all():
    payload, status = read_all_operator_notifications_payload(bool(g.is_admin), g.operator_id)
    return _jsonify(payload, status)


# ══════════════════════════════════════════════════════════════════════════════
# ADMIN USER MANAGEMENT
# ══════════════════════════════════════════════════════════════════════════════

@api_miniapp.route("/admin/users", methods=["GET"])
@require_admin
def list_users():
    users = pg_fetch(
        """SELECT u.id, u.telegram_id, u.role, u.display_name, u.username, u.photo_url,
                  u.avatar_color, u.other_contact, u.note, u.status, u.created_at,
                  COALESCE(s.notifications_enabled, true) AS admin_notifications_enabled,
                  COALESCE(s.can_approve, true) AS admin_can_approve
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           ORDER BY u.created_at"""
    )
    return _jsonify({"ok": True, "users": users})


@api_miniapp.route("/admin/users", methods=["POST"])
@require_admin
def add_user():
    """Добавить пользователя (оператор или админ) — можно из профиля оператора."""
    d         = request.get_json(silent=True) or {}
    tg_id     = d.get("telegram_id")
    role      = d.get("role", "operator")
    name      = _clean_name(d.get("display_name"))
    if tg_id is None:
        return _jsonify({"ok": False, "error": "telegram_id required"}, 400)
    try:
        tg_id_int = int(tg_id)
    except Exception:
        return _jsonify({"ok": False, "error": "telegram_id required"}, 400)
    tg_profile = _fetch_telegram_user_profile(tg_id_int) or {}
    tg_name = _clean_name(tg_profile.get("display_name"))
    tg_username = _clean_username(tg_profile.get("username"))
    tg_photo_url = (tg_profile.get("photo_url") or "").strip()

    if role not in ("admin", "operator"):
        return _jsonify({"ok": False, "error": "invalid role"}, 400)

    existing = pg_one("SELECT * FROM app_users WHERE telegram_id = %s", (tg_id_int,))
    if existing and existing.get("role") != role:
        if role == "admin":
            op_exists = pg_one(
                "SELECT id FROM operators WHERE user_id=%s AND is_active=true",
                (_str(existing["id"]),),
            )
            if op_exists:
                return _jsonify({
                    "ok": False,
                    "error": "admin_conflict_operator_exists",
                    "message": "Этот Telegram ID уже назначен оператором. Сначала удалите его из операторов.",
                }, 409)
        if role == "operator" and existing.get("role") == "admin":
            return _jsonify({
                "ok": False,
                "error": "operator_conflict_admin_exists",
                "message": "Этот Telegram ID уже назначен администратором. Сначала удалите его из админов.",
            }, 409)
    resolved_name = name or tg_name or _clean_name(existing.get("display_name") if existing else "") or f"id:{tg_id_int}"
    resolved_username = tg_username or _clean_username(existing.get("username") if existing else "") or None

    if existing:
        user = pg_exec(
            """UPDATE app_users
               SET role=%s,
                   status='active',
                   display_name=%s,
                   username=%s,
                   photo_url=COALESCE(NULLIF(%s,''), photo_url),
                   updated_at=now()
               WHERE telegram_id=%s
               RETURNING *""",
            (role, resolved_name, resolved_username, tg_photo_url, tg_id_int),
        )
    else:
        user = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, photo_url, status)
               VALUES (%s, %s, %s, %s, %s, 'active')
               RETURNING *""",
            (tg_id_int, role, resolved_name, resolved_username, tg_photo_url or None),
        )
    if role == "admin":
        pg_exec(
            """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, updated_by_user_id)
               VALUES (%s, true, true, %s)
               ON CONFLICT (user_id) DO UPDATE
               SET updated_at=now()""",
            (_str(user["id"]), _str(g.user_id)),
        )
    return _jsonify({"ok": True, "user": user})


@api_miniapp.route("/admin/users/<user_id>", methods=["DELETE"])
@require_admin
def delete_admin_user(user_id):
    user = pg_one("SELECT * FROM app_users WHERE id = %s", (user_id,))
    if not user:
        return _jsonify({"ok": False, "error": "not_found"}, 404)
    if user.get("role") != "admin":
        return _jsonify({"ok": False, "error": "not_admin_user"}, 400)
    if _str(user.get("id")) == _str(g.user_id):
        return _jsonify({
            "ok": False,
            "error": "cannot_delete_self",
            "message": "Нельзя удалить самого себя из админов.",
        }, 400)
    operator = pg_one(
        "SELECT id FROM operators WHERE user_id=%s AND is_active=true",
        (user_id,),
    )
    if operator:
        pg_exec(
            "UPDATE app_users SET role='operator', status='active', updated_at=now() WHERE id=%s",
            (user_id,),
        )
    else:
        pg_exec(
            "UPDATE app_users SET role='operator', status='disabled', updated_at=now() WHERE id=%s",
            (user_id,),
        )
    return _jsonify({"ok": True})


@api_miniapp.route("/admin/users/<user_id>", methods=["PUT"])
@require_admin
def update_admin_user(user_id):
    user = pg_one("SELECT * FROM app_users WHERE id = %s", (user_id,))
    if not user:
        return _jsonify({"ok": False, "error": "not_found"}, 404)
    if user.get("role") != "admin":
        return _jsonify({"ok": False, "error": "not_admin_user"}, 400)

    d = request.get_json(silent=True) or {}
    fields = []
    vals = []
    if "display_name" in d:
        fields.append("display_name=%s")
        vals.append(_clean_name(d.get("display_name")) or user.get("display_name") or "Администратор")
    if "avatar_color" in d:
        fields.append("avatar_color=%s")
        vals.append((d.get("avatar_color") or "").strip() or user.get("avatar_color") or "#2563eb")
    if "other_contact" in d:
        fields.append("other_contact=%s")
        vals.append((d.get("other_contact") or "").strip() or None)
    if "note" in d:
        fields.append("note=%s")
        vals.append((d.get("note") or "").strip() or None)
    if "admin_notifications_enabled" in d or "admin_can_approve" in d:
        cur_settings = _admin_settings_for_user(user_id)
        notifications_enabled = bool(d.get("admin_notifications_enabled", cur_settings.get("notifications_enabled", True)))
        can_approve = bool(d.get("admin_can_approve", cur_settings.get("can_approve", True)))
        pg_exec(
            """INSERT INTO miniapp_admin_settings (user_id, notifications_enabled, can_approve, updated_by_user_id)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (user_id) DO UPDATE
               SET notifications_enabled=EXCLUDED.notifications_enabled,
                   can_approve=EXCLUDED.can_approve,
                   updated_at=now(),
                   updated_by_user_id=EXCLUDED.updated_by_user_id""",
            (user_id, notifications_enabled, can_approve, _str(g.user_id)),
        )
    if not fields:
        updated = pg_one(
            """SELECT u.*, COALESCE(s.notifications_enabled, true) AS admin_notifications_enabled,
                      COALESCE(s.can_approve, true) AS admin_can_approve
               FROM app_users u
               LEFT JOIN miniapp_admin_settings s ON s.user_id=u.id
               WHERE u.id=%s""",
            (user_id,),
        )
        return _jsonify({"ok": True, "user": updated})

    vals.append(user_id)
    updated = pg_exec(
        f"UPDATE app_users SET {','.join(fields)}, updated_at=now() WHERE id=%s RETURNING *",
        vals,
    )
    updated = pg_one(
        """SELECT u.*, COALESCE(s.notifications_enabled, true) AS admin_notifications_enabled,
                  COALESCE(s.can_approve, true) AS admin_can_approve
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id=u.id
           WHERE u.id=%s""",
        (user_id,),
    ) or updated
    return _jsonify({"ok": True, "user": updated})
