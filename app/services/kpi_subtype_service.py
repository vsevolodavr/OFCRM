"""KPI subtypes catalog service."""

from __future__ import annotations

import re
from uuid import uuid4

from app.repositories.kpi_subtypes_repo import (
    deactivate_kpi_subtype,
    get_kpi_subtype_by_external_id,
    get_kpi_subtype_by_id,
    insert_kpi_subtype,
    list_kpi_subtypes,
    update_kpi_subtype,
)

DEFAULT_KPI_SUBTYPES = [
    ("custom100", "Кастом $100+", "🎨", 10),
    ("story150", "История $150+", "📚", 20),
    ("rn", "RN", "💬", 30),
    ("ppv40", "PPV $40+", "🔒", 40),
    ("ladder", "Лестница", "📈", 50),
    ("game", "Игра/Лотерея", "🎲", 60),
]


def _slug_external_id(label: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", (label or "").strip().lower()).strip("_")
    return base[:48] or f"kpi_{uuid4().hex[:8]}"


def serialize_kpi_subtype(row: dict, to_str_fn) -> dict:
    return {
        "id": to_str_fn(row.get("id")),
        "external_id": row.get("external_id") or "",
        "label": row.get("label") or "",
        "icon": row.get("icon") or "🎯",
        "sort_order": int(row.get("sort_order") or 100),
        "is_active": bool(row.get("is_active", True)),
        "updated_at": row.get("updated_at"),
        "created_at": row.get("created_at"),
    }


def get_kpi_subtypes_payload(include_inactive_query: str | None, to_str_fn):
    include_inactive = include_inactive_query == "1"
    rows = list_kpi_subtypes(include_inactive=include_inactive)
    return {
        "ok": True,
        "subtypes": [serialize_kpi_subtype(r, to_str_fn) for r in rows],
    }, 200


def create_kpi_subtype_payload(data: dict, to_str_fn):
    label = (data.get("label") or "").strip()
    if not label:
        return {"ok": False, "error": "label_required"}, 400
    external_id = (data.get("external_id") or "").strip() or _slug_external_id(label)
    if get_kpi_subtype_by_external_id(external_id):
        external_id = f"{external_id}_{uuid4().hex[:6]}"
    icon = (data.get("icon") or "🎯").strip() or "🎯"
    try:
        sort_order = int(data.get("sort_order") or 100)
    except Exception:
        sort_order = 100
    row = insert_kpi_subtype(str(uuid4()), external_id, label, icon, sort_order)
    return {"ok": True, "subtype": serialize_kpi_subtype(row, to_str_fn)}, 200


def update_kpi_subtype_payload(subtype_id: str, data: dict, to_str_fn):
    current = get_kpi_subtype_by_id(subtype_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    label = (data.get("label") if "label" in data else current.get("label") or "").strip()
    if not label:
        return {"ok": False, "error": "label_required"}, 400
    icon = (data.get("icon") if "icon" in data else current.get("icon") or "🎯").strip() or "🎯"
    try:
        sort_order = int(data.get("sort_order", current.get("sort_order") or 100))
    except Exception:
        sort_order = 100
    is_active = bool(data.get("is_active", current.get("is_active", True)))
    row = update_kpi_subtype(subtype_id, label, icon, sort_order, is_active)
    return {"ok": True, "subtype": serialize_kpi_subtype(row, to_str_fn)}, 200


def delete_kpi_subtype_payload(subtype_id: str, to_str_fn):
    current = get_kpi_subtype_by_id(subtype_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    row = deactivate_kpi_subtype(subtype_id)
    return {"ok": True, "subtype": serialize_kpi_subtype(row, to_str_fn)}, 200
