# app/integrations/

Слот под внешние сервисы. Сюда кладём клиентов к CryptoBot, OpenAI, YooMoney, SMS-шлюзам и т.п.

## Правила

1. **Один файл = один внешний сервис.** Например `cryptobot.py`, `openai.py`, `yoomoney.py`.
2. **Тонкий клиент.** Только «постучать в API и вернуть результат». Никакой бизнес-логики. Никаких правил.
3. **Токены — из `app.config`.** Не читать `os.getenv()` внутри клиента.
4. **Пусто — не падаем.** Если токен не задан, клиент либо мокается, либо поднимается с `ValueError` при инициализации. Ни в коем случае не при импорте модуля.

## Как добавить (пример — CryptoBot)

1. В `app/config.py` уже есть `CRYPTOBOT_TOKEN`. Добавь в `.env.example` строку `CRYPTOBOT_TOKEN=`.
2. Создай `app/integrations/cryptobot.py`:

```python
import aiohttp
from app.config import CRYPTOBOT_TOKEN

class CryptoBot:
    BASE = "https://pay.crypt.bot/api"

    def __init__(self, token: str = CRYPTOBOT_TOKEN):
        if not token:
            raise ValueError("CRYPTOBOT_TOKEN is not set")
        self._headers = {"Crypto-Pay-API-Token": token}

    async def send_payment(self, to_user_id: int, amount_usd: float) -> dict:
        async with aiohttp.ClientSession(headers=self._headers) as s:
            async with s.post(f"{self.BASE}/transfer",
                              json={"user_id": to_user_id, "asset": "USDT", "amount": amount_usd}) as r:
                return await r.json()
```

3. Создай сервис (пример — `app/services/payouts.py`) и дёргай клиента оттуда.
4. Напиши обёртку для нужной витрины — mini app API / бот / веб.
