"""Telegram HTML messages for admin bot notifications."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from html import escape
from zoneinfo import ZoneInfo

from app.db.pg import pg_one
from app.repositories.teams_repo import get_operator_active_goal_state

_INCOME_KINDS = frozenset(
    {
        "payment_request",
        "standard_ocr_review",
        "kpi_review",
        "late_income_info",
        "cancel_request",
        "split_income_review",
        "income_record",
    }
)

_NOTE_LABELS = {
    "paypal_sender": "Имя отправителя",
    "card_comment": "Комментарий",
    "of": "OnlyFans",
    "tg": "Telegram",
}

_PAYMENT_TYPE_LABELS = {
    "card": "Карта",
    "paypal": "PayPal",
}

_DISPLAY_TZ = ZoneInfo("Europe/Moscow")


def _fmt_occurred_at(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return raw
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    local = dt.astimezone(_DISPLAY_TZ)
    return f"{local.day:02d}.{local.month:02d}.{local.year}, {local.hour:02d}:{local.minute:02d}"


def _fmt_requisite_value(req: dict) -> str:
    value = (req.get("value") or "").strip()
    payment_type = (req.get("payment_type") or "").strip().lower()
    if payment_type == "card":
        digits = re.sub(r"\D", "", value)
        if 13 <= len(digits) <= 19:
            return " ".join(digits[i : i + 4] for i in range(0, len(digits), 4))
    return value


def _requisite_display_title(req: dict) -> str:
    title = (req.get("title") or "").strip()
    payment_type = (req.get("payment_type") or "").strip().lower()
    network = (req.get("network") or "").strip()
    if title:
        return _PAYMENT_TYPE_LABELS.get(title.lower(), title)
    if network:
        return network
    return _PAYMENT_TYPE_LABELS.get(payment_type, payment_type)


def _fmt_money(amount) -> str:
    try:
        value = float(amount or 0)
    except (TypeError, ValueError):
        return "$0"
    if abs(value - round(value)) < 0.001:
        return f"${int(round(value))}"
    return f"${value:.2f}"


def _operator_row(operator_id: str | None, payload: dict) -> tuple[str, str | None]:
    name = (payload.get("operator_display_name") or "").strip()
    username = (payload.get("operator_username") or "").strip().lstrip("@") or None
    if operator_id and not name:
        row = pg_one(
            """SELECT COALESCE(o.display_name, u.display_name, 'Оператор') AS display_name,
                      u.username
               FROM operators o
               JOIN app_users u ON u.id = o.user_id
               WHERE o.id = %s""",
            (operator_id,),
        ) or {}
        name = (row.get("display_name") or "Оператор").strip()
        if not username:
            username = (row.get("username") or "").strip().lstrip("@") or None
    if not name:
        name = "Оператор"
    return name, username


def _goal_line(operator_id: str | None, payload: dict | None = None) -> str | None:
    if not operator_id:
        return None
    exclude_entry_id = (payload or {}).get("entry_id")
    goal = get_operator_active_goal_state(operator_id, exclude_entry_id=exclude_entry_id)
    target = float(goal.get("target_amount") or 0)
    done = float(goal.get("period_total") or 0)
    if target <= 0:
        return None
    pct = min(100, max(0, int(round((done / target) * 100))))
    return f"Цель периода: {_fmt_money(done)} / {_fmt_money(target)} ({pct}%)"


def _parse_note_fields(note: str) -> dict[str, str]:
    raw = (note or "").strip()
    if not raw:
        return {}
    fields: dict[str, str] = {}
    unknown: list[str] = []
    for part in re.split(r"\s*\|\s*", raw):
        chunk = (part or "").strip()
        if not chunk or ":" not in chunk:
            if chunk:
                unknown.append(chunk)
            continue
        key, value = chunk.split(":", 1)
        key = key.strip().lower()
        value = value.strip()
        if key == "paypal_recipient":
            continue
        if key in _NOTE_LABELS and value:
            fields[key] = value
        elif value:
            unknown.append(chunk)
    if unknown:
        fields["_extra"] = " | ".join(unknown)
    return fields


def _is_late_income_info(payload: dict) -> bool:
    kind = (payload.get("kind") or "").strip()
    if kind == "late_income_info":
        return True
    return bool(payload.get("late_income")) and not payload.get("require_action", True)


def _header_for_kind(kind: str, payload: dict | None = None) -> str:
    p = payload or {}
    if p.get("late_income"):
        if _is_late_income_info(p):
            return "📥 Долет зафиксирован"
        return "📥 Долет · на подтверждении"
    if kind == "cancel_request":
        return "❌ Запрос на отмену"
    if kind == "late_income_info":
        return "📥 Долет зафиксирован"
    if kind == "split_income_review":
        return "🔀 Разделённый чек"
    if kind == "kpi_review":
        return "📊 KPI · на подтверждении"
    if kind == "standard_ocr_review":
        return "🖼 OnlyFans · проверка скрина"
    return "💰 Заявка на подтверждение"


def _type_label(payload: dict) -> str:
    entry_type = (payload.get("type") or "").strip().lower()
    subtype = (payload.get("subtype") or "").strip()
    if subtype:
        subtype = _PAYMENT_TYPE_LABELS.get(subtype.lower(), subtype)
    if entry_type == "kpi":
        return subtype or "KPI"
    if entry_type == "standard":
        return subtype or "OnlyFans"
    if subtype:
        return subtype
    if entry_type == "alt":
        return "Crypto"
    return subtype or entry_type or "—"


def _append_note_fields(lines: list[str], payload: dict) -> None:
    note_fields = _parse_note_fields(payload.get("note") or "")
    if note_fields.get("paypal_sender"):
        lines.append(f"Имя отправителя: {escape(note_fields['paypal_sender'])}")
    if note_fields.get("card_comment"):
        lines.append(f"Комментарий: {escape(note_fields['card_comment'])}")
    if note_fields.get("of"):
        lines.append(f"OnlyFans: {escape(note_fields['of'])}")
    if note_fields.get("tg"):
        lines.append(f"Telegram: {escape(note_fields['tg'])}")
    if note_fields.get("_extra"):
        lines.append(f"Доп. инфо: {escape(note_fields['_extra'])}")


def _append_requisite_block(lines: list[str], payload: dict) -> None:
    req = payload.get("requisite") or {}
    req_title = _requisite_display_title(req)
    req_value = _fmt_requisite_value(req)
    if req_title and req_value:
        if lines and lines[-1] != "":
            lines.append("")
        lines.append(f"{escape(req_title)}: {escape(req_value)}")


def _goal_line_compact(operator_id: str | None, payload: dict | None = None) -> str | None:
    if not operator_id:
        return None
    exclude_entry_id = (payload or {}).get("entry_id")
    goal = get_operator_active_goal_state(operator_id, exclude_entry_id=exclude_entry_id)
    target = float(goal.get("target_amount") or 0)
    done = float(goal.get("period_total") or 0)
    if target <= 0:
        return None
    pct = min(100, max(0, int(round((done / target) * 100))))
    return f"Цель: {_fmt_money(done)} / {_fmt_money(target)} ({pct}%)"


def _format_late_income_message(payload: dict, operator_id: str | None) -> str:
    kind = (payload.get("kind") or "").strip()
    op_name, username = _operator_row(operator_id, payload)
    op_html = escape(op_name)
    if username and f"@{username.lower()}" not in op_name.lower():
        op_html = f"{op_html} @{escape(username)}"

    lines = [f"<b>{_header_for_kind(kind, payload)}</b>", "", f"Оператор: {op_html}"]

    model = (payload.get("model") or "—").strip()
    amount = payload.get("amount")
    type_label = _type_label(payload)
    occurred = _fmt_occurred_at((payload.get("late_income_occurred_at") or "").strip())

    if _is_late_income_info(payload):
        goal_line = _goal_line_compact(operator_id, payload) or _goal_line(operator_id, payload)
        if goal_line:
            lines.append(goal_line)
        if amount not in (None, "", 0, "0"):
            lines.append(f"{escape(model)} · {escape(type_label)} · {_fmt_money(amount)}")
        else:
            lines.append(f"{escape(model)} · {escape(type_label)}")
        if occurred:
            lines.append(f"🕐 {escape(occurred)}")
        _append_requisite_block(lines, payload)
        _append_note_fields(lines, payload)
        return "\n".join(lines)

    goal_line = _goal_line(operator_id, payload)
    if goal_line:
        lines.append(goal_line)

    lines.append(f"Модель: {escape(model)}")
    if amount not in (None, "", 0, "0"):
        lines.append(f"Сумма: {_fmt_money(amount)} · {escape(type_label)}")
    else:
        lines.append(f"Сумма: {escape(type_label)}")
    if occurred:
        lines.append(f"Когда был доход: {escape(occurred)}")

    _append_requisite_block(lines, payload)
    _append_note_fields(lines, payload)

    if kind == "split_income_review":
        partner = (payload.get("split_with_name") or "").strip()
        half = payload.get("half_amount")
        total = payload.get("amount")
        if partner:
            lines.append(f"Партнёр: {escape(partner)}")
        if half not in (None, "") and total not in (None, ""):
            lines.append(f"Доля: {_fmt_money(half)} + {_fmt_money(half)} = {_fmt_money(total)}")

    ocr = payload.get("ocr_review") or {}
    if kind == "standard_ocr_review" and ocr:
        ocr_amount = ocr.get("ocr_amount")
        entered = ocr.get("entered_amount")
        if ocr_amount is not None and entered is not None:
            lines.append(
                f"OCR: {_fmt_money(ocr_amount)} · введено: {_fmt_money(entered)}"
            )

    return "\n".join(lines)


def _format_income_message(payload: dict, operator_id: str | None) -> str:
    if payload.get("late_income"):
        return _format_late_income_message(payload, operator_id)

    kind = (payload.get("kind") or "").strip()
    op_name, username = _operator_row(operator_id, payload)
    op_html = escape(op_name)
    if username and f"@{username.lower()}" not in op_name.lower():
        op_html = f"{op_html} @{escape(username)}"

    lines = [f"<b>{_header_for_kind(kind, payload)}</b>", "", f"Оператор: {op_html}"]

    goal_line = _goal_line(operator_id, payload)
    if goal_line:
        lines.append(goal_line)

    model = (payload.get("model") or "—").strip()
    lines.append(f"Модель: {escape(model)}")

    amount = payload.get("amount")
    type_label = escape(_type_label(payload))
    if amount not in (None, "", 0, "0"):
        lines.append(f"Тип: {type_label} · {_fmt_money(amount)}")
    else:
        lines.append(f"Тип: {type_label}")

    if kind == "split_income_review":
        partner = (payload.get("split_with_name") or "").strip()
        half = payload.get("half_amount")
        total = payload.get("amount")
        if partner:
            lines.append(f"Партнёр: {escape(partner)}")
        if half not in (None, "") and total not in (None, ""):
            lines.append(f"Доля: {_fmt_money(half)} + {_fmt_money(half)} = {_fmt_money(total)}")

    if kind == "cancel_request":
        comment = (payload.get("comment") or "").strip()
        if comment:
            lines.append(f"Комментарий: {escape(comment)}")

    _append_requisite_block(lines, payload)
    _append_note_fields(lines, payload)

    ocr = payload.get("ocr_review") or {}
    if kind == "standard_ocr_review" and ocr:
        ocr_amount = ocr.get("ocr_amount")
        entered = ocr.get("entered_amount")
        if ocr_amount is not None and entered is not None:
            lines.append(
                f"OCR: {_fmt_money(ocr_amount)} · введено: {_fmt_money(entered)}"
            )

    return "\n".join(lines)


def _format_shift_message(payload: dict, title: str, body: str) -> str:
    op_name = escape((payload.get("operator_display_name") or "Оператор").strip())
    dates = payload.get("dates") or []
    dates_txt = ", ".join(str(d) for d in dates[:12])
    if len(dates) > 12:
        dates_txt += "…"
    lines = ["<b>📅 Заявка на смены</b>", "", f"Оператор: {op_name}"]
    if dates_txt:
        lines.append(f"Дни: {escape(dates_txt)}")
    if body:
        lines.append(escape(body.strip()))
    elif title:
        lines.append(escape(title.strip()))
    return "\n".join(lines)


def _format_fallback(title: str, body: str) -> str:
    title = (title or "").strip()
    body = (body or "Требуется действие в приложении.").strip()
    if title:
        return f"<b>{escape(title)}</b>\n{escape(body)}"
    return escape(body)


def format_admin_bot_message(
    payload: dict | None,
    *,
    operator_id: str | None = None,
    title: str = "",
    body: str = "",
) -> str:
    p = dict(payload or {})
    kind = (p.get("kind") or "").strip()
    if kind == "shift_request":
        return _format_shift_message(p, title, body)
    if kind in _INCOME_KINDS or p.get("entry_id"):
        return _format_income_message(p, operator_id)
    return _format_fallback(title, body)
