"""Flask entry point for the Telegram Mini App."""
import os
from dotenv import load_dotenv
from flask import Flask, make_response, render_template

from app.web.api_miniapp import api_miniapp

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("WEB_SECRET", "of_web_2026_secret")
app.register_blueprint(api_miniapp)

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


if __name__ == "__main__":
    from app.db.miniapp_migrations import run_migrations

    run_migrations()
    port = int(os.getenv("WEB_PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
