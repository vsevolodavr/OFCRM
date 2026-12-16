"""Notification rule and anti-spam SQL."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def list_rules():
    return pg_fetch(
        """SELECT *
           FROM notification_rules
           ORDER BY enabled DESC, rule_type, created_at"""
    )


def get_rule(rule_id: str):
    return pg_one("SELECT * FROM notification_rules WHERE id=%s", (rule_id,))


def upsert_rule(rule_id: str | None, rule_type: str, enabled: bool, scope_type: str, scope_id: str | None, config_json: str, user_id: str):
    if rule_id:
        return pg_exec(
            """UPDATE notification_rules
               SET rule_type=%s, enabled=%s, scope_type=%s, scope_id=%s,
                   config_json=%s::jsonb, updated_at=now()
               WHERE id=%s
               RETURNING *""",
            (rule_type, enabled, scope_type, scope_id, config_json, rule_id),
        )
    return pg_exec(
        """INSERT INTO notification_rules
           (rule_type, enabled, scope_type, scope_id, config_json, created_by_user_id)
           VALUES (%s,%s,%s,%s,%s::jsonb,%s)
           RETURNING *""",
        (rule_type, enabled, scope_type, scope_id, config_json, user_id),
    )


def delete_rule(rule_id: str):
    return pg_exec("DELETE FROM notification_rules WHERE id=%s RETURNING id", (rule_id,))


def active_rules_for_event(event_type: str):
    return pg_fetch(
        """SELECT *
           FROM notification_rules
           WHERE enabled=true
             AND (
               rule_type=%s
               OR (rule_type='big_sale' AND %s IN ('big_sale_500_plus','big_sale_700_plus','big_sale_1000_plus','big_sale_1500_plus','big_sale_2000_plus'))
               OR (rule_type='kpi_day_3_plus' AND %s='kpi_day_3_plus')
             )
           ORDER BY created_at""",
        (event_type, event_type, event_type),
    )


def event_by_id(event_id: str):
    return pg_one(
        """SELECT ae.*, t.name AS team_name, COALESCE(o.display_name, u.display_name, o.telegram_username) AS operator_name,
                  u.id AS operator_user_id, u.telegram_id AS operator_tg_id
           FROM activity_events ae
           LEFT JOIN miniapp_teams t ON t.id=ae.team_id
           LEFT JOIN operators o ON o.id=ae.operator_id
           LEFT JOIN app_users u ON u.id=o.user_id
           WHERE ae.id=%s""",
        (event_id,),
    )


def target_owner_users():
    return pg_fetch(
        """SELECT id, telegram_id, display_name
           FROM app_users
           WHERE role='admin' AND status='active'
           ORDER BY created_at"""
    )


def target_teamlead_users(team_id: str | None):
    if not team_id:
        return []
    return pg_fetch(
        """SELECT u.id, u.telegram_id, u.display_name
           FROM miniapp_teams t
           JOIN app_users u ON (u.id::text=t.payload_json->>'teamlead_user_id'
                                OR COALESCE(t.payload_json->'teamlead_user_ids', '[]'::jsonb) ? u.id::text)
           WHERE t.id=%s
             AND t.is_active=true
             AND u.status='active'
             AND u.role='admin'""",
        (team_id,),
    )


def recent_log(rule_id: str, target_user_id: str, message_hash: str, cooldown_minutes: int):
    return pg_one(
        """SELECT id
           FROM notification_log
           WHERE rule_id=%s
             AND target_user_id=%s
             AND message_hash=%s
             AND sent_at > now() - (%s::text || ' minutes')::interval
           LIMIT 1""",
        (rule_id, target_user_id, message_hash, int(cooldown_minutes)),
    )


def insert_log(rule_id: str, event_id: str | None, target_user_id: str | None, target_chat_id, message_hash: str, status: str, error: str = ""):
    return pg_exec(
        """INSERT INTO notification_log
           (rule_id, event_id, target_user_id, target_chat_id, message_hash, status, error)
           VALUES (%s,%s,%s,%s,%s,%s,%s)
           RETURNING *""",
        (rule_id, event_id, target_user_id, target_chat_id, message_hash, status, error),
    )
