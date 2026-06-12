"""
Единая точка загрузки настроек. Всё, что относится к .env / константам окружения —
должно жить здесь. Больше нигде os.getenv() быть не должно.
"""
import os
from dotenv import load_dotenv

load_dotenv()


def _parse_ids(raw: str) -> list[int]:
    return [int(x) for x in raw.split(",") if x.strip()]


# ── Telegram ──────────────────────────────────────────────────────────────────
BOT_TOKEN    = os.getenv("BOT_TOKEN", "")
SUPER_ADMINS = _parse_ids(os.getenv("SUPER_ADMIN_IDS", ""))

# ── База данных ───────────────────────────────────────────────────────────────
DATABASE_URL = os.getenv("DATABASE_URL", "")
PG_POOL_MIN = int(os.getenv("PG_POOL_MIN", "1") or 1)
PG_POOL_MAX = int(os.getenv("PG_POOL_MAX", "10") or 10)

# ── Веб ───────────────────────────────────────────────────────────────────────
WEB_HOST   = os.getenv("WEB_HOST", "0.0.0.0")
WEB_PORT   = int(os.getenv("WEB_PORT", "5000"))
WEB_SECRET = os.getenv("WEB_SECRET", "change-me-in-env")

# ── Интеграции ────────────────────────────────────────────────────────────────
# Ключи внешних сервисов. Пустые по умолчанию — если фича не подключена, код
# просто не будет её дёргать. Добавлять новые — сюда + в .env.example.
CRYPTOBOT_TOKEN   = os.getenv("CRYPTOBOT_TOKEN", "")
OPENAI_API_KEY    = os.getenv("OPENAI_API_KEY", "")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
