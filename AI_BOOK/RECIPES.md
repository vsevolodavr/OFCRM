# Recipes

## Customer Clone Pattern

For a new customer, create:

```text
/opt/ofbot_client_name
database: ofbot_client_name_db
web port: next free port, for example 5003
Mini App: own HTTPS URL/port/subdomain
services:
  ofbot_client_name_web
  ofbot_client_name_bot
```

Required unique values:

- `BOT_TOKEN`
- `DATABASE_URL`
- `WEB_PORT`
- `MINI_APP_URL`
- systemd service names

Never share between customers:

- bot token;
- PostgreSQL DB;
- web port;
- Mini App backend route.

There is a local helper script template:

```text
AI_BOOK/scripts/clone_customer.sh
```

It clones from `/opt/OFBOT` by default, not from the customer production `/opt/of_bot_main`.

It is not deployed automatically. Copy/review it on the server, then run it as root with env vars:

```bash
CLIENT_SLUG=client1 \
BOT_TOKEN='...' \
WEB_PORT=5003 \
HTTPS_PORT=8445 \
bash clone_customer.sh
```

The script uses a rotational backup directory by default:

```text
/opt/.ofbot_last_clone_backup
```

It replaces the previous helper backup instead of creating endless duplicate archives.

## Conflict Check

Check these after cloning:

```text
systemctl is-active <web_service> <bot_service>
Telegram getMe returns expected bot username
Mini App URL returns HTTP 200
DATABASE_URL points to expected DB
logs have no getUpdates conflict
```

## Polling vs Webhook

Current choice: polling.

Why:

- simpler for many small bots on one server;
- no separate webhook endpoint per bot;
- easier to restart and clone;
- enough for teams up to around 30 people.

Use webhook later only if load grows or explicit webhook routing is required.
