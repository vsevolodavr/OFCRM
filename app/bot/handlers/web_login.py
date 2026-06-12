"""Fallback browser login via one-time link delivered by bot."""
from __future__ import annotations

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import ContextTypes

from app.bot.keyboards import BROWSER_LOGIN_BTN
from app.services.auth import is_auth
from app.services.browser_login_service import build_browser_login_url, create_browser_login_token


async def cmd_weblogin(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.message
    uid = update.effective_user.id if update.effective_user else 0
    if not message:
        return
    if not is_auth(uid):
        await message.reply_text("Access denied.")
        return

    try:
        payload = create_browser_login_token(uid)
    except ValueError:
        await message.reply_text("Access not found.")
        return
    except Exception:
        await message.reply_text("Could not create a browser login link. Try again.")
        return

    url = build_browser_login_url(payload["token"])
    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("Open browser app", url=url)]]
    )
    await message.reply_text(
        "One-time browser login link.\n"
        "Valid for about 20 minutes and expires after first use.",
        reply_markup=kb,
    )


__all__ = ["cmd_weblogin", "BROWSER_LOGIN_BTN"]
