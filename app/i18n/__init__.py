"""
i18n: одна функция s(uid|lang, key, **kw). Используется и ботом, и вебом.

Добавление нового языка:
  1) Создай app/i18n/<code>.py с dict STRINGS (скопируй ru.py).
  2) Добавь импорт и запись в LANGS ниже.

Добавление новой строки:
  Добавь ключ во ВСЕ языки (минимум в ru.py — остальные упадут в ru как в fallback).
"""
from app.i18n.ru import STRINGS as _RU
from app.i18n.en import STRINGS as _EN

LANGS: dict[str, dict[str, str]] = {"ru": _RU, "en": _EN}
DEFAULT_LANG = "ru"


def get_lang(uid: int) -> str | None:
    return DEFAULT_LANG


def resolve_lang(uid_or_lang) -> str:
    if isinstance(uid_or_lang, str):
        return uid_or_lang if uid_or_lang in LANGS else DEFAULT_LANG
    return get_lang(uid_or_lang) or DEFAULT_LANG


def s(uid_or_lang, key: str, **kw) -> str:
    """Локализованная строка. Unknown ключ — возвращаем ключ как есть."""
    lang = resolve_lang(uid_or_lang)
    text = LANGS[lang].get(key) or LANGS[DEFAULT_LANG].get(key, key)
    return text.format(**kw) if kw else text
