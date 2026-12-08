"""Telegram confirmation flow for browser login."""
from __future__ import annotations

import asyncio
import json
import os
from urllib.request import Request, urlopen

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import ContextTypes

from app.bot.keyboards import BROWSER_LOGIN_BTN
from app.services.auth import is_auth


def _internal_url(path: str) -> str:
    base = os.getenv("WEB_LOGIN_INTERNAL_URL", "http://127.0.0.1:5001").rstrip("/")
    return f"{base}{path}"


def _internal_request(path: str, payload: dict) -> tuple[int, dict]:
    secret = os.getenv("WEB_LOGIN_INTERNAL_SECRET", "").strip()
    if not secret:
        return 503, {"ok": False, "error": "internal_secret_not_configured"}
    req = Request(
        _internal_url(path),
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-Web-Secret": secret},
        method="POST",
    )
    try:
        with urlopen(req, timeout=5) as response:
            return response.status, json.loads(response.read().decode("utf-8") or "{}")
    except Exception as exc:
        return 502, {"ok": False, "error": str(exc)}


async def cmd_web_login_challenge(update: Update, token: str) -> None:
    message = update.message
    user = update.effective_user
    if not message or not user:
        return
    label = user.full_name or user.username or str(user.id)
    await message.reply_text(
        f"Войти в OFBOT как {label}?\n\n"
        "Подтверждение создаст браузерную сессию для этого Telegram-аккаунта.",
        reply_markup=InlineKeyboardMarkup([[
            InlineKeyboardButton("Подтвердить", callback_data=f"wl:approve:{token}"),
            InlineKeyboardButton("Отмена", callback_data=f"wl:deny:{token}"),
        ]]),
    )


async def web_login_callback(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query:
        return
    await query.answer()
    raw = str(query.data or "")
    parts = raw.split(":", 2)
    if len(parts) != 3 or parts[0] != "wl":
        return
    action, token = parts[1], parts[2]
    user = update.effective_user
    status_code, payload = await asyncio.to_thread(
        _internal_request,
        "/internal/web-login/approve" if action == "approve" else "/internal/web-login/deny",
        {
            "token": token,
            "id": user.id if user else 0,
            "username": user.username if user else "",
            "display_name": user.full_name if user else "",
        },
    )
    if status_code == 200 and payload.get("ok"):
        await query.edit_message_text(
            "Вход подтверждён. Вернитесь в браузер — приложение откроется автоматически."
            if action == "approve"
            else "Вход отменён.",
        )
    elif payload.get("error") == "access_denied":
        await query.edit_message_text("У этого Telegram-аккаунта нет доступа к приложению.")
    else:
        await query.edit_message_text("Запрос на вход уже использован, отменён или истёк.")


async def cmd_weblogin(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.message
    uid = update.effective_user.id if update.effective_user else 0
    if not message:
        return
    if not is_auth(uid):
        await message.reply_text("Access denied.")
        return

    await message.reply_text(
        "Откройте страницу входа в браузере и нажмите «Войти через бота»."
    )


__all__ = ["cmd_weblogin", "cmd_web_login_challenge", "web_login_callback", "BROWSER_LOGIN_BTN"]
