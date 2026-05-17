"""Admin broadcast and notification-template flow."""
import json
import os
import re
from html import escape

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from app.db.pg import pg_exec, pg_fetch, pg_one
from app.services.auth import is_admin

MODE, AUDIENCE, PICK_OPERATORS, CONTENT, CONFIRM, GOAL_MILESTONE_TEXT = range(6)
GOAL_MILESTONES = (25, 50, 75, 100)


def _miniapp_users() -> list[dict]:
    if not os.getenv("DATABASE_URL"):
        return []
    rows = pg_fetch(
        """SELECT u.telegram_id,
                  COALESCE(o.display_name, u.display_name, u.username, 'user') AS name,
                  u.role,
                  o.id AS operator_id
           FROM app_users u
           LEFT JOIN operators o ON o.user_id=u.id AND o.is_active=true
           WHERE u.telegram_id IS NOT NULL
             AND COALESCE(u.status,'active')='active'
           ORDER BY u.role, name"""
    )
    return [
        {
            "telegram_id": int(r["telegram_id"]),
            "name": r.get("name") or str(r["telegram_id"]),
            "role": r.get("role") or "",
            "operator_id": str(r.get("operator_id") or ""),
        }
        for r in rows
        if r.get("telegram_id")
    ]


def _users() -> list[dict]:
    seen = set()
    result = []
    for u in _miniapp_users():
        tg = int(u.get("telegram_id") or 0)
        if not tg or tg in seen:
            continue
        seen.add(tg)
        result.append(u)
    return result


def _operators() -> list[dict]:
    return [u for u in _users() if (u.get("role") == "operator" or u.get("operator_id"))]


def _mode_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("Обычная рассылка", callback_data="bc_mode_broadcast")],
        [InlineKeyboardButton("Цель команды", callback_data="bc_mode_goal")],
        [InlineKeyboardButton("Отмена", callback_data="bc_cancel")],
    ])


def _audience_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("Всем пользователям", callback_data="bc_aud_all")],
        [InlineKeyboardButton("Всем операторам", callback_data="bc_aud_ops")],
        [InlineKeyboardButton("Выбрать операторов", callback_data="bc_aud_pick")],
        [InlineKeyboardButton("Назад", callback_data="bc_back_mode")],
        [InlineKeyboardButton("Отмена", callback_data="bc_cancel")],
    ])


def _pick_kb(ctx: ContextTypes.DEFAULT_TYPE) -> InlineKeyboardMarkup:
    selected = set(ctx.user_data.get("bc_selected") or [])
    rows = []
    for u in _operators():
        tg = int(u["telegram_id"])
        mark = "✓ " if tg in selected else ""
        rows.append([InlineKeyboardButton(f"{mark}{u['name']}", callback_data=f"bc_op_{tg}")])
    rows.append([InlineKeyboardButton("Готово", callback_data="bc_pick_done")])
    rows.append([InlineKeyboardButton("Отмена", callback_data="bc_cancel")])
    return InlineKeyboardMarkup(rows)


def _goal_milestone_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [InlineKeyboardButton(f"{m}%", callback_data=f"bc_goal_{m}") for m in GOAL_MILESTONES],
        [InlineKeyboardButton("Назад", callback_data="bc_goal_back")],
        [InlineKeyboardButton("Отмена", callback_data="bc_cancel")],
    ])


def _goal_text_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("Назад", callback_data="bc_goal_text_back")],
        [InlineKeyboardButton("Отмена", callback_data="bc_cancel")],
    ])


def _goal_templates(milestone: int) -> list[str]:
    row = pg_one(
        "SELECT messages_json FROM miniapp_goal_milestone_templates WHERE milestone=%s",
        (int(milestone),),
    )
    messages = (row or {}).get("messages_json") or []
    if not isinstance(messages, list):
        return []
    return [str(x).strip() for x in messages if str(x).strip()]


def _format_goal_templates(milestone: int) -> str:
    messages = _goal_templates(milestone)
    if not messages:
        return (
            f"Тексты для {milestone}% пока не заданы через бота.\n"
            "Сейчас используются стандартные тексты из кода.\n\n"
            "Отправьте новый список вариантов: один вариант на строку.\n"
            "Можно так:\n<pre>1. Текст\n2. Текст\n3. Текст</pre>"
        )
    body = "\n".join(f"{i}. {text}" for i, text in enumerate(messages, 1))
    return (
        f"Тексты для {milestone}%:\n\n<pre>{escape(body)}</pre>\n\n"
        "Чтобы заменить, отправьте новый список. Один вариант = одна строка."
    )


def _parse_goal_templates(text: str) -> list[str]:
    result = []
    for line in (text or "").splitlines():
        value = line.strip()
        if not value:
            continue
        value = re.sub(r"^\s*\d+[\.\)]?\s*", "", value).strip()
        if value:
            result.append(value)
    return result


async def start_broadcast(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    uid = update.effective_user.id
    if not is_admin(uid):
        await update.message.reply_text("Нет доступа.")
        return ConversationHandler.END
    for key in ("bc_selected", "bc_recipients", "bc_message", "bc_goal_milestone"):
        ctx.user_data.pop(key, None)
    await update.message.reply_text("Выберите тип:", reply_markup=_mode_kb())
    return MODE


async def choose_mode(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    if q.data == "bc_cancel":
        await q.edit_message_text("Рассылка отменена.")
        return ConversationHandler.END
    if q.data == "bc_mode_goal":
        await q.edit_message_text("Выберите рубеж цели:", reply_markup=_goal_milestone_kb())
        return GOAL_MILESTONE_TEXT
    if q.data == "bc_mode_broadcast":
        await q.edit_message_text("Кому отправить рассылку?", reply_markup=_audience_kb())
        return AUDIENCE
    return MODE


async def goal_milestone_text(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if update.callback_query:
        q = update.callback_query
        await q.answer()
        if q.data == "bc_cancel":
            await q.edit_message_text("Рассылка отменена.")
            return ConversationHandler.END
        if q.data == "bc_goal_back":
            await q.edit_message_text("Выберите тип:", reply_markup=_mode_kb())
            return MODE
        if q.data == "bc_goal_text_back":
            await q.edit_message_text("Выберите рубеж цели:", reply_markup=_goal_milestone_kb())
            return GOAL_MILESTONE_TEXT
        if q.data.startswith("bc_goal_"):
            milestone = int(q.data.replace("bc_goal_", ""))
            ctx.user_data["bc_goal_milestone"] = milestone
            await q.edit_message_text(
                _format_goal_templates(milestone),
                parse_mode="HTML",
                reply_markup=_goal_text_kb(),
            )
            return GOAL_MILESTONE_TEXT
        return GOAL_MILESTONE_TEXT

    milestone = int(ctx.user_data.get("bc_goal_milestone") or 0)
    if milestone not in GOAL_MILESTONES:
        await update.message.reply_text("Сначала выберите рубеж.", reply_markup=_goal_milestone_kb())
        return GOAL_MILESTONE_TEXT
    messages = _parse_goal_templates(update.message.text or "")
    if not messages:
        await update.message.reply_text("Не нашел вариантов. Отправьте список: один вариант на строку.")
        return GOAL_MILESTONE_TEXT
    pg_exec(
        """INSERT INTO miniapp_goal_milestone_templates
           (milestone, messages_json, updated_by_tg, updated_at)
           VALUES (%s, %s::jsonb, %s, now())
           ON CONFLICT (milestone)
           DO UPDATE SET messages_json=EXCLUDED.messages_json,
                         updated_by_tg=EXCLUDED.updated_by_tg,
                         updated_at=now()""",
        (milestone, json.dumps(messages, ensure_ascii=False), update.effective_user.id),
    )
    await update.message.reply_text(
        f"Сохранено для {milestone}%: {len(messages)} вариантов.\n\n"
        + "<pre>"
        + escape("\n".join(f"{i}. {text}" for i, text in enumerate(messages, 1)))
        + "</pre>",
        parse_mode="HTML",
        reply_markup=_goal_text_kb(),
    )
    return GOAL_MILESTONE_TEXT


async def choose_audience(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    data = q.data
    if data == "bc_cancel":
        await q.edit_message_text("Рассылка отменена.")
        return ConversationHandler.END
    if data == "bc_back_mode":
        await q.edit_message_text("Выберите тип:", reply_markup=_mode_kb())
        return MODE
    if data == "bc_aud_all":
        recipients = [u["telegram_id"] for u in _users()]
        ctx.user_data["bc_recipients"] = recipients
        await q.edit_message_text(f"Получателей: {len(recipients)}. Отправьте сообщение, медиа или файл для рассылки.")
        return CONTENT
    if data == "bc_aud_ops":
        recipients = [u["telegram_id"] for u in _operators()]
        ctx.user_data["bc_recipients"] = recipients
        await q.edit_message_text(f"Получателей: {len(recipients)}. Отправьте сообщение, медиа или файл для рассылки.")
        return CONTENT
    if data == "bc_aud_pick":
        ctx.user_data["bc_selected"] = []
        await q.edit_message_text("Выберите операторов:", reply_markup=_pick_kb(ctx))
        return PICK_OPERATORS
    return AUDIENCE


async def pick_operator(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    if q.data == "bc_cancel":
        await q.edit_message_text("Рассылка отменена.")
        return ConversationHandler.END
    if q.data == "bc_pick_done":
        selected = list(ctx.user_data.get("bc_selected") or [])
        if not selected:
            await q.answer("Выберите хотя бы одного оператора", show_alert=True)
            return PICK_OPERATORS
        ctx.user_data["bc_recipients"] = selected
        await q.edit_message_text(f"Получателей: {len(selected)}. Отправьте сообщение, медиа или файл для рассылки.")
        return CONTENT
    if q.data.startswith("bc_op_"):
        tg = int(q.data.replace("bc_op_", ""))
        selected = set(ctx.user_data.get("bc_selected") or [])
        if tg in selected:
            selected.remove(tg)
        else:
            selected.add(tg)
        ctx.user_data["bc_selected"] = sorted(selected)
        await q.edit_message_reply_markup(reply_markup=_pick_kb(ctx))
        return PICK_OPERATORS
    return PICK_OPERATORS


async def receive_content(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    recipients = ctx.user_data.get("bc_recipients") or []
    if not recipients:
        await update.message.reply_text("Получатели не выбраны. Начните заново: /broadcast")
        return ConversationHandler.END
    ctx.user_data["bc_message"] = {
        "chat_id": update.effective_chat.id,
        "message_id": update.effective_message.message_id,
    }
    await update.message.reply_text(
        f"Готово к отправке. Получателей: {len(recipients)}.",
        reply_markup=InlineKeyboardMarkup([
            [InlineKeyboardButton("Отправить", callback_data="bc_send")],
            [InlineKeyboardButton("Отмена", callback_data="bc_cancel")],
        ]),
    )
    return CONFIRM


async def confirm_send(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    q = update.callback_query
    await q.answer()
    if q.data == "bc_cancel":
        await q.edit_message_text("Рассылка отменена.")
        return ConversationHandler.END
    if q.data != "bc_send":
        return CONFIRM
    recipients = list(dict.fromkeys(ctx.user_data.get("bc_recipients") or []))
    msg = ctx.user_data.get("bc_message") or {}
    sent = 0
    failed = 0
    await q.edit_message_text("Отправляю рассылку...")
    for tg in recipients:
        try:
            await ctx.bot.copy_message(
                chat_id=tg,
                from_chat_id=msg["chat_id"],
                message_id=msg["message_id"],
            )
            sent += 1
        except Exception:
            failed += 1
    await q.edit_message_text(f"Рассылка завершена.\nОтправлено: {sent}\nОшибок: {failed}")
    return ConversationHandler.END


async def cancel_broadcast(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if update.callback_query:
        await update.callback_query.answer()
        await update.callback_query.edit_message_text("Рассылка отменена.")
    else:
        await update.message.reply_text("Рассылка отменена.")
    return ConversationHandler.END


def broadcast_handler() -> ConversationHandler:
    return ConversationHandler(
        entry_points=[
            CommandHandler("broadcast", start_broadcast),
            MessageHandler(filters.Regex(r"(Рассылка|Broadcast|📢)"), start_broadcast),
        ],
        states={
            MODE: [CallbackQueryHandler(choose_mode, pattern=r"^bc_(mode_(broadcast|goal)|cancel)$")],
            AUDIENCE: [CallbackQueryHandler(choose_audience, pattern=r"^bc_(aud_(all|ops|pick)|back_mode|cancel)$")],
            PICK_OPERATORS: [CallbackQueryHandler(pick_operator, pattern=r"^bc_(op_\d+|pick_done|cancel)$")],
            CONTENT: [MessageHandler(~filters.COMMAND, receive_content)],
            CONFIRM: [CallbackQueryHandler(confirm_send, pattern=r"^bc_(send|cancel)$")],
            GOAL_MILESTONE_TEXT: [
                CallbackQueryHandler(goal_milestone_text, pattern=r"^bc_(goal_(25|50|75|100)|goal_back|goal_text_back|cancel)$"),
                MessageHandler(filters.TEXT & ~filters.COMMAND, goal_milestone_text),
            ],
        },
        fallbacks=[
            CommandHandler("cancel", cancel_broadcast),
            CallbackQueryHandler(cancel_broadcast, pattern=r"^bc_cancel$"),
        ],
        allow_reentry=True,
    )
