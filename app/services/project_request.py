"""Authorization and handoff for the main bot's project creation form."""

import json
import re
import socket
from secrets import token_urlsafe

from itsdangerous import URLSafeTimedSerializer

from app.config import PROJECT_CREATE_SECRET, PROJECT_CREATE_SOCKET, PROJECT_CREATE_URL
from app.services.auth import is_admin


def enabled() -> bool:
    return bool(PROJECT_CREATE_SOCKET and PROJECT_CREATE_URL.startswith("https://")
                and len(PROJECT_CREATE_SECRET) >= 32)


def serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(PROJECT_CREATE_SECRET, salt="ofbot-project-create-v1")


def make_link(user_id: int) -> str | None:
    if not enabled() or not is_admin(user_id):
        return None
    ticket = serializer().dumps({"admin": user_id, "nonce": token_urlsafe(24)})
    return f"{PROJECT_CREATE_URL.rstrip('/')}/project-create#ticket={ticket}"


def send_request(ticket: dict, owner_id: str, token: str) -> dict:
    if not re.fullmatch(r"[1-9][0-9]{0,15}", owner_id) or int(owner_id) >= 2**52:
        raise ValueError("Нужен числовой Telegram ID владельца.")
    if not re.fullmatch(r"[1-9][0-9]{4,15}:[A-Za-z0-9_-]{30,100}", token):
        raise ValueError("Проверьте формат токена BotFather.")
    payload = {**ticket, "owner": int(owner_id), "token": token}
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(12)
        client.connect(PROJECT_CREATE_SOCKET)
        client.sendall(json.dumps(payload).encode("utf-8") + b"\n")
        with client.makefile("rb") as response:
            try:
                result = json.loads(response.readline(4096))
            except (ValueError, UnicodeError) as exc:
                raise OSError("Invalid provisioner response") from exc
            if not isinstance(result, dict):
                raise OSError("Invalid provisioner response")
            return result
