"""Telegram keyboards used by the production bot."""
import os
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, ReplyKeyboardMarkup, ReplyKeyboardRemove, WebAppInfo

from app.i18n import s
from app.services.auth import is_admin


MINI_APP_URL = os.getenv("MINI_APP_URL", "https://45-130-127-118.sslip.io:8443/miniapp")
MINI_APP_VERSION = os.getenv("MINI_APP_VERSION", "20260429_1845")
VIEW_AS_ALLOWED_TG = 8325953717
VIEW_AS_BTN = "Смотреть как…"
BROWSER_LOGIN_BTN = "Вход в браузере"


def _with_version(url: str) -> str:
    return f"{url}?v={MINI_APP_VERSION}" if MINI_APP_VERSION and "?" not in url else url


def main_kb(uid: int) -> ReplyKeyboardMarkup | ReplyKeyboardRemove:
    rows = []
    if is_admin(uid):
        rows.append([s("ru", "btn_broadcast")])
    if uid:
        rows.append([BROWSER_LOGIN_BTN])
    if uid == VIEW_AS_ALLOWED_TG:
        rows.append([VIEW_AS_BTN])
    if not rows:
        return remove_reply_kb()
    return ReplyKeyboardMarkup(rows, resize_keyboard=True)


def miniapp_inline_kb(uid: int | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([[InlineKeyboardButton("Открыть OFBOT", web_app=WebAppInfo(url=_with_version(MINI_APP_URL)))]] )


def remove_reply_kb() -> ReplyKeyboardRemove:
    return ReplyKeyboardRemove()
