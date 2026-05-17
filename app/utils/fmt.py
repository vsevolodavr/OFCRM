"""Общие форматтеры — деньги, даты, прогресс-бар. Используются и ботом, и вебом."""
import re
from datetime import datetime

_TW = 32  # ширина таблицы в ботовых текстах


def fmt_money(amount: float) -> str:
    """1234 → '$1 234'.   1234.5 → '$1 234.50'."""
    if amount == int(amount):
        return f"${int(amount):,}".replace(",", " ")
    return f"${amount:,.2f}".replace(",", " ")


# Алиас — большинство мест зовёт просто fmt()
fmt = fmt_money


def progress_bar(pct: float, width: int = 10) -> str:
    if pct >= 100:
        return f"[{'█' * width}] ⭐"
    filled = round(max(pct, 0) / 100 * width)
    return f"[{'█' * filled}{'░' * (width - filled)}]"


def fmt_date_ru(d: str) -> str:
    """'2026-02-16' → '16.02.26'."""
    return datetime.strptime(d, "%Y-%m-%d").strftime("%d.%m.%y")


def parse_goal_dates(text: str) -> tuple[str, str]:
    """'160226-230326' → ('2026-02-16','2026-03-23'). Бросает ValueError с понятным текстом."""
    text = text.strip().replace(" ", "")
    m = re.fullmatch(r"(\d{6})-(\d{6})", text)
    if not m:
        raise ValueError("Неверный формат. Нужно: ДДММГГ-ДДММГГ, например 160226-230326")
    try:
        dt1 = datetime(2000 + int(m.group(1)[4:6]), int(m.group(1)[2:4]), int(m.group(1)[0:2]))
        dt2 = datetime(2000 + int(m.group(2)[4:6]), int(m.group(2)[2:4]), int(m.group(2)[0:2]))
    except ValueError:
        raise ValueError("Неверная дата")
    if dt1 >= dt2:
        raise ValueError("Дата начала должна быть раньше конца")
    return dt1.strftime("%Y-%m-%d"), dt2.strftime("%Y-%m-%d")


# ── Табличная раскладка для ботовых сообщений ────────────────────────────────
def trow(label: str, amount: float, indent: bool = False) -> str:
    """'Мэдисон        $1 234' — строка таблицы фиксированной ширины."""
    l = ("  " + label) if indent else label
    a = fmt_money(amount)
    gap = max(1, _TW - len(l) - len(a))
    return l + " " * gap + a


def tsep() -> str:
    return "─" * _TW
