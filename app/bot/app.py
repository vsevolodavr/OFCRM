"""Telegram bot assembly for the production Mini App flow."""
from telegram import BotCommand, MenuButtonWebApp, WebAppInfo
from telegram.ext import Application, CommandHandler, MessageHandler, filters

from app.config import BOT_TOKEN
from app.bot.keyboards import MINI_APP_URL, MINI_APP_VERSION
from app.bot.handlers.start import cmd_start, cmd_myid
from app.bot.handlers.app_open import cmd_app
from app.bot.handlers.broadcast import broadcast_handler
from app.bot.handlers.misc import unknown_msg


async def _post_init(app: Application) -> None:
    await app.bot.set_my_commands([
        BotCommand("start", "Запустить бота"),
        BotCommand("myid", "Узнать свой Telegram ID"),
        BotCommand("app", "Открыть приложение"),
    ])
    try:
        await app.bot.set_chat_menu_button(
            menu_button=MenuButtonWebApp(
                text="Открыть",
                web_app=WebAppInfo(url=f"{MINI_APP_URL}?v={MINI_APP_VERSION}"),
            )
        )
    except Exception as e:
        print(f"[bot] set_chat_menu_button failed: {e}")


def build_app() -> Application:
    application = Application.builder().token(BOT_TOKEN).post_init(_post_init).build()
    add = application.add_handler

    add(CommandHandler("start", cmd_start))
    add(CommandHandler("myid", cmd_myid))
    add(CommandHandler("app", cmd_app))
    add(broadcast_handler())
    add(MessageHandler(filters.TEXT & ~filters.COMMAND, unknown_msg))

    return application


def main() -> None:
    app = build_app()
    app.run_polling(drop_pending_updates=True)
