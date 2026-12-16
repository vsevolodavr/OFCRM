"""Spec item 9: «Снимаю» on the overdue-fixation card in the bot."""

import asyncio

from telegram import Update
from telegram.ext import CallbackQueryHandler, ContextTypes


async def on_fix_callback(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query:
        return
    parts = str(query.data or "").split(":", 2)
    if len(parts) != 3 or parts[1] != "release":
        await query.answer()
        return
    from app.services import bonus_service

    user = update.effective_user
    payload, status = await asyncio.to_thread(bonus_service.decide_from_telegram, parts[2], "release", user.id if user else 0)
    if status == 200:
        await query.answer("Закреп снят")
        text = (query.message.text_html if query.message else "") + "\n\n✅ Снят, фан вернулся в общий пул."
        try:
            await query.edit_message_text(text, parse_mode="HTML")
        except Exception:
            pass
        return
    msg = {
        "wrong_status": "Закреп уже в другом статусе",
        "not_your_chatter": "Это чатер другого тимлида",
        "king_events_owner_only": "У команды нет тимлида: решение у владельца",
        "own_entry": "Свои записи подтверждает другой тимлид или владелец",
    }.get(payload.get("error"), "Не получилось")
    await query.answer(msg, show_alert=True)


def bonus_fix_callback_handler():
    return CallbackQueryHandler(on_fix_callback, pattern=r"^fx:release:")
