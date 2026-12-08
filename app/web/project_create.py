"""Private HTTPS form for passing a new bot token to the provisioner."""

from flask import Blueprint, abort, jsonify, render_template, request
from itsdangerous import BadData

from app.services.auth import is_admin
from app.services.project_request import enabled, send_request, serializer

project_create = Blueprint("project_create", __name__)


@project_create.after_request
def protect_response(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    )
    return response


@project_create.get("/project-create")
def project_form():
    if not enabled():
        abort(404)
    return render_template("project_create.html")


@project_create.post("/project-create")
def submit_project():
    if not enabled():
        abort(404)
    if request.content_length is None or request.content_length > 4096:
        abort(400)
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or any(
        not isinstance(data.get(key), str) for key in ("ticket", "owner", "token")
    ):
        abort(400)
    try:
        ticket = serializer().loads(data["ticket"], max_age=600)
    except BadData:
        return jsonify(message="Ссылка истекла. Откройте новую ссылку в боте."), 403
    if not is_admin(ticket["admin"]):
        return jsonify(message="Создание проектов недоступно."), 403
    try:
        result = send_request(ticket, data["owner"].strip(), data["token"].strip())
    except ValueError as exc:
        return jsonify(message=str(exc)), 400
    except OSError:
        return jsonify(message="Сервис создания временно недоступен."), 503
    if result.get("accepted") is True:
        return jsonify(message="Заявка принята. Результат придёт в основной бот."), 202
    return jsonify(message="Заявка уже принята или отклонена сервисом."), 409
