"""Flask entry point for the Telegram Mini App."""
import logging
import secrets
import os
import time
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from flask import Flask, g, jsonify, make_response, redirect, render_template, request, session, url_for
from werkzeug.middleware.proxy_fix import ProxyFix

from app.db.pg import DBUnavailableError, pg_one
from app.web.api_miniapp import api_miniapp
from app.web.common.timing import attach_server_timing
from app.web.routes.payroll_routes import warm_payroll_cache_background
from app.web.snapshot_cache import maybe_serve_snapshot, store_snapshot, warm_snapshots_background
from app.web.miniapp_auth import (
    clear_miniapp_session,
    establish_browser_session_from_telegram_login,
    get_telegram_login_bot_username,
    sanitize_next_path,
    apply_miniapp_session,
    clear_view_as_session_flags,
    resolve_miniapp_access,
)
from app.services.web_login_challenge_service import (
    approve_challenge,
    claim_challenge,
    create_challenge,
    deny_challenge,
    get_challenge,
)

load_dotenv()

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)
if not logger.handlers:
    logger.addHandler(logging.StreamHandler())
logger.propagate = False

app = Flask(__name__)
app.secret_key = os.getenv("WEB_SECRET", "of_web_2026_secret")
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=os.getenv("SESSION_COOKIE_SECURE", "1") != "0",
    SESSION_COOKIE_SAMESITE="Lax",
)
app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)


def _start_request_timing():
    g.request_id = uuid4().hex[:16]
    g.request_started_at = time.perf_counter()


def _finish_request_timing(response):
    started_at = getattr(g, "request_started_at", None)
    duration_ms = (time.perf_counter() - started_at) * 1000 if started_at else 0.0
    response.headers["X-Request-ID"] = getattr(g, "request_id", "")
    attach_server_timing(response, {
        "request": duration_ms,
        "db": getattr(g, "db_time_ms", 0.0),
        "db_pool": getattr(g, "db_pool_wait_ms", 0.0),
    })
    logger.info(
        "request path=%s status=%s duration_ms=%.1f db_ms=%.1f db_pool_ms=%.1f db_queries=%d request_id=%s",
        request.path or "/",
        response.status_code,
        duration_ms,
        getattr(g, "db_time_ms", 0.0),
        getattr(g, "db_pool_wait_ms", 0.0),
        int(getattr(g, "db_query_count", 0)),
        getattr(g, "request_id", ""),
    )
    return response


def _no_store_json(payload, status):
    response = make_response(jsonify(payload), status)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.route("/health", methods=["GET"])
def health():
    return _no_store_json({"ok": True, "service": "of_web"}, 200)


@app.route("/ready", methods=["GET"])
def ready():
    try:
        pg_one("SELECT 1 AS ok")
    except Exception:
        logger.warning("readiness database check failed")
        return _no_store_json({"ok": False, "service": "of_web", "database": False}, 503)
    return _no_store_json({"ok": True, "service": "of_web", "database": True}, 200)


@app.errorhandler(DBUnavailableError)
def database_unavailable(_error):
    return _no_store_json({"ok": False, "error": "database_unavailable"}, 503)


app.before_request(_start_request_timing)
app.before_request(maybe_serve_snapshot)
app.after_request(store_snapshot)
app.after_request(_finish_request_timing)
from app.web.project_create import project_create

app.register_blueprint(api_miniapp)
app.register_blueprint(project_create)


def _mini_app_version() -> str:
    base = os.getenv("MINI_APP_VERSION", "").strip()
    static_root = Path(__file__).resolve().parent / "static" / "miniapp"
    try:
        stamp = max(
            int(p.stat().st_mtime)
            for p in static_root.rglob("*")
            if p.suffix in {".js", ".css"}
        )
    except ValueError:
        stamp = 0
    return f"{base}-{stamp}-od21" if base and stamp else (base or str(stamp or "od21"))

if os.getenv("PAYROLL_WARM_CACHE", "1") != "0":
    warm_payroll_cache_background(delay=float(os.getenv("PAYROLL_WARM_CACHE_DELAY", "4")), full=True)
if os.getenv("MINIAPP_SNAPSHOT_CACHE", "1") != "0":
    warm_snapshots_background(delay=float(os.getenv("MINIAPP_SNAPSHOT_WARM_DELAY", "3")))


def _telegram_bot_id() -> str:
    bot_id = (os.getenv("BOT_TOKEN", "").strip().split(":", 1)[0] or "").strip()
    return bot_id if bot_id.isdigit() else ""


def _external_https_url(endpoint: str, **values) -> str:
    return url_for(endpoint, _external=True, _scheme="https", **values)

@app.route("/")
def index():
    return miniapp()


@app.route("/miniapp")
def miniapp():
    resp = make_response(render_template("miniapp.html", mini_app_version=_mini_app_version()))
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp


@app.route("/auth/telegram")
def telegram_login():
    next_path = sanitize_next_path(request.args.get("next"))
    bot_username = get_telegram_login_bot_username()
    callback_url = _external_https_url("telegram_login_callback", next=next_path)
    response = make_response(render_template(
        "telegram_login.html",
        bot_username=bot_username,
        telegram_bot_id=_telegram_bot_id(),
        callback_url=callback_url,
        next_path=next_path,
        csrf_token=session.setdefault("web_login_csrf", secrets.token_urlsafe(24)),
        error_code=(request.args.get("error") or "").strip(),
        logged_out=request.args.get("logged_out") == "1",
    ))
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    return response


@app.route("/auth/telegram/callback")
def telegram_login_callback():
    next_path = sanitize_next_path(request.args.get("next"))
    ok, err, _status = establish_browser_session_from_telegram_login(request.args.to_dict(flat=True))
    if not ok:
        return redirect(url_for("telegram_login", next=next_path, error=err))
    return redirect(next_path)


@app.route("/auth/bot-login")
def bot_login_callback():
    next_path = sanitize_next_path(request.args.get("next"))
    return redirect(url_for("telegram_login", next=next_path, error="legacy_login_link"))


def _web_login_internal_authorized() -> bool:
    expected = os.getenv("WEB_LOGIN_INTERNAL_SECRET", "").strip()
    provided = request.headers.get("X-Web-Secret", "").strip()
    return bool(expected and provided and secrets.compare_digest(provided, expected))


@app.route("/web/login/start", methods=["POST"])
def web_login_start():
    csrf = request.headers.get("X-CSRF-Token", "")
    if not csrf or not secrets.compare_digest(csrf, str(session.get("web_login_csrf") or "")):
        return _no_store_json({"ok": False, "error": "csrf_invalid"}, 403)
    payload = create_challenge(
        user_agent=request.headers.get("User-Agent", ""),
        ip_address=request.remote_addr or "",
    )
    username = get_telegram_login_bot_username()
    deep_link = f"https://t.me/{username}?start=wl_{payload['token']}" if username else ""
    return _no_store_json(
        {
            "ok": True,
            "challenge_id": payload["challenge_id"],
            "token": payload["token"],
            "expires_at": payload["expires_at"].isoformat(),
            "deep_link": deep_link,
            "csrf_token": session.setdefault("web_login_csrf", secrets.token_urlsafe(24)),
        },
        201,
    )


@app.route("/web/login/status", methods=["GET"])
def web_login_status():
    challenge = get_challenge(request.args.get("token", ""))
    if not challenge:
        return _no_store_json({"ok": False, "status": "expired"}, 404)
    return _no_store_json({"ok": True, "status": challenge["status"]}, 200)


@app.route("/web/login/claim", methods=["POST"])
def web_login_claim():
    csrf = request.headers.get("X-CSRF-Token", "")
    if not csrf or not secrets.compare_digest(csrf, str(session.get("web_login_csrf") or "")):
        return _no_store_json({"ok": False, "error": "csrf_invalid"}, 403)
    token = str((request.get_json(silent=True) or {}).get("token") or "").strip()
    identity = claim_challenge(token)
    if not identity:
        return _no_store_json({"ok": False, "error": "challenge_not_approved"}, 409)
    tg_id = int(identity.get("telegram_id") or 0)
    ok, user, operator, is_admin, err, status = resolve_miniapp_access(tg_id)
    if not ok:
        return _no_store_json({"ok": False, "error": err}, status)
    clear_view_as_session_flags()
    apply_miniapp_session(tg_id, user, operator, is_admin, auth_source="browser_bot")
    session.pop("web_login_csrf", None)
    return _no_store_json({"ok": True, "redirect": "/miniapp"}, 200)


@app.route("/internal/web-login/approve", methods=["POST"])
def internal_web_login_approve():
    if not _web_login_internal_authorized():
        return _no_store_json({"ok": False, "error": "unauthorized"}, 401)
    payload = request.get_json(silent=True) or {}
    tg_id = int(payload.get("id") or 0)
    ok, _user, _operator, _is_admin, err, status = resolve_miniapp_access(tg_id)
    if not ok:
        return _no_store_json({"ok": False, "error": err}, status)
    telegram_user = {
        "id": tg_id,
        "username": payload.get("username"),
        "display_name": payload.get("display_name"),
    }
    approved, error = approve_challenge(payload.get("token", ""), telegram_user)
    return _no_store_json({"ok": approved, "error": error} if not approved else {"ok": True}, 409 if not approved else 200)


@app.route("/internal/web-login/deny", methods=["POST"])
def internal_web_login_deny():
    if not _web_login_internal_authorized():
        return _no_store_json({"ok": False, "error": "unauthorized"}, 401)
    payload = request.get_json(silent=True) or {}
    denied, error = deny_challenge(payload.get("token", ""))
    return _no_store_json({"ok": denied, "error": error} if not denied else {"ok": True}, 409 if not denied else 200)


@app.route("/auth/logout", methods=["GET", "POST"])
def auth_logout():
    clear_miniapp_session()
    return redirect(url_for("telegram_login", logged_out=1))


if __name__ == "__main__":
    from app.db.miniapp_migrations import run_migrations

    run_migrations()
    port = int(os.getenv("WEB_PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
