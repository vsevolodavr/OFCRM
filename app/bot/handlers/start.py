"""Хендлеры /start, /myid и приветствие."""
from telegram import Update
from telegram.ext import ContextTypes

from app.bot.keyboards import main_kb, miniapp_inline_kb, remove_reply_kb
from app.i18n import get_lang, s
from app.services.auth import is_admin, is_auth
from app.bot.handlers.web_login import cmd_web_login_challenge, cmd_weblogin


async def _send_welcome(update, uid: int):
    lang = get_lang(uid) or "ru"
    first = update.effective_user.first_name or update.effective_user.full_name or "user"
    role = s(lang, "role_admin") if is_admin(uid) else s(lang, "role_op")
    reply_markup = main_kb(uid) if is_auth(uid) else remove_reply_kb()
    await update.message.reply_text(
        s(lang, "welcome", name=first, role=role),
        parse_mode="HTML",
        reply_markup=reply_markup,
    )
    await update.message.reply_text("Быстрый вход:", reply_markup=miniapp_inline_kb(uid))


async def cmd_start(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    uid = update.effective_user.id
    if not is_auth(uid):
        await update.message.reply_text(s("ru", "no_access"))
        return

    if ctx.args and str(ctx.args[0]).strip().lower() == "weblogin":
        await cmd_weblogin(update, ctx)
        return
    if ctx.args and str(ctx.args[0]).strip().lower().startswith("wl_"):
        await cmd_web_login_challenge(update, str(ctx.args[0]).strip()[3:])
        return

    await _send_welcome(update, uid)


async def cmd_myid(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        f"🆔 Твой ID: <code>{update.effective_user.id}</code>",
        parse_mode="HTML",
    )
