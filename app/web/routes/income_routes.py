from app.web.api_miniapp_legacy import (
    cancel_income as legacy_cancel_income,
    create_income as legacy_create_income,
    list_admin_screens as legacy_list_admin_screens,
    list_income as legacy_list_income,
    require_admin,
    require_auth,
    upload_income_screen as legacy_upload_income_screen,
    view_income_screen as legacy_view_income_screen,
)


def register_income_routes(bp):
    @bp.route("/income/screens/upload", methods=["POST"])
    @require_auth
    def upload_income_screen_route():
        return legacy_upload_income_screen()

    @bp.route("/income/screens/<token>", methods=["GET"])
    @require_auth
    def view_income_screen_route(token):
        return legacy_view_income_screen(token)

    @bp.route("/admin/screens", methods=["GET"])
    @require_admin
    def list_admin_screens_route():
        return legacy_list_admin_screens()

    @bp.route("/income", methods=["GET"])
    @require_auth
    def list_income_route():
        return legacy_list_income()

    @bp.route("/income", methods=["POST"])
    @require_auth
    def create_income_route():
        return legacy_create_income()

    @bp.route("/income/<entry_id>/cancel", methods=["POST"])
    @require_auth
    def cancel_income_route(entry_id):
        return legacy_cancel_income(entry_id)
