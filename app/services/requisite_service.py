"""Payment requisite service: flat list, group tree, CRUD."""

from __future__ import annotations

from uuid import uuid4

from app.db.pg import pg_one
from app.repositories.requisites_repo import (
    BUCKETS,
    count_active_group_children_detail,
    deactivate_payment_requisite,
    deactivate_requisite_group,
    deactivate_requisite_group_cascade,
    get_payment_requisite_by_id,
    get_payment_requisites,
    get_payment_requisites_version,
    get_requisite_group_by_id,
    insert_payment_requisite,
    insert_requisite_group,
    list_requisite_groups,
    reactivate_payment_requisite,
    reactivate_requisite_group,
    update_payment_requisite,
    update_payment_requisites_network_for_group,
    update_requisite_group,
)

BUCKET_LABELS = {
    "onlyfans": "OnlyFans",
    "kpi": "KPI",
    "crypto": "Crypto",
}

# Seed PayPal / Card groups: keep legacy payment_type binding until full requisite unification.
PROTECTED_CRYPTO_GROUP_MATCH_KINDS = frozenset({"paypal", "card"})


def is_protected_requisite_group(group: dict | None) -> bool:
    if not group:
        return False
    if (group.get("match_kind") or "").strip() in PROTECTED_CRYPTO_GROUP_MATCH_KINDS:
        return True
    if (group.get("bucket") or "").strip() == "crypto" and not group.get("parent_id"):
        name = (group.get("name") or "").strip().lower()
        if name in ("paypal", "карта"):
            return True
    return False

CRYPTO_NETWORKS = [
    "USDT TRC 20",
    "USDC Ethereum erc 20",
    "Bitcoin",
    "Ethereum",
    "Solana",
]


def serialize_group(row: dict, to_str_fn) -> dict:
    return {
        "id": to_str_fn(row.get("id")),
        "bucket": row.get("bucket") or "",
        "parent_id": to_str_fn(row.get("parent_id")) if row.get("parent_id") else None,
        "name": row.get("name") or "",
        "sort_order": int(row.get("sort_order") or 100),
        "is_active": bool(row.get("is_active", True)),
        "is_protected": is_protected_requisite_group(row),
        "match_kind": row.get("match_kind") or "",
        "match_value": row.get("match_value") or "",
        "updated_at": row.get("updated_at"),
        "created_at": row.get("created_at"),
    }


def serialize_requisite(row: dict, to_str_fn, group_paths: dict[str, list[str]] | None = None):
    gid = to_str_fn(row.get("group_id")) if row.get("group_id") else ""
    path = (group_paths or {}).get(gid, [])
    if not path and row.get("group_name"):
        path = [row.get("group_name") or ""]
    return {
        "id": to_str_fn(row.get("id")),
        "group_id": gid or None,
        "group_path": path,
        "bucket": row.get("group_bucket") or "",
        "match_kind": row.get("group_match_kind") or "",
        "match_value": row.get("group_match_value") or "",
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
        "xrp": "XRP",
        "ripple": "XRP",
        "xrp ripple": "XRP",
    }
    return aliases.get(network.lower(), network)


def entry_subtype_matches_crypto_requisite(entry_subtype: str, req_network: str, group: dict | None = None) -> bool:
    subtype = (entry_subtype or "").strip()
    network = (req_network or "").strip()
    if not subtype or not network:
        return False
    subtype_norm = normalize_requisite_network("crypto", subtype)
    network_norm = normalize_requisite_network("crypto", network)
    if subtype_norm == network_norm:
        return True
    if group:
        group_name = (group.get("name") or "").strip()
        group_match = (group.get("match_value") or "").strip()
        group_match_norm = normalize_requisite_network("crypto", group_match)
        group_name_norm = normalize_requisite_network("crypto", group_name)
        if subtype == group_name and (network_norm == group_match_norm or network_norm == group_name_norm):
            return True
        if subtype == group_match and network_norm == group_match_norm:
            return True
        if subtype_norm == group_match_norm and network_norm == group_match_norm:
            return True
    return False


def _build_group_paths(groups: list[dict], to_str_fn) -> dict[str, list[str]]:
    by_id = {to_str_fn(g["id"]): g for g in groups}
    paths: dict[str, list[str]] = {}

    def path_for(gid: str) -> list[str]:
        if gid in paths:
            return paths[gid]
        g = by_id.get(gid)
        if not g:
            paths[gid] = []
            return []
        parent_id = to_str_fn(g.get("parent_id")) if g.get("parent_id") else ""
        names = path_for(parent_id) if parent_id else []
        names = names + [g.get("name") or ""]
        paths[gid] = names
        return names

    for gid in by_id:
        path_for(gid)
    return paths


def _payment_type_network_from_group(group: dict) -> tuple[str, str]:
    kind = (group.get("match_kind") or "").strip()
    value = (group.get("match_value") or "").strip()
    if kind == "paypal":
        return "paypal", ""
    if kind == "card":
        return "card", ""
    if kind == "crypto_network":
        return "crypto", normalize_requisite_network("crypto", value)
    return "", ""


def _resolve_group_for_requisite(group_id: str, to_str_fn):
    group = get_requisite_group_by_id(group_id)
    if not group:
        return None, ({"ok": False, "error": "group_not_found"}, 404)
    if not group.get("is_active"):
        return None, ({"ok": False, "error": "group_inactive"}, 409)
    payment_type, network = _payment_type_network_from_group(group)
    return (group, payment_type, network), None


def _validate_group_payload(data: dict, *, is_create: bool) -> tuple[dict | None, tuple | None]:
    bucket = (data.get("bucket") or "").strip().lower()
    if is_create and bucket not in BUCKETS:
        return None, ({"ok": False, "error": "invalid_bucket"}, 400)
    name = (data.get("name") or "").strip()
    if not name:
        return None, ({"ok": False, "error": "name_required"}, 400)
    try:
        sort_order = int(data.get("sort_order") or 100)
    except Exception:
        sort_order = 100
    match_kind = (data.get("match_kind") or "").strip() or None
    match_value = (data.get("match_value") or "").strip()
    parent_id = (data.get("parent_id") or "").strip() or None
    return {
        "bucket": bucket,
        "name": name,
        "sort_order": sort_order,
        "match_kind": match_kind,
        "match_value": match_value,
        "parent_id": parent_id,
    }, None


def get_payment_requisites_payload(is_admin: bool, include_inactive_query: str | None, to_str_fn):
    include_inactive = bool(is_admin) and (include_inactive_query == "1")
    groups = list_requisite_groups(include_inactive=include_inactive)
    group_paths = _build_group_paths(groups, to_str_fn)
    rows = get_payment_requisites(include_inactive=include_inactive)
    version_row = get_payment_requisites_version()
    return {
        "ok": True,
        "version": (version_row or {}).get("version"),
        "groups": [serialize_group(g, to_str_fn) for g in groups],
        "requisites": [serialize_requisite(r, to_str_fn, group_paths) for r in rows],
    }, 200


def get_payment_requisites_tree_payload(is_admin: bool, include_inactive_query: str | None, to_str_fn):
    payload, status = get_payment_requisites_payload(is_admin, include_inactive_query, to_str_fn)
    if status != 200:
        return payload, status
    groups = payload.get("groups") or []
    requisites = payload.get("requisites") or []

    reqs_by_group: dict[str, list] = {}
    for r in requisites:
        gid = r.get("group_id") or ""
        reqs_by_group.setdefault(gid, []).append(r)
    for lst in reqs_by_group.values():
        lst.sort(key=lambda x: (x.get("sort_order", 100), x.get("title", "")))

    def nest_in_bucket(bucket: str, parent_id: str | None):
        if parent_id is None:
            children = [g for g in groups if g.get("bucket") == bucket and not g.get("parent_id")]
        else:
            children = [g for g in groups if g.get("parent_id") == parent_id and g.get("bucket") == bucket]
        children.sort(key=lambda x: (x.get("sort_order", 100), x.get("name", "")))
        out = []
        for g in children:
            gid = g["id"]
            out.append({
                **g,
                "children": nest_in_bucket(bucket, gid),
                "requisites": reqs_by_group.get(gid, []),
            })
        return out

    buckets = [
        {
            "id": bucket,
            "label": BUCKET_LABELS.get(bucket, bucket),
            "groups": nest_in_bucket(bucket, None),
        }
        for bucket in BUCKETS
    ]
    payload["tree"] = {"buckets": buckets}
    return payload, 200


def create_requisite_group_payload(data: dict, to_str_fn):
    parsed, err = _validate_group_payload(data, is_create=True)
    if err:
        return err
    bucket = parsed["bucket"]
    parent_id = parsed["parent_id"]
    if parent_id:
        parent = get_requisite_group_by_id(parent_id)
        if not parent:
            return {"ok": False, "error": "parent_not_found"}, 404
        if (parent.get("bucket") or "") != bucket:
            return {"ok": False, "error": "bucket_mismatch"}, 400
        if is_protected_requisite_group(parent):
            return {"ok": False, "error": "system_group_protected"}, 409
    match_kind = parsed["match_kind"]
    match_value = parsed["match_value"]
    if bucket == "crypto" and not match_kind and not parent_id:
        match_kind = "crypto_network"
    if bucket == "crypto" and match_kind == "crypto_network" and not match_value:
        match_value = parsed["name"]
    row = insert_requisite_group(
        group_id=str(uuid4()),
        bucket=bucket,
        parent_id=parent_id,
        name=parsed["name"],
        sort_order=parsed["sort_order"],
        match_kind=match_kind,
        match_value=match_value,
    )
    return {"ok": True, "group": serialize_group(row, to_str_fn)}, 200


def update_requisite_group_payload(group_id: str, data: dict, to_str_fn):
    current = get_requisite_group_by_id(group_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    if is_protected_requisite_group(current):
        return {"ok": False, "error": "system_group_protected"}, 409
    name = (data.get("name") if "name" in data else current.get("name") or "").strip()
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    try:
        sort_order = int(data.get("sort_order", current.get("sort_order") or 100))
    except Exception:
        sort_order = 100
    is_active = bool(data.get("is_active", current.get("is_active", True)))
    match_kind = data.get("match_kind") if "match_kind" in data else current.get("match_kind")
    match_value = (data.get("match_value") if "match_value" in data else current.get("match_value") or "").strip()
    if (match_kind or "").strip() == "crypto_network" and "match_value" not in data:
        match_value = name
    prev_match_value = (current.get("match_value") or "").strip()
    row = update_requisite_group(
        group_id=group_id,
        name=name,
        sort_order=sort_order,
        is_active=is_active,
        match_kind=match_kind,
        match_value=match_value,
    )
    if (match_kind or "").strip() == "crypto_network" and match_value and match_value != prev_match_value:
        update_payment_requisites_network_for_group(group_id, normalize_requisite_network("crypto", match_value))
    return {"ok": True, "group": serialize_group(row, to_str_fn)}, 200


def delete_requisite_group_payload(group_id: str, to_str_fn, *, cascade: bool = False, user_id: str | None = None):
    current = get_requisite_group_by_id(group_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    if is_protected_requisite_group(current):
        return {"ok": False, "error": "system_group_protected"}, 409
    detail = count_active_group_children_detail(group_id)
    if detail["total"] > 0 and not cascade:
        return {
            "ok": False,
            "error": "group_has_active_children",
            "child_groups": detail["child_groups"],
            "child_reqs": detail["child_reqs"],
        }, 409
    if cascade and detail["total"] > 0:
        row = deactivate_requisite_group_cascade(group_id, user_id=user_id)
    else:
        row = deactivate_requisite_group(group_id)
    return {"ok": True, "group": serialize_group(row, to_str_fn)}, 200


def restore_requisite_group_payload(group_id: str, to_str_fn):
    current = get_requisite_group_by_id(group_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    row = reactivate_requisite_group(group_id)
    return {"ok": True, "group": serialize_group(row, to_str_fn)}, 200


def restore_payment_requisite_payload(req_id: str, user_id: str, to_str_fn):
    current = get_payment_requisite_by_id(req_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    row = reactivate_payment_requisite(req_id, user_id)
    groups = list_requisite_groups(include_inactive=True)
    group_paths = _build_group_paths(groups, to_str_fn)
    return {"ok": True, "requisite": serialize_requisite(row, to_str_fn, group_paths)}, 200


def _find_group_id_for_legacy_payment(payment_type: str, network: str) -> str | None:
    if payment_type == "paypal":
        row = pg_one(
            """SELECT id FROM miniapp_requisite_groups
               WHERE bucket='crypto' AND is_active=true AND match_kind='paypal' LIMIT 1"""
        )
    elif payment_type == "card":
        row = pg_one(
            """SELECT id FROM miniapp_requisite_groups
               WHERE bucket='crypto' AND is_active=true AND match_kind='card' LIMIT 1"""
        )
    elif payment_type == "crypto":
        row = pg_one(
            """SELECT id FROM miniapp_requisite_groups
               WHERE bucket='crypto' AND is_active=true AND match_kind='crypto_network' AND match_value=%s LIMIT 1""",
            (network,),
        )
    else:
        return None
    return str(row["id"]) if row else None


def create_payment_requisite_payload(data: dict, user_id: str, req_id: str, to_str_fn):
    group_id = (data.get("group_id") or "").strip()
    if not group_id:
        payment_type = normalize_requisite_type(data.get("payment_type"))
        network = normalize_requisite_network(payment_type, data.get("network"))
        if payment_type:
            group_id = _find_group_id_for_legacy_payment(payment_type, network) or ""
    if not group_id:
        return {"ok": False, "error": "group_id_required"}, 400
    resolved, err = _resolve_group_for_requisite(group_id, to_str_fn)
    if err:
        return err
    group, payment_type, network = resolved
    if not payment_type:
        payment_type = normalize_requisite_type(data.get("payment_type"))
        network = normalize_requisite_network(payment_type, data.get("network"))
    if not payment_type:
        return {"ok": False, "error": "group_match_required"}, 400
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
        group_id=group_id,
        user_id=user_id,
    )
    full = get_payment_requisite_by_id(req_id) or row
    paths = _build_group_paths(list_requisite_groups(include_inactive=True), to_str_fn)
    return {"ok": True, "requisite": serialize_requisite(full, to_str_fn, paths)}, 200


def update_payment_requisite_payload(req_id: str, data: dict, user_id: str, to_str_fn):
    current = get_payment_requisite_by_id(req_id)
    if not current:
        return {"ok": False, "error": "not_found"}, 404
    group_id = (data.get("group_id") if "group_id" in data else to_str_fn(current.get("group_id")) or "").strip()
    if not group_id:
        return {"ok": False, "error": "group_id_required"}, 400
    resolved, err = _resolve_group_for_requisite(group_id, to_str_fn)
    if err:
        return err
    _group, payment_type, network = resolved
    if not payment_type:
        payment_type = normalize_requisite_type(data.get("payment_type") or current.get("payment_type"))
        network = normalize_requisite_network(payment_type, data.get("network") if "network" in data else current.get("network"))
    if not payment_type:
        return {"ok": False, "error": "invalid_payment_type"}, 400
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
        group_id=group_id,
        user_id=user_id,
    )
    full = get_payment_requisite_by_id(req_id) or row
    paths = _build_group_paths(list_requisite_groups(include_inactive=True), to_str_fn)
    return {"ok": True, "requisite": serialize_requisite(full, to_str_fn, paths)}, 200


def delete_payment_requisite_payload(req_id: str, user_id: str, to_str_fn):
    row = deactivate_payment_requisite(req_id=req_id, user_id=user_id)
    if not row:
        return {"ok": False, "error": "not_found"}, 404
    full = get_payment_requisite_by_id(req_id) or row
    paths = _build_group_paths(list_requisite_groups(include_inactive=True), to_str_fn)
    return {"ok": True, "requisite": serialize_requisite(full, to_str_fn, paths)}, 200
