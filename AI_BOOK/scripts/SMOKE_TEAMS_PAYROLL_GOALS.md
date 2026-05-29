# Smoke: команды, выплаты, бонусы, цели оператора

Скрипты проверяют **последний батч изменений** (не весь miniapp). Запуск только на staging:

```bash
cd /opt/OFBOT
AI_BOOK/scripts/run_smoke_teams_payroll_goals.sh
```

Общий staging smoke (шире по доменам):

```bash
./venv/bin/python AI_BOOK/scripts/staging_smoke.py
```

## Что проверяет `smoke_teams_payroll_goals.py`

| Кейс | Что ловит |
|------|-----------|
| `payroll/bonus-route-registered` | Забыли зарегистрировать `PUT .../payouts/<id>/bonus` или не перезапустили web → 404 вместо 401 |
| `income/operator-not-in-team-403` | Сняли гард дохода без команды → оператор без `miniapp_team_members` может вносить доход |
| `teams/dashboard-has-team-and-goal` | Сломали `team-dashboard` / per-team цель → `has_team=false`, нет `target_amount` у member |
| `teams/free-operators-list` | Нет `free_operators` / счётчика для owner → owner не видит «свободных» |
| `teams/goal-target-seeded` | Не создаётся строка в `miniapp_team_goal_targets` при членстве → пустые «Цели» |
| `payroll/manual-bonus-pay-operator-visibility` | Бонус не считается, pay не шлёт `payroll_paid`, оператор видит `bonus_amount`, повторный pay не 409 |

## Что дают эти smoke-тесты

**Дают (быстро, ~10–30 с):**

- Уверенность, что **критичные API и правила** после деплоя/restart работают на **реальной БД** staging (`ofbot_clone_db`).
- Изолированные записи с префиксом `SMOKE_TPG_*` — создаются и **удаляются** в конце; не трогают прод.
- Понятный отчёт `OK` / `FAIL` + JSON summary для CI или ручного прогона после merge.

**Не дают:**

- Проверку вёрстки miniapp (кнопка «Свободные», цвет, шторка бонуса) — только API/данные.
- Нагрузку, безопасность, все роли teamlead/owner edge cases.
- Замену полного `staging_smoke.py` или `tests/test_business_flows.py`.

## Ограничения

- Только `/opt/OFBOT` и `DATABASE_URL` с `ofbot_clone_db`.
- Для `free_operators` используется существующий owner из `OWNER_TELEGRAM_IDS` (5521486242), если он уже есть в `app_users`; иначе создаётся тестовый admin с этим TG.
- Нужен `venv` с `psycopg2` и доступ к PostgreSQL.

## После изменений в routes/services

```bash
sudo systemctl restart ofbot_web
AI_BOOK/scripts/run_smoke_teams_payroll_goals.sh
```
