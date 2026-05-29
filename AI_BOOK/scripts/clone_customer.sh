#!/usr/bin/env bash
set -euo pipefail

# Clone an existing OFBOT deployment into an independent customer instance.
# Run on the server as root.
#
# Required environment:
#   CLIENT_SLUG       short slug, for example artur2
#   BOT_TOKEN         target customer bot token
#   WEB_PORT          free local web port, for example 5003
#   HTTPS_PORT        free public HTTPS port, for example 8445
#
# Optional environment:
#   SOURCE_DIR        default: /opt/OFBOT
#   DOMAIN            default: 45-130-127-118.sslip.io
#   DB_NAME           default: ofbot_${CLIENT_SLUG}_db
#   SERVICE_PREFIX    default: ofbot_${CLIENT_SLUG}
#   ROTATE_BACKUP_DIR default: /opt/.ofbot_last_clone_backup
#
# This script intentionally does not store real tokens in files outside the
# customer's .env. Keep the generated .env protected on the server.

SOURCE_DIR="${SOURCE_DIR:-/opt/OFBOT}"
DOMAIN="${DOMAIN:-45-130-127-118.sslip.io}"
CLIENT_SLUG="${CLIENT_SLUG:?CLIENT_SLUG is required}"
BOT_TOKEN="${BOT_TOKEN:?BOT_TOKEN is required}"
WEB_PORT="${WEB_PORT:?WEB_PORT is required}"
HTTPS_PORT="${HTTPS_PORT:?HTTPS_PORT is required}"
DB_NAME="${DB_NAME:-ofbot_${CLIENT_SLUG}_db}"
SERVICE_PREFIX="${SERVICE_PREFIX:-ofbot_${CLIENT_SLUG}}"
TARGET_DIR="/opt/ofbot_${CLIENT_SLUG}"
ROTATE_BACKUP_DIR="${ROTATE_BACKUP_DIR:-/opt/.ofbot_last_clone_backup}"
MINI_APP_URL="https://${DOMAIN}:${HTTPS_PORT}/miniapp"
WEB_APP_URL="http://45.130.127.118:${WEB_PORT}"

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing command: $1" >&2; exit 2; }
}

need_cmd psql
need_cmd pg_dump
need_cmd rsync
need_cmd systemctl
need_cmd caddy
need_cmd curl
need_cmd python3

[ "$(id -u)" = "0" ] || { echo "run as root" >&2; exit 2; }
[ -d "$SOURCE_DIR" ] || { echo "source dir not found: $SOURCE_DIR" >&2; exit 2; }
[ ! -e "$TARGET_DIR" ] || { echo "target already exists: $TARGET_DIR" >&2; exit 3; }

if sudo -u postgres psql -Atc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1; then
  echo "database already exists: ${DB_NAME}" >&2
  exit 3
fi
if ss -ltn | awk '{print $4}' | grep -q ":${WEB_PORT}$"; then
  echo "web port already in use: ${WEB_PORT}" >&2
  exit 3
fi
if ss -ltn | awk '{print $4}' | grep -q ":${HTTPS_PORT}$"; then
  echo "https port already in use: ${HTTPS_PORT}" >&2
  exit 3
fi
if systemctl list-unit-files | awk '{print $1}' | grep -qx "${SERVICE_PREFIX}_web.service"; then
  echo "service already exists: ${SERVICE_PREFIX}_web" >&2
  exit 3
fi

SOURCE_DB_URL="$(awk -F= '$1=="DATABASE_URL"{print $2}' "${SOURCE_DIR}/.env")"
[ -n "$SOURCE_DB_URL" ] || { echo "DATABASE_URL missing in source .env" >&2; exit 2; }

CLONE_DB_URL="$(SOURCE_DB_URL="$SOURCE_DB_URL" DB_NAME="$DB_NAME" python3 - <<'PY'
import os
from urllib.parse import urlsplit, urlunsplit
s = urlsplit(os.environ["SOURCE_DB_URL"])
print(urlunsplit((s.scheme, s.netloc, "/" + os.environ["DB_NAME"], s.query, s.fragment)))
PY
)"

echo "== rotational backup =="
rm -rf "$ROTATE_BACKUP_DIR"
mkdir -p "$ROTATE_BACKUP_DIR"
tar -czf "${ROTATE_BACKUP_DIR}/source_files.tgz" \
  --exclude="$(basename "$SOURCE_DIR")/.codex_file_backups" \
  --exclude="$(basename "$SOURCE_DIR")/.codex_db_backups" \
  -C "$(dirname "$SOURCE_DIR")" "$(basename "$SOURCE_DIR")"
pg_dump "$SOURCE_DB_URL" | gzip > "${ROTATE_BACKUP_DIR}/source_db.sql.gz"
cp /etc/caddy/Caddyfile "${ROTATE_BACKUP_DIR}/Caddyfile"

echo "== database clone =="
DB_OWNER="$(sudo -u postgres psql -Atc "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()" "$SOURCE_DB_URL" | head -n1 || true)"
[ -n "$DB_OWNER" ] || DB_OWNER=postgres
sudo -u postgres createdb -O "$DB_OWNER" "$DB_NAME"
pg_dump "$SOURCE_DB_URL" | psql "$CLONE_DB_URL" >/tmp/ofbot_clone_customer_restore.log

echo "== file clone =="
rsync -a \
  --exclude ".codex_file_backups" \
  --exclude ".codex_db_backups" \
  --exclude "__pycache__" \
  "${SOURCE_DIR}/" "${TARGET_DIR}/"
find "$TARGET_DIR" -type d -name __pycache__ -prune -exec rm -rf {} +

echo "== env =="
BOT_TOKEN="$BOT_TOKEN" CLONE_DB_URL="$CLONE_DB_URL" TARGET_DIR="$TARGET_DIR" WEB_PORT="$WEB_PORT" MINI_APP_URL="$MINI_APP_URL" WEB_APP_URL="$WEB_APP_URL" python3 - <<'PY'
import os
from pathlib import Path
p = Path(os.environ["TARGET_DIR"]) / ".env"
vals = {
    "BOT_TOKEN": os.environ["BOT_TOKEN"],
    "MINI_APP_URL": os.environ["MINI_APP_URL"],
    "WEB_APP_URL": os.environ["WEB_APP_URL"],
    "WEB_PORT": os.environ["WEB_PORT"],
    "DB_PATH": os.environ["TARGET_DIR"] + "/of_bot.db",
    "DATABASE_URL": os.environ["CLONE_DB_URL"],
    "PADDLE_OCR_PYTHON": os.environ["TARGET_DIR"] + "/ocr_venv/bin/python",
    "PADDLE_OCR_RUNNER": os.environ["TARGET_DIR"] + "/AI_BOOK/scripts/ocr_paddle_runner.py",
    "PADDLE_OCR_URL": "http://127.0.0.1:5017/ocr",
}
lines = p.read_text().splitlines()
out = []
seen = set()
for line in lines:
    if "=" in line and not line.lstrip().startswith("#"):
        k = line.split("=", 1)[0].strip()
        if k in vals:
            out.append(k + "=" + vals[k])
            seen.add(k)
            continue
    out.append(line)
for k, v in vals.items():
    if k not in seen:
        out.append(k + "=" + v)
p.write_text("\n".join(out) + "\n")
PY

echo "== systemd =="
cat >/etc/systemd/system/${SERVICE_PREFIX}_web.service <<UNIT
[Unit]
Description=OFBOT ${CLIENT_SLUG} Web
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=${TARGET_DIR}
EnvironmentFile=${TARGET_DIR}/.env
ExecStart=${TARGET_DIR}/venv/bin/python main_web.py
Restart=always
RestartSec=5
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/systemd/system/${SERVICE_PREFIX}_bot.service <<UNIT
[Unit]
Description=OFBOT ${CLIENT_SLUG} Bot
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=${TARGET_DIR}
EnvironmentFile=${TARGET_DIR}/.env
ExecStart=${TARGET_DIR}/venv/bin/python main_bot.py
Restart=always
RestartSec=5
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=multi-user.target
UNIT

echo "== caddy =="
DOMAIN="$DOMAIN" HTTPS_PORT="$HTTPS_PORT" WEB_PORT="$WEB_PORT" python3 - <<'PY'
import os
from pathlib import Path
p = Path("/etc/caddy/Caddyfile")
s = p.read_text()
domain = os.environ["DOMAIN"]
https_port = os.environ["HTTPS_PORT"]
web_port = os.environ["WEB_PORT"]
needle = f"{domain}:{https_port}"
block = (
    f"\nhttps://{domain}:{https_port} {{\n"
    f"    reverse_proxy localhost:{web_port}\n"
    f"    tls /etc/letsencrypt/live/{domain}/fullchain.pem /etc/letsencrypt/live/{domain}/privkey.pem\n"
    f"}}\n"
)
if needle not in s:
    p.write_text(s + block)
PY
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy

echo "== migrations and start =="
systemctl daemon-reload
"${TARGET_DIR}/venv/bin/python" "${TARGET_DIR}/AI_BOOK/scripts/run_miniapp_migrations.py"
"${TARGET_DIR}/venv/bin/python" -m py_compile \
  "${TARGET_DIR}/main_web.py" \
  "${TARGET_DIR}/main_bot.py" \
  "${TARGET_DIR}/app/web/api_miniapp.py" \
  "${TARGET_DIR}/app/db/miniapp_migrations.py"
systemctl enable "${SERVICE_PREFIX}_web" "${SERVICE_PREFIX}_bot" >/dev/null
systemctl start "${SERVICE_PREFIX}_web" "${SERVICE_PREFIX}_bot"
sleep 5
systemctl is-active "${SERVICE_PREFIX}_web" "${SERVICE_PREFIX}_bot"

echo "== smoke =="
curl -k -s -o /tmp/ofbot_${CLIENT_SLUG}_miniapp.html -w "miniapp_http=%{http_code}\n" "$MINI_APP_URL"
BOT_TOKEN="$BOT_TOKEN" python3 - <<'PY'
import json
import os
import urllib.request
token = os.environ["BOT_TOKEN"]
data = json.load(urllib.request.urlopen(f"https://api.telegram.org/bot{token}/getMe", timeout=20))
print("bot=@" + data.get("result", {}).get("username", "?"))
PY

echo "DONE"
echo "path=${TARGET_DIR}"
echo "db=${DB_NAME}"
echo "web_port=${WEB_PORT}"
echo "mini_app=${MINI_APP_URL}"
echo "services=${SERVICE_PREFIX}_web ${SERVICE_PREFIX}_bot"
