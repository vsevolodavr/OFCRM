"""Fallback и отмена."""
from telegram import Update
from telegram.ext import ContextTypes

from app.services.auth import is_auth
from app.bot.keyboards import main_kb


async def unknown_msg(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    uid = update.effective_user.id
    if not is_auth(uid):
        await update.message.reply_text("⛔ Нет доступа.")
        return
    await update.message.reply_text("Используйте кнопки меню.", reply_markup=main_kb(uid))
