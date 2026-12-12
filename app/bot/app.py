"""Telegram bot assembly for the production Mini App flow."""
from telegram import BotCommand, MenuButtonWebApp, WebAppInfo
from telegram.ext import Application, CallbackQueryHandler, CommandHandler, MessageHandler, filters

from app.config import BOT_TOKEN
from app.bot.keyboards import MINI_APP_URL, MINI_APP_VERSION
from app.bot.handlers.start import cmd_start, cmd_myid
from app.bot.handlers.app_open import cmd_app
from app.bot.handlers.broadcast import broadcast_handler
from app.bot.handlers.view_as import start_view_as, view_as_callback_handler
from app.bot.handlers.web_login import cmd_weblogin, web_login_callback
from app.bot.handlers.bonus_fix import bonus_fix_callback_handler
from app.bot.handlers.misc import unknown_msg
from app.bot.keyboards import BROWSER_LOGIN_BTN, NEW_PROJECT_BTN, VIEW_AS_BTN
from app.services.project_request import make_link


async def request_project(update, _context):
    link = make_link(update.effective_user.id)
    if link:
        await update.message.reply_text(f"Заполните форму для нового проекта:\n{link}", disable_web_page_preview=True)
    else:
        await update.message.reply_text("Создание проектов недоступно.")


async def _post_init(app: Application) -> None:
    await app.bot.set_my_commands([
        BotCommand("start", "Запустить бота"),
        BotCommand("myid", "Узнать свой Telegram ID"),
        BotCommand("app", "Открыть приложение"),
        BotCommand("weblogin", "Войти в браузере"),
    ])
    try:
        await app.bot.set_chat_menu_button(
            menu_button=MenuButtonWebApp(
                text="Открыть",
                web_app=WebAppInfo(url=f"{MINI_APP_URL}?v={MINI_APP_VERSION}"),
            )
        )
        print("OFBot Telegram menu ready", flush=True)
    except Exception as e:
        print(f"[bot] set_chat_menu_button failed: {e}")


def build_app() -> Application:
    application = Application.builder().token(BOT_TOKEN).post_init(_post_init).build()
    add = application.add_handler

    add(CommandHandler("start", cmd_start))
    add(CommandHandler("myid", cmd_myid))
    add(CommandHandler("app", cmd_app))
    add(CommandHandler("weblogin", cmd_weblogin))
    add(CallbackQueryHandler(web_login_callback, pattern=r"^wl:(approve|deny):"))
    add(bonus_fix_callback_handler())
    add(broadcast_handler())
    add(MessageHandler(filters.ChatType.PRIVATE & filters.Regex(f"^{NEW_PROJECT_BTN}$"), request_project))
    add(MessageHandler(filters.Regex(f"^{BROWSER_LOGIN_BTN}$"), cmd_weblogin))
    add(CommandHandler("viewas", start_view_as))
    add(MessageHandler(filters.Regex(f"^{VIEW_AS_BTN}$"), start_view_as))
    add(view_as_callback_handler())
    try:
        from app.plugins.llm_assistant import register_bot_handlers

        register_bot_handlers(add)
    except ImportError:
        pass
    add(MessageHandler(filters.TEXT & ~filters.COMMAND, unknown_msg))

    return application


def main() -> None:
    app = build_app()
    app.run_polling(drop_pending_updates=True)
