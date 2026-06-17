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

# ── LLM Assistant (OpenAI) ────────────────────────────────────────────────────
LLM_ASSISTANT_ENABLED = os.getenv("LLM_ASSISTANT_ENABLED", "0") == "1"
OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4.1-mini")
OPENAI_TIMEOUT_SEC = int(os.getenv("OPENAI_TIMEOUT_SEC", "90") or 90)
LLM_RATE_LIMIT_PER_MIN = int(os.getenv("LLM_RATE_LIMIT_PER_MIN", "5") or 5)
# Пусто = все owner/teamlead; иначе только перечисленные telegram_id (временный beta)
LLM_ASSISTANT_ALLOWED_TG_IDS = _parse_ids(os.getenv("LLM_ASSISTANT_ALLOWED_TG_IDS", ""))
LLM_RICH_ENABLED = os.getenv("LLM_RICH_ENABLED", "1") == "1"
LLM_STREAMING_ENABLED = os.getenv("LLM_STREAMING_ENABLED", "1") == "1"
LLM_DRAFT_INTERVAL_MS = int(os.getenv("LLM_DRAFT_INTERVAL_MS", "180") or 180)
LLM_WEB_SEARCH_ENABLED = os.getenv("LLM_WEB_SEARCH_ENABLED", "1") == "1"
