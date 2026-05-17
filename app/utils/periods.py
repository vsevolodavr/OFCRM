"""Преобразование периодов ('today'/'week'/'month'/'day'/'custom') в границы дат.
Не содержит SQL, не знает про БД — чистая работа со временем."""
from datetime import datetime, timedelta

_DAYS_RU   = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
_MONTHS_RU = ["янв", "фев", "мар", "апр", "май", "июн",
              "июл", "авг", "сен", "окт", "ноя", "дек"]


def date_filter(period: str, custom_from: str | None = None,
                custom_to: str | None = None) -> tuple[str, str]:
    """Для SQL-фильтра created_at BETWEEN ? AND ?."""
    now = datetime.now()

    if period == "today":
        d = now.strftime("%Y-%m-%d")
        return f"{d} 00:00:00", f"{d} 23:59:59"

    if period == "week":
        start = (now - timedelta(days=6)).strftime("%Y-%m-%d")
        return f"{start} 00:00:00", f"{now.strftime('%Y-%m-%d')} 23:59:59"

    if period == "month":
        start = now.strftime("%Y-%m-01")
        return f"{start} 00:00:00", f"{now.strftime('%Y-%m-%d')} 23:59:59"

    if period == "custom" and custom_from and custom_to:
        return f"{custom_from} 00:00:00", f"{custom_to} 23:59:59"

    return "2000-01-01 00:00:00", "2099-12-31 23:59:59"


def _day_label(d, today) -> str:
    diff = (today - d).days
    if diff == 0:
        prefix = "Сегодня"
    elif diff == 1:
        prefix = "Вчера"
    else:
        prefix = _DAYS_RU[d.weekday()]
    return f"{prefix}, {d.day} {_MONTHS_RU[d.month - 1]}"


def get_date_range(mode: str, offset: int) -> tuple[str, str, str]:
    """Для пагинации статистики в боте.
    mode='day'  — сутки, offset=0 — сегодня, 1 — вчера…
    mode='week' — неделя Пн-Вс, offset=0 — текущая, 1 — предыдущая…
    Возвращает (date_from, date_to, human_label) в YYYY-MM-DD."""
    today = datetime.now().date()

    if mode == "day":
        d  = today - timedelta(days=offset)
        ds = d.strftime("%Y-%m-%d")
        return ds, ds, _day_label(d, today)

    # week
    monday = today - timedelta(days=today.weekday())
    wstart = monday - timedelta(weeks=offset)
    wend   = wstart + timedelta(days=6)
    label  = f"Неделя {wstart.strftime('%d.%m')}–{wend.strftime('%d.%m')}"
    return wstart.strftime("%Y-%m-%d"), wend.strftime("%Y-%m-%d"), label
