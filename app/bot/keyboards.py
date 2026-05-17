"""Telegram keyboards used by the production bot."""
import os
from urllib.parse import urlsplit, urlunsplit

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, KeyboardButton, ReplyKeyboardMarkup, ReplyKeyboardRemove, WebAppInfo

from app.i18n import s
from app.services.auth import is_admin, is_auth


MINI_APP_URL = os.getenv("MINI_APP_URL", "https://45-130-127-118.sslip.io:8443/miniapp")
MINI_APP_VERSION = os.getenv("MINI_APP_VERSION", "20260429_1845")
TELEGRAM_AGGREGATOR_URL = os.getenv("TELEGRAM_AGGREGATOR_URL", "")
TELEGRAM_AGGREGATOR_ALLOWED_IDS = {8325953717}


def _with_version(url: str) -> str:
    return f"{url}?v={MINI_APP_VERSION}" if MINI_APP_VERSION and "?" not in url else url


def _telegram_aggregator_url() -> str:
    if TELEGRAM_AGGREGATOR_URL:
        return _with_version(TELEGRAM_AGGREGATOR_URL)
    parts = urlsplit(MINI_APP_URL)
    path = "/telegram-aggregator"
    return _with_version(urlunsplit((parts.scheme, parts.netloc, path, "", "")))


def _can_open_telegram_aggregator(uid: int | None) -> bool:
    try:
        return int(uid or 0) in TELEGRAM_AGGREGATOR_ALLOWED_IDS
    except Exception:
        return False


def main_kb(uid: int) -> ReplyKeyboardMarkup:
    rows = []
    if is_auth(uid):
        app_row = [KeyboardButton(s("ru", "btn_app"), web_app=WebAppInfo(url=_with_version(MINI_APP_URL)))]
        if _can_open_telegram_aggregator(uid):
            app_row.append(KeyboardButton("Telegram Aggregator", web_app=WebAppInfo(url=_telegram_aggregator_url())))
        rows.append(app_row)
    if is_admin(uid):
        rows.append([s("ru", "btn_broadcast")])
    return ReplyKeyboardMarkup(rows, resize_keyboard=True)


def miniapp_inline_kb(uid: int | None = None) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton("Открыть OFBOT", web_app=WebAppInfo(url=_with_version(MINI_APP_URL)))]]
    if _can_open_telegram_aggregator(uid):
        rows.append([InlineKeyboardButton("Telegram Aggregator", web_app=WebAppInfo(url=_telegram_aggregator_url()))])
    return InlineKeyboardMarkup(rows)


def remove_reply_kb() -> ReplyKeyboardRemove:
    return ReplyKeyboardRemove()
