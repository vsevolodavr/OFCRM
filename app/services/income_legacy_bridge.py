"""Temporary bridge for legacy income handlers.

This isolates route modules from direct legacy imports while the
income workflow is being moved to service/repository layers.
"""

from app.web.api_miniapp_legacy import (
    cancel_income as legacy_cancel_income,
    create_income as legacy_create_income,
    list_admin_screens as legacy_list_admin_screens,
    upload_income_screen as legacy_upload_income_screen,
    view_income_screen as legacy_view_income_screen,
)


def upload_income_screen_handler():
    return legacy_upload_income_screen()


def view_income_screen_handler(token: str):
    return legacy_view_income_screen(token)


def list_admin_screens_handler():
    return legacy_list_admin_screens()


def create_income_handler():
    return legacy_create_income()


def cancel_income_handler(entry_id: str):
    return legacy_cancel_income(entry_id)

