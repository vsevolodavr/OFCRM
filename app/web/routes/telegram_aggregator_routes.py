"""Telegram Aggregator plugin API routes."""
from __future__ import annotations

from functools import wraps

from flask import g, request

from app.plugins.telegram_aggregator import migrations
from app.plugins.telegram_aggregator import repository as repo
from app.plugins.telegram_aggregator import service
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import validate_init_data


def _payload(result, default_status: int = 200):
    if isinstance(result, tuple):
        data, status = result
        return jsonify_safe(data, status)
    return jsonify_safe(result, default_status)


def _body() -> dict:
    return request.get_json(silent=True) or {}


def _current_user_id() -> str:
    return str(getattr(g, "tgagg_tg_id", "") or "")


def _current_tgagg_user() -> dict | None:
    return getattr(g, "tgagg_user", None)


def _require_admin():
    user = _current_tgagg_user() or {}
    return user.get("role") == "admin"


def tgagg_require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        migrations.run_migrations()
        body = request.get_json(silent=True) or {}
        init_data = request.headers.get("X-Telegram-Init-Data") or body.get("init_data") or body.get("initData") or ""
        tg_user = validate_init_data(init_data)
        if not tg_user:
            return jsonify_safe({"ok": False, "error": "invalid_init_data"}, 403)
        telegram_id = int(tg_user.get("id") or 0)
        user = repo.get_user(telegram_id)
        if not user or (user.get("status") or "") != "active":
            return jsonify_safe({"ok": False, "error": "access_denied"}, 403)
        display_name = " ".join(
            part for part in [tg_user.get("first_name") or "", tg_user.get("last_name") or ""] if part
        ).strip()
        repo.update_user_profile(
            telegram_id,
            display_name=display_name,
            username=tg_user.get("username") or "",
            avatar_url=tg_user.get("photo_url") or "",
        )
        user = repo.get_user(telegram_id) or user
        g.tgagg_tg_id = telegram_id
        g.tgagg_user = user
        return fn(*args, **kwargs)

    return wrapper


def register_telegram_aggregator_routes(bp):
    @bp.route("/telegram-aggregator/status", methods=["GET"])
    @tgagg_require_auth
    def tgagg_status():
        return _payload(service.status_payload())

    @bp.route("/telegram-aggregator/auth", methods=["POST"])
    @tgagg_require_auth
    def tgagg_auth():
        user = _current_tgagg_user() or {}
        return jsonify_safe(
            {
                "ok": True,
                "role": user.get("role") or "operator",
                "tg_id": getattr(g, "tgagg_tg_id", 0),
                "display_name": user.get("display_name") or "",
                "username": user.get("username") or "",
            }
        )

    @bp.route("/telegram-aggregator/accounts", methods=["GET"])
    @tgagg_require_auth
    def tgagg_accounts():
        return _payload(service.list_accounts_payload())

    @bp.route("/telegram-aggregator/users", methods=["GET"])
    @tgagg_require_auth
    def tgagg_users():
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        return _payload(service.list_users_payload())

    @bp.route("/telegram-aggregator/users", methods=["POST"])
    @tgagg_require_auth
    def tgagg_upsert_user():
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        return _payload(service.upsert_user_payload(_current_user_id(), _body()))

    @bp.route("/telegram-aggregator/users/<telegram_id>", methods=["DELETE"])
    @tgagg_require_auth
    def tgagg_disable_user(telegram_id):
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        return _payload(service.disable_user_payload(_current_user_id(), telegram_id))

    @bp.route("/telegram-aggregator/accounts/login/start", methods=["POST"])
    @tgagg_require_auth
    def tgagg_login_start():
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        data = _body()
        return _payload(service.start_login_payload(_current_user_id(), data.get("phone") or "", data.get("label") or ""))

    @bp.route("/telegram-aggregator/accounts/login/code", methods=["POST"])
    @tgagg_require_auth
    def tgagg_login_code():
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        data = _body()
        return _payload(service.confirm_code_payload(_current_user_id(), data.get("login_token") or "", data.get("code") or ""))

    @bp.route("/telegram-aggregator/accounts/login/password", methods=["POST"])
    @tgagg_require_auth
    def tgagg_login_password():
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        data = _body()
        return _payload(
            service.confirm_password_payload(_current_user_id(), data.get("login_token") or "", data.get("password") or "")
        )

    @bp.route("/telegram-aggregator/accounts/<account_id>/disconnect", methods=["POST"])
    @tgagg_require_auth
    def tgagg_disconnect(account_id):
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        return _payload(service.disconnect_account_payload(_current_user_id(), account_id))

    @bp.route("/telegram-aggregator/accounts/<account_id>", methods=["DELETE"])
    @tgagg_require_auth
    def tgagg_delete_account(account_id):
        if not _require_admin():
            return _jsonify({"ok": False, "error": "forbidden"}, 403)
        return _payload(service.delete_account_payload(_current_user_id(), account_id, bool(_body().get("delete_dialogs"))))

    @bp.route("/telegram-aggregator/sync", methods=["POST"])
    @tgagg_require_auth
    def tgagg_sync():
        data = _body()
        return _payload(service.sync_account_payload(_current_user_id(), data.get("account_id") or None))

    @bp.route("/telegram-aggregator/dialogs", methods=["GET"])
    @tgagg_require_auth
    def tgagg_dialogs():
        return _payload(
            service.list_dialogs_payload(
                request.args.get("filter") or "all",
                request.args.get("account_id") or None,
                request.args.get("q") or "",
            )
        )

    @bp.route("/telegram-aggregator/dialogs/<dialog_id>/messages", methods=["GET"])
    @tgagg_require_auth
    def tgagg_messages(dialog_id):
        return _payload(service.get_messages_payload(_current_user_id(), dialog_id))

    @bp.route("/telegram-aggregator/dialogs/<dialog_id>/send", methods=["POST"])
    @tgagg_require_auth
    def tgagg_send(dialog_id):
        return _payload(service.send_message_payload(_current_user_id(), dialog_id, _body().get("text") or ""))

    @bp.route("/telegram-aggregator/dialogs/<dialog_id>/read", methods=["POST"])
    @tgagg_require_auth
    def tgagg_read(dialog_id):
        return _payload(service.mark_read_payload(_current_user_id(), dialog_id))

    @bp.route("/telegram-aggregator/dialogs/<dialog_id>/assign", methods=["POST"])
    @tgagg_require_auth
    def tgagg_assign(dialog_id):
        data = _body()
        operator_id = data.get("operator_id") or getattr(g, "tgagg_tg_id", None)
        return _payload(service.assign_dialog_payload(_current_user_id(), dialog_id, operator_id))

    @bp.route("/telegram-aggregator/dialogs/<dialog_id>/note", methods=["POST"])
    @tgagg_require_auth
    def tgagg_note(dialog_id):
        return _payload(service.save_note_payload(_current_user_id(), dialog_id, _body().get("text") or ""))
