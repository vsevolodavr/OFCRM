"""Flask entry point for the Telegram Mini App."""
import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, make_response, render_template, send_from_directory

from app.web.api_miniapp import api_miniapp
from app.plugins.telegram_aggregator.live_worker import start_background_worker
from app.plugins.telegram_aggregator.media_storage import media_root

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("WEB_SECRET", "of_web_2026_secret")
app.register_blueprint(api_miniapp)
if os.getenv("TG_AGG_DISABLE_BACKGROUND_WORKER", "0") != "1":
    start_background_worker()


@app.route("/")
def index():
    return miniapp()


@app.route("/miniapp")
def miniapp():
    resp = make_response(render_template("miniapp.html", mini_app_version=os.getenv("MINI_APP_VERSION", "")))
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp


@app.route("/telegram-aggregator")
def telegram_aggregator():
    resp = make_response(render_template("telegram_aggregator.html"))
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp


@app.route("/telegram-aggregator/avatars/<path:filename>")
def telegram_aggregator_avatar(filename):
    root = Path(os.getenv("TG_AGG_AVATAR_DIR", Path.cwd() / "storage" / "telegram_aggregator" / "avatars"))
    return send_from_directory(root, filename)


@app.route("/telegram-aggregator/media/<path:filename>")
def telegram_aggregator_media(filename):
    return send_from_directory(media_root(), filename)


if __name__ == "__main__":
    from app.db.miniapp_migrations import run_migrations

    run_migrations()
    port = int(os.getenv("WEB_PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
