"""Flask web server entry point for the Telegram Mini App."""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

from dotenv import load_dotenv

load_dotenv(os.path.join(ROOT, ".env"))

from app.db.miniapp_migrations import run_migrations
from app.web.web import app

app.template_folder = os.path.join(ROOT, "templates")

if __name__ == "__main__":
    run_migrations()
    port = int(os.getenv("WEB_PORT", "5000"))
    app.run(host="0.0.0.0", port=port, threaded=True)
