# Rules

- Read `SESSION.md` before making decisions.
- Update `SESSION.md` after meaningful local/server changes.
- Do not store real tokens/passwords in `AI_BOOK`.
- Do not mix customer databases, bot tokens or web ports.
- One customer = one folder + one DB + one bot + one web service pair.
- Server deployment root is `/opt/`, not `/opt/of_bot_main`.
- Before risky server changes, make a rotational backup or replace the previous temporary backup. Do not create endless duplicate backups.
- For production/customer changes, verify:
  - correct bot via Telegram `getMe`;
  - correct DB name;
  - correct Mini App URL;
  - service is active;
  - no `getUpdates` conflict in logs.
- Prefer polling for these small customer bots unless webhook is explicitly needed.
