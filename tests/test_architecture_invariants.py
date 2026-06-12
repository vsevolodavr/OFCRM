import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class ArchitectureInvariantTests(unittest.TestCase):
    def test_routes_do_not_import_legacy_module(self):
        routes_dir = ROOT / "app" / "web" / "routes"
        offenders = []
        for py_file in routes_dir.glob("*.py"):
            text = py_file.read_text(encoding="utf-8")
            if "api_miniapp_legacy" in text:
                offenders.append(py_file.name)
        self.assertEqual(offenders, [], f"Legacy imports remain in routes: {offenders}")

    def test_only_income_bridge_touches_legacy_directly(self):
        app_dir = ROOT / "app"
        offenders = []
        for py_file in app_dir.rglob("*.py"):
            text = py_file.read_text(encoding="utf-8")
            if "api_miniapp_legacy" not in text:
                continue
            rel = py_file.relative_to(ROOT).as_posix()
            if rel in {
                "app/services/income_legacy_bridge.py",
                "app/services/runtime_support_service.py",
                "app/web/api_miniapp_legacy.py",
            }:
                continue
            offenders.append(rel)
        self.assertEqual(offenders, [], f"Unexpected legacy dependencies: {offenders}")

    def test_no_duplicate_miniapp_static_tree(self):
        duplicate_static_tree = ROOT / "static" / "miniapp"
        self.assertFalse(
            duplicate_static_tree.exists(),
            "Duplicate static/miniapp tree exists; source of truth must be app/web/static/miniapp",
        )

    def test_bootstrap_route_does_not_import_legacy(self):
        text = (ROOT / "app" / "web" / "routes" / "bootstrap_routes.py").read_text(encoding="utf-8")
        self.assertNotIn("api_miniapp_legacy", text)

    def test_date_range_helper_exists(self):
        helper = ROOT / "app" / "db" / "date_range.py"
        self.assertTrue(helper.exists(), "date_range helper is required for timestamp-safe filters")

    def test_bootstrap_payload_contains_planned_sections(self):
        text = (ROOT / "app" / "services" / "bootstrap_service.py").read_text(encoding="utf-8")
        for needle in ['"people"', '"teams"', '"goals"', '"notifications"', '"server_time"', '"updated_at"', '"versions"']:
            self.assertIn(needle, text)

    def test_page_summary_routes_are_registered(self):
        route_needles = {
            "app/web/routes/income_routes.py": '"/income/summary"',
            "app/web/routes/payroll_routes.py": '"/payroll/summary"',
            "app/web/routes/profile_routes.py": '"/profile/summary"',
            "app/web/routes/stage4_analytics_routes.py": '"/analytics/summary"',
        }
        for rel, needle in route_needles.items():
            text = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn(needle, text)
        api_text = (ROOT / "app" / "web" / "api_miniapp.py").read_text(encoding="utf-8")
        self.assertIn("register_profile_routes", api_text)

    def test_income_summary_uses_valid_pending_status(self):
        repo = (ROOT / "app" / "repositories" / "income_repo.py").read_text(encoding="utf-8")
        self.assertIn("status='pending_admin'", repo)
        self.assertNotIn("status='new'),0) AS pending_amount", repo)

    def test_router_first_render_uses_page_summaries(self):
        router = (ROOT / "app" / "web" / "static" / "miniapp" / "router.js").read_text(encoding="utf-8")
        for needle in ['queryReady("incomeSummary")', 'queryReady("payrollSummary")', 'queryReady("analyticsSummary")']:
            self.assertIn(needle, router)
        self.assertIn("lazyJobs.push(global.loadIncomeHistoryDomain", router)
        self.assertIn("jobs.push(global.loadAnalyticsSummaryDomain", router)
        self.assertIn("jobs.push(global.loadProfileSummaryDomain", router)
        self.assertIn("renderCached(page);", router)
        self.assertNotIn("else renderRouteLoading(page);", router)
        self.assertNotIn("loadPayrollDomain?.", router)

    def test_frontend_has_real_teams_domain_loader(self):
        actions = (ROOT / "app" / "web" / "static" / "miniapp" / "actions" / "dataActions.js").read_text(encoding="utf-8")
        query_client = (ROOT / "app" / "web" / "static" / "miniapp" / "state" / "queryClient.js").read_text(encoding="utf-8")
        self.assertIn("async function loadTeamsDomain", actions)
        self.assertIn('loadQuery("teams"', actions)
        self.assertIn("setQueryData", query_client)

    def test_views_do_not_force_team_dashboard_directly(self):
        views_dir = ROOT / "app" / "web" / "static" / "miniapp" / "views"
        offenders = []
        for js_file in views_dir.rglob("*.js"):
            text = js_file.read_text(encoding="utf-8")
            if "await loadTeamDashboard(true);" in text or "loadTeamDashboard(true)\n" in text:
                offenders.append(js_file.relative_to(ROOT).as_posix())
        self.assertEqual(offenders, [], f"Views bypass teams domain loader: {offenders}")


if __name__ == "__main__":
    unittest.main()

