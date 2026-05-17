import os
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from app.db.miniapp_migrations import run_migrations
from app.db.pg import close_pool


if __name__ == "__main__":
    run_migrations()
    close_pool()
    print("miniapp migrations ok")
