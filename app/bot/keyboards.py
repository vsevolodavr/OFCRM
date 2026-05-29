"""Telegram keyboards used by the production bot."""
import os
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, KeyboardButton, ReplyKeyboardMarkup, ReplyKeyboardRemove, WebAppInfo

from app.i18n import s
from app.services.auth import is_admin, is_auth


MINI_APP_URL = os.getenv("MINI_APP_URL", "https://45-130-127-118.sslip.io:8443/miniapp")
MINI_APP_VERSION = os.getenv("MINI_APP_VERSION", "20260429_1845")


def _with_version(url: str) -> str:
    return f"{url}?v={MINI_APP_VERSION}" if MINI_APP_VERSION and "?" not in url else url


def main_kb(uid: int) -> ReplyKeyboardMarkup:
    rows = []
    if is_auth(uid):
        rows.append([KeyboardButton(s("ru", "btn_app"), web_app=WebAppInfo(url=_with_version(MINI_APP_URL)))])
    if is_admin(uid):
        rows.append([s("ru", "btn_broadcast")])
    return ReplyKeyboardMarkup(rows, resize_keyboard=True)


def miniapp_inline_kb(uid: int | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([[InlineKeyboardButton("Открыть OFBOT", web_app=WebAppInfo(url=_with_version(MINI_APP_URL)))]] )


def remove_reply_kb() -> ReplyKeyboardRemove:
    return ReplyKeyboardRemove()
