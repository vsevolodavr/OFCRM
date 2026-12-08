"""Per-account UI design/theme choice (spec item 18): same look on phone and computer."""

from __future__ import annotations

from app.db.pg import pg_exec, pg_one

DESIGNS = ("current", "clean")
THEMES = ("auto", "light", "dark")


def get_ui_prefs_payload(user_id):
    if not user_id:
        return {"ok": False, "error": "no_user"}, 401
    row = pg_one("SELECT design, theme FROM miniapp_user_ui_prefs WHERE user_id=%s", (str(user_id),))
    if not row:
        return {"ok": True, "prefs": None}, 200
    return {"ok": True, "prefs": {"design": row["design"], "theme": row["theme"]}}, 200


def save_ui_prefs_payload(user_id, body: dict):
    if not user_id:
        return {"ok": False, "error": "no_user"}, 401
    body = body or {}
    design = str(body.get("design") or "").strip()
    theme = str(body.get("theme") or "").strip()
    if design not in DESIGNS or theme not in THEMES:
        return {"ok": False, "error": "bad_value"}, 400
    pg_exec(
        """INSERT INTO miniapp_user_ui_prefs(user_id, design, theme)
           VALUES (%s, %s, %s)
           ON CONFLICT (user_id) DO UPDATE SET design=EXCLUDED.design, theme=EXCLUDED.theme, updated_at=now()""",
        (str(user_id), design, theme),
    )
    return {"ok": True, "prefs": {"design": design, "theme": theme}}, 200
