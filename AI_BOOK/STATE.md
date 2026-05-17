# Current State

Server root for deployments: `/opt/`

Current server projects:

| Purpose | Path | Bot | DB | Web port | Mini App | Services |
|---|---|---|---|---:|---|---|
| Customer production | `/opt/of_bot_main` | `@FinanceArturAgency_bot` | `ofbot_db` | `5001` | `https://45-130-127-118.sslip.io:8443/miniapp` | `of_web_main`, `of_bot_main` |
| Personal clone | `/opt/OFBOT` | `@topofbot_bot` | `ofbot_clone_db` | `5002` | `https://45-130-127-118.sslip.io:8444/miniapp` | `ofbot_web`, `ofbot_bot` |

Expected future customer layout:

```text
/opt/ofbot_client_name
/opt/ofbot_another_client
/opt/ofbot_third_client
```

Future customer clones should be based on `/opt/OFBOT`, not on `/opt/of_bot_main`.

Each customer must have:

- own project folder under `/opt/`;
- own Telegram bot token;
- own PostgreSQL database;
- own web port;
- own Mini App URL;
- own systemd services.

Shared currently:

- OCR service: `http://127.0.0.1:5017/ocr`
- This is acceptable for small teams because OCR is stateless.

Customer production bot menu policy:

- `/opt/of_bot_main` reply menu is intentionally minimal.
- Operators: only `Открыть приложение 👑`.
- Admins: `Открыть приложение 👑` + `Рассылка`.
- Language handlers may remain available internally, but language/about reply buttons should not be shown in the main menu.

Payment requisites policy:

- Payment method/network is a group: `PayPal`, `Карта`, or a crypto network.
- Multiple active requisites are allowed inside one group, for example two `USDT TRC 20` wallets.
- Operators choose the payment method/network first, then a concrete active requisite inside that group.
- Income stores the selected `requisite_id` and a snapshot in `income_entries.meta_json.requisite`; old income must not change when admin edits current requisites.

OFBOT personal clone access:

- `/opt/OFBOT` is restricted to Telegram ID `8325953717`.
- `SUPER_ADMIN_IDS` in `/opt/OFBOT/.env` should stay `8325953717` unless user explicitly changes access.
- Legacy SQLite `users` and PostgreSQL `app_users` were both cleaned/restricted for that clone.
- Do not re-enable old demo `/start` behavior that auto-creates unknown users as admins.

Reply keyboard refresh rule:

- After every customer deploy that affects Mini App or bot menu behavior, bump `/opt/of_bot_main/.env` `MINI_APP_VERSION`.
- Restart `of_bot_main`.
- Send active admin/operator users a short message with `main_kb(tg_id)` so Telegram refreshes the cached reply WebApp button.
- This matters because Telegram may keep an old reply WebApp URL until a new reply keyboard is delivered.

Database rule:

- PostgreSQL is the only production database.
- Do not reintroduce SQLite `of_bot.db`, `DB_PATH`, `app.db.conn`, or SQLite-backed `app.db.users/models/income/goals/schema`.
- Bot roles and access must come only from PostgreSQL `app_users` and `operators`.
- Old bot project/stats/about/language handlers were removed because Mini App owns those flows.
