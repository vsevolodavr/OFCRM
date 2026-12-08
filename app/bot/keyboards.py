"""Telegram keyboards used by the production bot."""
import os
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, ReplyKeyboardMarkup, ReplyKeyboardRemove, WebAppInfo

from app.i18n import s
from app.services.auth import is_admin
from app.services.project_request import enabled as project_creation_enabled


MINI_APP_URL = os.getenv("MINI_APP_URL", "https://onlycashsyndicate.duckdns.org/miniapp")
MINI_APP_VERSION = os.getenv("MINI_APP_VERSION", "20260429_1845")
VIEW_AS_BTN = "Смотреть как…"
BROWSER_LOGIN_BTN = "Вход в браузере"
NEW_PROJECT_BTN = "Новый проект"


def _with_version(url: str) -> str:
    return f"{url}?v={MINI_APP_VERSION}" if MINI_APP_VERSION and "?" not in url else url


def main_kb(uid: int) -> ReplyKeyboardMarkup | ReplyKeyboardRemove:
    rows = []
    if is_admin(uid):
        rows.append([s("ru", "btn_broadcast")])
        rows.append([VIEW_AS_BTN])
        if project_creation_enabled():
            rows.append([NEW_PROJECT_BTN])
    if uid:
        rows.append([BROWSER_LOGIN_BTN])
    if not rows:
        return remove_reply_kb()
    return ReplyKeyboardMarkup(rows, resize_keyboard=True)


def miniapp_inline_kb(uid: int | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([[InlineKeyboardButton("Открыть OFBOT", web_app=WebAppInfo(url=_with_version(MINI_APP_URL)))]] )


def remove_reply_kb() -> ReplyKeyboardRemove:
    return ReplyKeyboardRemove()
