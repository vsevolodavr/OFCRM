"""Command /app: Mini App opens only through Menu or notification buttons."""
from telegram import Update

from app.bot.keyboards import miniapp_inline_kb, remove_reply_kb
from app.i18n import s
from app.services.auth import is_auth


async def cmd_app(update: Update, ctx=None):
    uid = update.effective_user.id
    if not is_auth(uid):
        await update.message.reply_text(s(uid, "no_access"), reply_markup=remove_reply_kb())
        return
    await update.message.reply_text("Выберите приложение:", reply_markup=miniapp_inline_kb(uid))
