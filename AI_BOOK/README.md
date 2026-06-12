# AI Book

Вход для AI-агентов, работающих с **`/opt/of_bot_main`**.

## Документы

1. **`AI_OPERATIONS_GUIDE.md`** — главный гайд (архитектура, systemd, legacy, OCR, **Mini App asset guard**, правила правок).
2. **`SESSION.md`** (корень репо) — свежий operational context после deploy.

## Не путать

| Путь | Роль |
|------|------|
| `app/web/routes/*` + `app/services/*` | **Живой код** API |
| `app/web/api_miniapp_legacy.py` | Библиотека legacy-handlers (не blueprint) |
| `scripts/ocr_*` | **Runtime OCR** (systemd) |
| `AI_BOOK/scripts/*` | Ручные ops (sync/smoke) — **не автозапуск** |

Секреты — только в `.env`. Коммиты — только по просьбе пользователя.
