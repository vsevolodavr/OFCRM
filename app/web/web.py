"""Flask entry point for the Telegram Mini App."""
import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, make_response, redirect, render_template, request, url_for
from werkzeug.middleware.proxy_fix import ProxyFix

from app.web.api_miniapp import api_miniapp
from app.web.routes.payroll_routes import warm_payroll_cache_background
from app.web.snapshot_cache import maybe_serve_snapshot, store_snapshot, warm_snapshots_background
from app.web.miniapp_auth import (
    clear_miniapp_session,
    establish_browser_session_from_bot_token,
    establish_browser_session_from_telegram_login,
    get_telegram_login_bot_username,
    sanitize_next_path,
)

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("WEB_SECRET", "of_web_2026_secret")
app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)
app.before_request(maybe_serve_snapshot)
app.after_request(store_snapshot)
app.register_blueprint(api_miniapp)


def _mini_app_version() -> str:
    base = os.getenv("MINI_APP_VERSION", "").strip()
    root = Path(__file__).resolve().parents[2]
    candidates = [
        root / "app" / "web" / "static" / "miniapp" / "actions" / "dataActions.js",
        root / "app" / "web" / "static" / "miniapp" / "views" / "admin" / "AdminAnalyticsView.js",
        root / "app" / "web" / "static" / "miniapp" / "router.js",
    ]
    try:
        stamp = max(int(p.stat().st_mtime) for p in candidates if p.exists())
    except ValueError:
        stamp = 0
    return f"{base}-{stamp}" if base and stamp else (base or str(stamp or ""))

if os.getenv("PAYROLL_WARM_CACHE", "1") != "0":
    warm_payroll_cache_background(delay=float(os.getenv("PAYROLL_WARM_CACHE_DELAY", "4")))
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
    return render_template(
        "telegram_login.html",
        bot_username=bot_username,
        telegram_bot_id=_telegram_bot_id(),
        callback_url=callback_url,
        next_path=next_path,
        error_code=(request.args.get("error") or "").strip(),
        logged_out=request.args.get("logged_out") == "1",
    )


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
    token = (request.args.get("token") or "").strip()
    ok, err, _status = establish_browser_session_from_bot_token(token)
    if not ok:
        return redirect(url_for("telegram_login", next=next_path, error=err))
    return redirect(next_path)


@app.route("/auth/logout", methods=["GET", "POST"])
def auth_logout():
    clear_miniapp_session()
    return redirect(url_for("telegram_login", logged_out=1))


if __name__ == "__main__":
    from app.db.miniapp_migrations import run_migrations

    run_migrations()
    port = int(os.getenv("WEB_PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
