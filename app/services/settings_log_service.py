"""Spec item 26: log of money settings changes — commission (item 4), platforms, page binding to models,
expense categories. Who, when, what it was and what it became. Seen by the owner and team leads."""

import logging

from app.repositories import settings_log_repo as repo

log = logging.getLogger(__name__)

# setting key prefix -> filter group shown in the UI
SETTING_GROUPS = {
    "commission": "Комиссия",
    "platform": "Площадки",
    "page": "Модели и страницы",
    "expense_category": "Категории расходов",
    "role": "Роли",
    "payout": "Бонусы и вычеты",
    "split": "Разделение платежа",
    "bonus": "Тигрики и закрепы",
}

_CATEGORY_ACTIONS = {"create", "rename", "merge", "archive", "unarchive", "delete"}


def _s(value) -> str:
    return str(value if value is not None else "")[:300]


def record(setting: str, subject: str, before, after, user_id: str | None):
    """Writes one log row. Never breaks the change itself: errors are only logged."""
    try:
        repo.insert_entry(_s(setting), _s(subject), _s(before), _s(after), user_id)
    except Exception:
        log.exception("settings log write failed: %s", setting)


def record_category_changes(changes, user_id: str | None):
    for c in changes or []:
        action = c.get("action")
        if action not in _CATEGORY_ACTIONS:
            continue
        subject = c.get("before") or c.get("after") or ""
        record(f"expense_category_{action}", subject, c.get("before") or "", c.get("after") or "", user_id)


# Settings keys written by platform_service / model_group_service ("changes" of their answers).
_KNOWN_SETTINGS = {
    "platform_create", "platform_rename", "platform_delete", "platform_restore",
    "page_group", "page_model_rename", "page_model_delete", "page_model_percent", "page_percent",
    "page_platform",
    "role_operator", "role_create", "role_update", "role_delete", "role_assign", "role_person", "role_payroll", "role_payout",
    "team_lead",
}


def record_changes(changes, user_id: str | None):
    for c in changes or []:
        if c.get("setting") in _KNOWN_SETTINGS:
            record(c["setting"], c.get("subject") or "", c.get("before") or "", c.get("after") or "", user_id)


def list_log_payload(group: str = "", user_id: str = ""):
    prefix = group if group in SETTING_GROUPS else ""
    rows = repo.list_entries(prefix, (user_id or "").strip())
    return {
        "ok": True,
        "entries": rows,
        "groups": [{"id": k, "label": v} for k, v in SETTING_GROUPS.items()],
        "authors": repo.list_authors(),
    }, 200
