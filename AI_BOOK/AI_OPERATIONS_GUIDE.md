# OFBOT — гайд для AI-агентов

Единый источник правил для работы с проектом **`/opt/of_bot_main`** на сервере.

> Актуализировано по коду и systemd на сервере. Если расходится с реальностью — верить коду.

---

## 1) Назначение и область

**Рабочий проект:** `/opt/of_bot_main`

Боевой runtime: Telegram-бот + Mini App (доходы, смены, зарплата, цели, команды, уведомления, OCR скринов OnlyFans).

**Гайд описывает только этот каталог.** Другие инсталляции на сервере (`/opt/OFBOT` и др.) — отдельные `.env`, БД и systemd; не смешивать без явной команды пользователя.

**Правила по умолчанию:**

- правки и проверки — здесь, в `/opt/of_bot_main`
- секреты только в `.env` на сервере — не в доках и не в git
- файлы проекта часто принадлежат **root**; для записи может понадобиться `sudo`
- `AI_BOOK/` — документация и ручные ops-скрипты; **не** в автозапуске
- `.cursorignore` исключает `ocr_venv/`, `venv/`, `storage/` из индекса Cursor

**Перед кодом читать:**

1. этот файл
2. `SESSION.md` в корне (свежий operational context)
3. route → service → repository (или legacy bridge — для части income)
4. тесты в `tests/` по затронутому домену

---

## 2) Топология на сервере

| Компонент | Значение |
|-----------|----------|
| Корень | `/opt/of_bot_main` |
| Web entry (systemd) | `main_web.py` → `app/web/web.py` |
| Bot entry (systemd) | `main_bot.py` → `app/bot/app.py` |
| Web-порт | `WEB_PORT` в `.env` (сейчас **5001**) |
| Публичный Mini App | `MINI_APP_URL` (HTTPS, `:8443/miniapp`) |
| HTTP web URL | `WEB_APP_URL` (сейчас `:5001`) |
| БД | PostgreSQL, `DATABASE_URL` → **`ofbot_db`** |
| App venv | `venv/` |
| OCR venv | `ocr_venv/` (~1.2 GB, PaddleOCR) |
| OCR scripts | `scripts/ocr_paddle_runner.py`, `ocr_paddle_service.py`, `ocr_wake_proxy.py`, `ocr_idle_stop.sh` |
| Storage скринов | `MINIAPP_STORAGE_DIR` → `storage/miniapp/` |
| HTML shell | `templates/miniapp.html` |
| Frontend | `app/web/static/miniapp/*` (единственное дерево; **`static/miniapp/` в корне не должно существовать**) |
| Git-ветка | `master` |

### systemd (автозапуск)

| Сервис / timer | Назначение |
|----------------|------------|
| `of_web_main` | Flask + `/api/miniapp/*` + `/miniapp` |
| `of_bot_main` | Telegram bot |
| `of_ocr_paddle` | OCR backend на **127.0.0.1:5018** |
| `of_ocr_wake_proxy` | Прокси на **127.0.0.1:5017** — будит OCR и проксирует на 5018 |
| `of_ocr_idle_stop.timer` | Каждые 2 мин — гасит OCR после idle (через `ocr_idle_stop.sh`) |

**После правок:**

- backend / static → `sudo systemctl restart of_web_main`
- bot-логика → `sudo systemctl restart of_bot_main`
- OCR scripts → `sudo systemctl restart of_ocr_wake_proxy` и при необходимости `of_ocr_paddle`

**Не трогать без команды:** `.env`, destructive SQL на prod, `storage/miniapp/income_screens/`.

### Mini App asset guard (prod)

**Зачем:** на prod уже были случаи, когда JS/CSS из `app/web/static/miniapp/` **пропадали с диска**, хотя в `templates/miniapp.html` они подключены и в git есть. Симптомы: нули в аналитике, не грузится «Доход», `ReferenceError` в консоли.

**Типичные причины:** правки без commit; запись через `sudo`/patch-скрипты; падение Remote Extension Host; смешанные права root/adminuser.

| Компонент | Назначение |
|-----------|------------|
| `scripts/check_miniapp_assets.py` | проверка refs из `miniapp.html` + git-tracked файлов |
| `scripts/ensure_miniapp_permissions.sh` | `adminuser` + ACL — агент пишет в miniapp **без sudo** |
| `scripts/install_miniapp_guard.sh` | установка systemd hooks (после деплоя/переезда) |
| `scripts/miniapp_guard_status.sh` | быстрый статус: OK / drift / timers / snapshot |
| `of_web_main` `ExecStartPre` | `--fix` перед каждым restart |
| `of_miniapp_assets.timer` | `--fix` каждые 15 мин |
| `of_miniapp_snapshot.timer` | `--snapshot` каждый час → `storage/miniapp_snapshots/` (48 снимков) |
| `of_miniapp_drift.timer` | `--report-drift` ежедневно в 06:00 UTC |

**Restore (только если файла нет на диске):** snapshot `storage/miniapp_snapshots/latest/` → git HEAD. **Существующие файлы не перезаписываются.**

**Не делать без явной команды пользователя:**

- `git checkout -- app/web/static/miniapp/` — откатит prod-правки
- `rm` / `Delete` по miniapp JS
- восстанавливать «из git» вручную, если файл **есть** на диске — только через `--fix` или snapshot

**Команды:**

```bash
/opt/of_bot_main/scripts/miniapp_guard_status.sh
/opt/of_bot_main/venv/bin/python3 /opt/of_bot_main/scripts/check_miniapp_assets.py
/opt/of_bot_main/venv/bin/python3 /opt/of_bot_main/scripts/check_miniapp_assets.py --fix
/opt/of_bot_main/venv/bin/python3 /opt/of_bot_main/scripts/check_miniapp_assets.py --snapshot
/opt/of_bot_main/venv/bin/python3 /opt/of_bot_main/scripts/check_miniapp_assets.py --report-drift
sudo /opt/of_bot_main/scripts/ensure_miniapp_permissions.sh
sudo /opt/of_bot_main/scripts/install_miniapp_guard.sh
```

**Лог:** `storage/logs/miniapp_assets.log`

**После правок miniapp (обязательно):**

1. `git add` + **commit** (иначе drift и restore из git даст старую версию)
2. bump `MINI_APP_VERSION` в `.env`
3. `sudo systemctl restart of_web_main`
4. при сомнении — `miniapp_guard_status.sh`

---

## 3) Архитектура

### Живой HTTP API

```
main_web.py
  └─ app/web/web.py          Flask app, /miniapp, register_blueprint
       └─ app/web/api_miniapp.py   blueprint /api/miniapp (~20 register_*)
            └─ app/web/routes/*     ~102 @bp.route — единственные живые эндпоинты
```

**Слои (целевая модель):** route → service → repository → PostgreSQL

**Общая инфраструктура:**

| Путь | Роль |
|------|------|
| `app/web/miniapp_auth.py` | Telegram initData, session, `require_auth` / `require_admin`, scope |
| `app/web/common/` | `jsonify_safe`, decorators |
| `app/services/access.py` | role scope (owner / admin / teamlead / operator) |
| `app/services/admin_permissions.py` | granular admin flags |

**Auth и read-хелперы:** `auth_routes.py` — `/auth` через `auth_payload()` (не legacy) + регистрирует `miniapp_read` / `miniapp_goal_read` routes.

### Legacy-файл (важно)

**`app/web/api_miniapp_legacy.py` (~3080 строк) — не подключён к Flask.**

- В `web.py` **нет** `register_blueprint` для legacy.
- ~57 декораторов `@api_miniapp.route` внутри — **мёртвый код** (URL не обслуживаются).
- Файл используется как **библиотека функций**, пока income create/cancel/OCR не перенесены.

**Кто импортирует legacy (prod-код):**

| Файл | Зачем |
|------|-------|
| `app/services/income_legacy_bridge.py` | 5 handler'ов income → `income_routes` |
| `app/services/runtime_support_service.py` | `_maybe_send_goal_milestone_bot` + часть helpers уже вынесена сюда |
| `app/web/api_miniapp_legacy.py` | сам себя |

`tests/test_architecture_invariants.py` **запрещает** импорт legacy из routes и любых других `app/**` кроме этих трёх файлов.

### Income: новое vs legacy

| HTTP | Где логика |
|------|------------|
| `GET /income` | `income_service` → `income_repo` |
| `POST|DELETE /income/<id>/delete` | `income_delete_service` |
| `GET /income/late-income-bounds` | `payroll_service` |
| `POST /income` | legacy `create_income()` → bridge (split через `income_split_service` внутри legacy) |
| `POST /income/<id>/cancel` | legacy `cancel_income()` → bridge |
| `POST /income/screens/upload`, `GET /income/screens/<token>`, `GET /admin/screens` | legacy → bridge |
| OCR на скрине | legacy `_run_money_ocr` → runner subprocess или HTTP (см. §4) |

**Approve/reject уведомлений** — **`notification_routes` → `notification_service`** (современный путь, не legacy).

### Домены (modular routes)

| Домен | Routes | Services |
|-------|--------|----------|
| Auth + read helpers | `auth_routes` (+ `miniapp_read`, `miniapp_goal_read`) | `auth` via `miniapp_auth`, `goal_service` |
| Operators / models | `operator_routes`, `model_routes` | `operator_service`, `model_service` |
| Income | `income_routes` | см. таблицу выше |
| Expenses | `expense_routes` | `income_service` (create/list/delete expense) |
| Requisites | `requisite_routes` | `requisite_service` |
| Shifts | `shift_routes` | `shift_service` |
| Payroll | `payroll_routes` | `payroll_service` |
| Teams / goals | `team_routes`, `goal_routes` | `team_service`, `goal_service` |
| Notifications | `notification_routes`, `notification_rule_routes` | `notification_service`, `notification_rules_service` |
| Insights / analytics | `leaderboard_routes`, `activity_routes`, `risk_routes`, `insight_best_check_routes`, `stage4_analytics_routes` | `leaderboard_service`, `activity_service`, `risk_service`, `insight_best_check_service`, `stage4_analytics_service` |
| Admin users | `admin_user_routes` | `admin_user_service` |

### Скрытые риски

- **Scope по ролям** — тихие фильтры данных без ошибки 500.
- **Два слоя income** — list/delete/modern approve vs create/cancel/OCR в legacy.
- **Side effects** — income → payroll materialization, goals, bot notifications, activity events.
- **Мёртвые routes в legacy** — не путать с живыми `@bp.route`.
- **Payroll timezone** — `PAYROLL_TIMEZONE` (default `Europe/Moscow`) влияет на периоды.
- **Права root на файлы** — агент может читать, но не писать без `sudo`.

---

## 4) Зависимости и поток данных

### Типичный запрос (modern path)

1. Mini App → `fetch('/api/miniapp/...')` с session/cookie после `/auth`
2. `@require_auth` / `@require_admin` → `g.scope`, `g.operator_id`, …
3. route → service → repository → PostgreSQL
4. JSON через `jsonify_safe`; bot notify через `runtime_support_service` / `notification_service`

### Income upload (legacy path)

1. `income_routes` → `income_legacy_bridge` → legacy handler
2. Файл в `storage/miniapp/income_screens/tmp/` → meta JSON
3. OCR → `_run_shift_ocr_paddle`:
   - если **`PADDLE_OCR_URL` задан** — HTTP POST на URL (часто `http://127.0.0.1:5017/ocr` через wake proxy)
   - если **пустой** (сейчас в `.env`) — subprocess: `PADDLE_OCR_PYTHON` + `PADDLE_OCR_RUNNER`
4. При финализации → `final/`; cleanup старых скринов в legacy (`MINIAPP_SCREEN_RETENTION_DAYS`, default **183**; tmp **1 день**)

### OCR systemd

| Порт | Процесс |
|------|---------|
| **5017** | `of_ocr_wake_proxy` — lazy start `of_ocr_paddle`, прокси |
| **5018** | `of_ocr_paddle` — `ocr_paddle_service.py` (PaddleOCR model in memory) |

`of_ocr_idle_stop.timer` останавливает backend после окна idle (~30 мин wake file).

### База данных

- Только **PostgreSQL** (`DATABASE_URL`).
- Миграции: `app/db/miniapp_migrations.py` — вызываются при старте `main_web.py`.
- SQLite не использовать.

### Тесты

- Каталог: `tests/` (5 модулей, **unittest** — `pytest` в venv **не установлен**).
- Запуск:

```bash
cd /opt/of_bot_main
./venv/bin/python -m unittest discover -s tests -q
# или один файл:
./venv/bin/python -m unittest tests.test_architecture_invariants -q
```

| Файл | Что проверяет |
|------|----------------|
| `test_architecture_invariants.py` | routes без legacy; нет `static/miniapp/` duplicate |
| `test_business_flows.py` | сквозные сценарии (импортирует legacy для test harness) |
| `test_team_service.py`, `test_goal_service.py`, `test_payroll_late_income.py` | domain unit tests |

---

## 5) Стратегия изменений

### 1. Карта влияния

- route / service / repository / miniapp client (`static/miniapp/api/*`, views)
- side effects: payroll, notifications, goals, activity, bot
- для income create/OCR — **legacy + bridge**, не только services
- env-ветки: OCR, storage, timezone, URLs

### 2. Реализация

- новая логика → service + repository
- routes — HTTP-контракт и вызов service (исключение: income bridge)
- не импортировать legacy из routes
- минимальный diff; без «рефакторинга заодно»

### 3. Проверка

- `unittest` по затронутому домену
- UI → miniapp после `restart of_web_main` + bump `MINI_APP_VERSION` при cache issues
- UTF-8 (§6)
- income/payroll → пересчёт периодов

### 4. Выдача

- тематический diff
- **коммит/push только по просьбе пользователя**
- restart нужных systemd units

---

## 6) UTF-8 / защита от кракозябр (жёсткое правило)

Не выкатывать текстовые изменения без проверки UTF-8.

- исходники с русским текстом — **UTF-8 без BOM**
- Python IO: `encoding="utf-8"`
- не конвертировать в cp1251 / latin1
- перед deploy — искать `�`, mojibake (`Ð`, `Ñ`, `Ã`) в UI-строках
- не копипастить кириллицу из Word/чатов с неизвестной кодировкой в `static/miniapp/*`
- после restart — spot-check русских label в miniapp

---

## 7) Git

- репозиторий на **`master`**
- **коммит и push — только по явной просьбе пользователя**
- перед рискованной правкой: `git status`, `git diff`
- не коммитить: `.env`, `storage/`, `venv/`, `ocr_venv/` (уже в `.gitignore`)
- без `git push --force` на master без явного разрешения

---

## 8) Anti-spaghetti checklist

### Перед кодом

- [ ] Прочитан pattern домена (route → service → repo)?
- [ ] Для income create/cancel/upload/OCR — смотрел legacy **и** bridge?
- [ ] SQL не в route?
- [ ] Учтены `access.py` / `admin_permissions.py`?
- [ ] Обновлены miniapp clients при смене API?
- [ ] Legacy не импортируется из routes?
- [ ] Side effects: payroll / notifications / goals / activity?

### Перед завершением

- [ ] `test_architecture_invariants` — если трогали routes или imports в `app/`
- [ ] unittest по домену — или явно указано почему нет
- [ ] нет секретов в коде/доках
- [ ] нет `static/miniapp/` в корне репо
- [ ] русский UI без кракозябр
- [ ] нет `.bak_*` в `app/` (только git)

### Типичные ошибки

- править UI, забыв route/service payload
- payroll: путать pending / paid / early batch
- чинить list/delete income, сломав legacy create/OCR
- achievement type только во frontend — без `activity_service.py` + `insightConfig.js`
- править `ocr_venv` вместо `scripts/`
- считать декораторы в `api_miniapp_legacy.py` живыми routes

---

## 9) Стиль работы агента

**Делать:** короткий план → минимальный diff → все связанные файлы в одном батче → честно сообщать блокеры (sudo, память, нет unittest).

**Не делать:** большие рефакторинги, лишние абстракции, коммиты без просьбы, удаление storage/venv/OCR.

**Отчёт:** что изменилось, что проверено, нужен ли restart (`of_web_main`, `of_bot_main`).

---

## 10) Политика SESSION.md

**Нужен** — лёгкий operational context, который git не заменяет.

| Git | SESSION.md |
|-----|------------|
| история кода | что проверить вручную после deploy |
| diff | временные caveats и решения сессии |

- только свежее и actionable
- без длинной хронологии
- без секретов
- подчищать при устаревании

---

## 11) Insight Banners (карусельные блоки)

Три карусели: **Leaderboard**, **Achievements**, **Risk** (+ API best-checks).

**Frontend (`app/web/static/miniapp/insights/`):**

| Файл | Роль |
|------|------|
| `renderInsightBanners.js` | mount, load, UI |
| `insightSlides.js` | тексты слайдов |
| `insightConfig.js` | `ACHIEVEMENT_BANNER_TYPES`, цвета, лимиты |
| `insightVisibility.js` | `resolveInsightContext` — кто что видит |
| `insightData.js` | fetch API |
| `insightJournal.js`, `insightActions.js`, `insightSlideBuilder.js`, `insightApp.js` | journal UX, actions |
| `components/InsightCarousel.js` | карусель |

**Backend:**

| Route | Service |
|-------|---------|
| `leaderboard_routes` | `leaderboard_service` |
| `activity_routes` | `activity_service` (`ACHIEVEMENT_EVENT_TYPES`) |
| `risk_routes` | `risk_service` |
| `insight_best_check_routes` → `/insights/best-checks` | `insight_best_check_service` |

**DOM mount points:**

- `#insight-banners-agency` — owner agency (StatsView)
- `#insight-banners-team` — страница команды
- `#insight-banners-income` — OperatorIncomeView
- `#insight-banners-admin` — admin stats

**Как добавить achievement type:**

1. `activity_service.py` → `ACHIEVEMENT_EVENT_TYPES`
2. `insightConfig.js` → `ACHIEVEMENT_BANNER_TYPES`
3. `insightSlides.js` → формат текста

Не добавлять routine `income_approved` в banners — оплаты идут через notification flow.

**После правок:** bump `MINI_APP_VERSION` в `.env` + `restart of_web_main`.

### View-as через бота (owner only)

**Зачем:** owner (Telegram `8325953717`) может открыть mini app **с серверной сессией выбранного пользователя** (роль, operator_id, scope, все API). Telegram не подменяет `initData` — «как он видит» = access context на сервере, не UI-эмуляция в профиле.

**В mini app нет impersonation UI/API** — только bot flow:

| Шаг | Где |
|-----|-----|
| `/viewas` или reply «Смотреть как…» | `app/bot/handlers/view_as.py` |
| Inline picker пользователей | callback `va_pick_{user_id}` |
| Одноразовый token (~15 мин) | `app/services/view_as_service.py` → таблица `miniapp_view_as_tokens` |
| WebApp «Открыть как …» | `MINI_APP_URL?as=TOKEN&v=…` |
| Auth с token | `POST /api/miniapp/auth` + `as_token` в body; `init.js` читает `?as=` из URL |

**Обычные кнопки без `?as=` не менялись:** reply «Открыть приложение», MenuButtonWebApp, inline «Открыть OFBOT».

**После правок view-as:** bump `MINI_APP_VERSION`, `restart of_web_main` + `restart of_bot_main`.

**Проверка:**

1. Обычная кнопка «Открыть приложение» → owner-профиль
2. `/viewas` → список с именами как в app
3. WebApp «Открыть как X» → UI/данные target user
4. Закрыть app → обычная кнопка → снова owner
5. Повтор token / просрочен / чужой tg → 403
