"""Payment requisite service read payloads."""

from app.repositories.requisites_repo import (
    deactivate_payment_requisite,
    get_payment_requisite_by_id,
    get_payment_requisites,
    get_payment_requisites_version,
    insert_payment_requisite,
    update_payment_requisite,
)


def serialize_requisite(row: dict, to_str_fn):
    return {
        "id": to_str_fn(row.get("id")),
        "payment_type": row.get("payment_type") or "",
        "network": row.get("network") or "",
        "title": row.get("title") or "",
        "value": row.get("value") or "",
        "note": row.get("note") or "",
        "limit_amount": float(row.get("limit_amount") or 0),
        "limit_note": row.get("limit_note") or "",
        "is_active": bool(row.get("is_active", True)),
        "sort_order": int(row.get("sort_order") or 100),
        "updated_at": row.get("updated_at"),
        "created_at": row.get("created_at"),
    }


def get_payment_requisites_payload(is_admin: bool, include_inactive_query: str | None, to_str_fn):
    include_inactive = bool(is_admin) and (include_inactive_query == "1")
    rows = get_payment_requisites(include_inactive=include_inactive)
    version_row = get_payment_requisites_version()
    return {
        "ok": True,
        "version": (version_row or {}).get("version"),
        "requisites": [serialize_requisite(r, to_str_fn) for r in rows],
    }, 200


def normalize_requisite_type(value: str) -> str:
    v = (value or "").strip().lower()
    return v if v in ("paypal", "crypto", "card") else ""


def normalize_requisite_network(payment_type: str, value: str) -> str:
    network = (value or "").strip()
    if payment_type != "crypto":
        return ""
    aliases = {
        "usdt trc20": "USDT TRC 20",
        "usdt trc-20": "USDT TRC 20",
        "usdt trc 20": "USDT TRC 20",
        "usdc ethereum erc20": "USDC Ethereum erc 20",
        "usdc ethereum erc 20": "USDC Ethereum erc 20",
        "btc": "Bitcoin",
        "bitcoin": "Bitcoin",
        "eth": "Ethereum",
        "ethereum": "Ethereum",
        "sol": "Solana",
        "solana": "Solana",
    }
    return aliases.get(network.lower(), network)


def create_payment_requisite_payload(data: dict, user_id: str, req_id: str, to_str_fn):
    payment_type = normalize_requisite_type(data.get("payment_type"))
    if not payment_type:
        return {"ok": False, "error": "invalid_payment_type"}, 400
    network = normalize_requisite_network(payment_type, data.get("network"))
    title = (data.get("title") or network or payment_type).strip()
    value = (data.get("value") or "").strip()
    note = (data.get("note") or "").strip()
    limit_note = (data.get("limit_note") or "").strip()
    try:
        limit_amount = float(data.get("limit_amount") or 0) or None
    except Exception:
        limit_amount = None
    try:
        sort_order = int(data.get("sort_order") or 100)
    except Exception:
        sort_order = 100
    if not value:
        return {"ok": False, "error": "value_required"}, 400
    if payment_type == "crypto" and not network:
        return {"ok": False, "error": "network_required"}, 400
    row = insert_payment_requisite(
        req_id=req_id,
        payment_type=payment_type,
        network=network,
        title=title or network or payment_type,
        value=value,
        note=note,
        limit_amount=limit_amount,
        limit_note=limit_note,
        sort_order=sort_order,
        user_id=user_id,
    )
    return {"ok": True, "requisite": serialize_requisite(row, to_str_fn)}, 200


def update_payment_requisite_payload(req_id: str, data: dict, user_id: str, to_str_fn):
    current = get_payment_requisite_by_id(req_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    payment_type = normalize_requisite_type(data.get("payment_type") or current.get("payment_type"))
    if not payment_type:
        return {"ok": False, "error": "invalid_payment_type"}, 400
    network = normalize_requisite_network(payment_type, data.get("network") if "network" in data else current.get("network"))
    title = (data.get("title") if "title" in data else current.get("title") or "").strip()
    value = (data.get("value") if "value" in data else current.get("value") or "").strip()
    note = (data.get("note") if "note" in data else current.get("note") or "").strip()
    limit_note = (data.get("limit_note") if "limit_note" in data else current.get("limit_note") or "").strip()
    try:
        limit_amount = float(data.get("limit_amount") if "limit_amount" in data else current.get("limit_amount") or 0) or None
    except Exception:
        limit_amount = None
    is_active = bool(data.get("is_active", current.get("is_active", True)))
    try:
        sort_order = int(data.get("sort_order", current.get("sort_order") or 100))
    except Exception:
        sort_order = 100
    if not value:
        return {"ok": False, "error": "value_required"}, 400
    if payment_type == "crypto" and not network:
        return {"ok": False, "error": "network_required"}, 400
    row = update_payment_requisite(
        req_id=req_id,
        payment_type=payment_type,
        network=network,
        title=title or network or payment_type,
        value=value,
        note=note,
        limit_amount=limit_amount,
        limit_note=limit_note,
        is_active=is_active,
        sort_order=sort_order,
        user_id=user_id,
    )
    return {"ok": True, "requisite": serialize_requisite(row, to_str_fn)}, 200


def delete_payment_requisite_payload(req_id: str, user_id: str, to_str_fn):
    row = deactivate_payment_requisite(req_id=req_id, user_id=user_id)
    if not row:
        return {"ok": False, "error": "not_found"}, 404
    return {"ok": True, "requisite": serialize_requisite(row, to_str_fn)}, 200
