"""Bot flow: inline user picker → WebApp with one-time ?as= token."""
from __future__ import annotations

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.ext import CallbackQueryHandler, CommandHandler, ContextTypes, MessageHandler, filters

from app.bot.keyboards import MINI_APP_URL, MINI_APP_VERSION, VIEW_AS_BTN
from app.services.view_as_service import can_use_view_as, create_token, list_view_as_targets


def _picker_kb() -> InlineKeyboardMarkup:
    rows = []
    for user in list_view_as_targets():
        user_id = user.get("id") or ""
        label = user.get("label") or "Пользователь"
        role = user.get("role") or ""
        prefix = "👑 " if role == "admin" else "👤 "
        rows.append([InlineKeyboardButton(f"{prefix}{label}", callback_data=f"va_pick_{user_id}")])
    rows.append([InlineKeyboardButton("Отмена", callback_data="va_cancel")])
    return InlineKeyboardMarkup(rows)


def _view_as_url(token: str) -> str:
    params = f"as={token}"
    if MINI_APP_VERSION:
        params += f"&v={MINI_APP_VERSION}"
    return f"{MINI_APP_URL.rstrip('/')}?{params}"


async def _deny(update: Update) -> None:
    if update.callback_query:
        await update.callback_query.answer("Нет доступа", show_alert=True)
    elif update.message:
        await update.message.reply_text("⛔ Нет доступа.")


async def start_view_as(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    uid = update.effective_user.id if update.effective_user else 0
    if not can_use_view_as(uid):
        await _deny(update)
        return

    text = "Выберите пользователя — откроется mini app с его правами и данными:"
    kb = _picker_kb()
    if update.callback_query:
        await update.callback_query.answer()
        await update.callback_query.edit_message_text(text, reply_markup=kb)
    elif update.message:
        await update.message.reply_text(text, reply_markup=kb)


async def on_view_as_callback(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query:
        return

    uid = update.effective_user.id if update.effective_user else 0
    if not can_use_view_as(uid):
        await query.answer("Нет доступа", show_alert=True)
        return

    data = query.data or ""
    if data == "va_cancel":
        await query.answer()
        await query.edit_message_text("Отменено.")
        return
    if data == "va_back":
        await start_view_as(update, ctx)
        return
    if not data.startswith("va_pick_"):
        await query.answer()
        return

    target_id = data[len("va_pick_") :]
    targets = {u["id"]: u for u in list_view_as_targets()}
    target = targets.get(target_id)
    if not target:
        await query.answer("Пользователь не найден", show_alert=True)
        return

    try:
        token = create_token(uid, target_id)
    except PermissionError:
        await query.answer("Нет доступа", show_alert=True)
        return
    except ValueError:
        await query.answer("Пользователь не найден", show_alert=True)
        return
    except Exception:
        await query.answer("Ошибка создания ссылки", show_alert=True)
        return

    label = target.get("label") or "пользователь"
    kb = InlineKeyboardMarkup([
        [InlineKeyboardButton(f"Открыть как {label}", web_app=WebAppInfo(url=_view_as_url(token)))],
        [InlineKeyboardButton("← Другой пользователь", callback_data="va_back")],
    ])
    await query.answer()
    await query.edit_message_text(
        f"Нажмите кнопку ниже, чтобы открыть mini app как «{label}».\n\n"
        "Ссылка одноразовая (~15 мин). Меню «Открыть» или /app — снова ваш профиль.",
        reply_markup=kb,
    )


def view_as_callback_handler() -> CallbackQueryHandler:
    return CallbackQueryHandler(on_view_as_callback, pattern=r"^va_(pick_.+|cancel|back)$")
