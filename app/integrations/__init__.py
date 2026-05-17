"""
Внешние подключения (CryptoBot, OpenAI, YooMoney и т.п.).

Правило: каждый модуль — ОДИН внешний сервис, ОДИН тонкий клиент.
Бизнес-логика живёт в app.services и дёргает эти клиенты.

Пример использования:
    from app.integrations.cryptobot import CryptoBot
    bot = CryptoBot(token=config.CRYPTOBOT_TOKEN)
    bot.send_payment(to_user=tg, amount_usd=100)

См. README.md в этой папке — как добавить новую интеграцию.
"""
