"""Notification-related SQL queries."""

import json

from app.db.pg import pg_exec, pg_fetch, pg_one


def list_admin_payment_notifications(status_filter: str, hidden_ids=None):
    """hidden_ids: notifications this admin can't decide (other teamleads' chatters, his own entries)."""
    return pg_fetch(
        """SELECT n.*, o.display_name AS operator_name
           FROM admin_notifications n
           LEFT JOIN operators o ON o.id = n.operator_id
           WHERE n.type = 'payment_confirmation'
             AND COALESCE(n.payload_json->>'target','admin') = 'admin'
             AND (%s = 'all' OR n.status::text = %s)
             AND NOT (n.id::text = ANY(%s))
           ORDER BY n.created_at DESC
           LIMIT 100""",
        (status_filter, status_filter, list(hidden_ids or [])),
    )


def count_new_admin_payment_notifications(hidden_ids=None):
    return pg_one(
        """SELECT COUNT(*) AS c
           FROM admin_notifications
           WHERE status='new'
             AND type='payment_confirmation'
             AND COALESCE(payload_json->>'target','admin')='admin'
             AND NOT (id::text = ANY(%s))""",
        (list(hidden_ids or []),),
    )


def dismiss_admin_notification(notif_id: str):
    return pg_exec(
        "UPDATE admin_notifications SET status='dismissed', dismissed_at=now() WHERE id=%s",
        (notif_id,),
    )


def list_operator_notifications(operator_id: str, status_filter: str):
    return pg_fetch(
        """SELECT id, type, related_entity_type, related_entity_id, status, title, body, payload_json, created_at, resolved_at
           FROM admin_notifications
           WHERE operator_id=%s
             AND type='payment_confirmation'
             AND COALESCE(payload_json->>'target','admin')='operator'
             AND (%s='all' OR status::text=%s)
           ORDER BY created_at DESC
           LIMIT 200""",
        (operator_id, status_filter, status_filter),
    )


def count_new_operator_notifications(operator_id: str):
    return pg_one(
        """SELECT COUNT(*) AS c
           FROM admin_notifications
           WHERE operator_id=%s
             AND type='payment_confirmation'
             AND COALESCE(payload_json->>'target','admin')='operator'
             AND status='new'""",
        (operator_id,),
    )


def dismiss_operator_notification(notif_id: str, operator_id: str):
    return pg_exec(
        """UPDATE admin_notifications
           SET status='dismissed', resolved_at=now(), dismissed_at=now()
           WHERE id=%s
             AND operator_id=%s
             AND type='payment_confirmation'
             AND COALESCE(payload_json->>'target','admin')='operator'""",
        (notif_id, operator_id),
    )


def dismiss_all_operator_notifications(operator_id: str):
    return pg_exec(
        """UPDATE admin_notifications
           SET status='dismissed', resolved_at=now(), dismissed_at=now()
           WHERE operator_id=%s
             AND type='payment_confirmation'
             AND COALESCE(payload_json->>'target','admin')='operator'
             AND status='new'""",
        (operator_id,),
    )


def get_admin_notification(notif_id: str):
    return pg_one("SELECT * FROM admin_notifications WHERE id = %s", (notif_id,))


def lock_admin_notification(notif_id: str, conn):
    return pg_one("SELECT * FROM admin_notifications WHERE id = %s FOR UPDATE", (notif_id,), conn=conn)


def lock_income_entry(entry_id: str, conn):
    return pg_one("SELECT * FROM income_entries WHERE id=%s FOR UPDATE", (entry_id,), conn=conn)


def list_income_entries_by_split_group(group_id: str, conn):
    return pg_fetch(
        """SELECT id, operator_id, entry_type, amount, status, meta_json, created_at, occurred_at
           FROM income_entries
           WHERE meta_json->'split'->>'group_id' = %s
           FOR UPDATE""",
        (group_id,),
        conn=conn,
    )


def get_income_entry(entry_id: str, conn):
    return pg_one("SELECT * FROM income_entries WHERE id=%s", (entry_id,), conn=conn)


def count_operator_kpi_for_day(operator_id: str, day_iso: str, conn):
    return pg_one(
        """SELECT COUNT(*)::int AS c
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type='kpi'
             AND occurred_at::date=%s::date""",
        (operator_id, day_iso),
        conn=conn,
    )


def delete_income_entry_events(entry_id: str, conn):
    return pg_exec("DELETE FROM income_entry_events WHERE income_entry_id=%s", (entry_id,), conn=conn)


def delete_income_entry(entry_id: str, conn):
    return pg_exec("DELETE FROM income_entries WHERE id=%s", (entry_id,), conn=conn)


def delete_other_income_notifications(entry_id: str, keep_notif_id: str | None, conn):
    if keep_notif_id:
        return pg_exec(
            """DELETE FROM admin_notifications
               WHERE related_entity_type='income_entry'
                 AND related_entity_id=%s
                 AND id<>%s""",
            (entry_id, keep_notif_id),
            conn=conn,
        )
    return pg_exec(
        """DELETE FROM admin_notifications
           WHERE related_entity_type='income_entry'
             AND related_entity_id=%s""",
        (entry_id,),
        conn=conn,
    )


def mark_cancel_notification_approved(notif_id: str, title: str, body: str, payload_json: str, conn):
    return pg_exec(
        """UPDATE admin_notifications
           SET status='approved',
               resolved_at=now(),
               title=%s,
               body=%s,
               payload_json=%s::jsonb
           WHERE id=%s""",
        (title, body, payload_json, notif_id),
        conn=conn,
    )


def approve_income_entry(entry_id: str, conn):
    return pg_exec(
        "UPDATE income_entries SET status='approved', approved_at=now(), updated_at=now() WHERE id=%s",
        (entry_id,),
        conn=conn,
    )


def reject_income_entry(entry_id: str, conn):
    return pg_exec(
        "UPDATE income_entries SET status='rejected', rejected_at=now(), updated_at=now() WHERE id=%s",
        (entry_id,),
        conn=conn,
    )


def set_income_rejection(entry_id: str, rejection: dict, conn):
    """Spec item 25: keeps the rejection reason on the entry (meta_json.rejection) for the chatter's card."""
    return pg_exec(
        "UPDATE income_entries SET meta_json = coalesce(meta_json, '{}'::jsonb) || jsonb_build_object('rejection', %s::jsonb) WHERE id=%s",
        (json.dumps(rejection, ensure_ascii=False, default=str), entry_id),
        conn=conn,
    )


def restore_income_status(entry_id: str, status: str, conn):
    return pg_exec(
        "UPDATE income_entries SET status=%s, updated_at=now() WHERE id=%s",
        (status, entry_id),
        conn=conn,
    )


def insert_income_event(entry_id: str, actor_user_id: str, event_type: str, comment: str | None, conn):
    return pg_exec(
        """INSERT INTO income_entry_events
           (income_entry_id, actor_user_id, event_type, comment)
           VALUES (%s, %s, %s, %s)""",
        (entry_id, actor_user_id, event_type, comment),
        conn=conn,
    )


def patch_admin_notification_payload(notif_id: str, patch: dict, conn):
    import json

    return pg_exec(
        """UPDATE admin_notifications
           SET payload_json = COALESCE(payload_json, '{}'::jsonb) || %s::jsonb
           WHERE id=%s""",
        (json.dumps(patch or {}), notif_id),
        conn=conn,
    )


def mark_admin_notification_status(notif_id: str, status: str, conn):
    return pg_exec(
        "UPDATE admin_notifications SET status=%s, resolved_at=now() WHERE id=%s",
        (status, notif_id),
        conn=conn,
    )


def delete_admin_notification(notif_id: str, conn):
    return pg_exec("DELETE FROM admin_notifications WHERE id=%s", (notif_id,), conn=conn)
