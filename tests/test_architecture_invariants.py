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
        for needle in [
            '"people"',
            '"teams"',
            '"goals"',
            '"notifications"',
            '"server_time"',
            '"updated_at"',
            '"versions"',
            "team_progress",
        ]:
            self.assertIn(needle, text)

    def test_bootstrap_supports_critical_mode_without_notifications(self):
        route = (ROOT / "app" / "web" / "routes" / "bootstrap_routes.py").read_text(encoding="utf-8")
        service = (ROOT / "app" / "services" / "bootstrap_service.py").read_text(encoding="utf-8")
        api = (ROOT / "app" / "web" / "static" / "miniapp" / "api" / "bootstrapApi.js").read_text(encoding="utf-8")
        self.assertIn("include_notifications=not critical", route)
        self.assertIn("include_notifications", service)
        self.assertIn("critical=1", api)

    def test_frontend_request_policy_is_centralized(self):
        client = (ROOT / "app" / "web" / "static" / "miniapp" / "api" / "client.js").read_text(encoding="utf-8")
        init = (ROOT / "app" / "web" / "static" / "miniapp" / "bootstrap" / "init.js").read_text(encoding="utf-8")
        self.assertIn("MAX_BACKGROUND_REQUESTS", client)
        self.assertIn("AbortController", client)
        self.assertIn('priority: "critical"', init)

    def test_snapshot_cache_supports_prefix_invalidation(self):
        text = (ROOT / "app" / "web" / "snapshot_cache.py").read_text(encoding="utf-8")
        for needle in [
            "invalidate_snapshots_by_prefixes",
            "_prefixes_for_write_path",
            '"/api/miniapp/screens/"',
        ]:
            self.assertIn(needle, text)

    def test_perf_tracks_stats_content_and_server_timing(self):
        perf = (ROOT / "app" / "web" / "static" / "miniapp" / "services" / "perf.js").read_text(encoding="utf-8")
        for needle in ["markStatsContent", "timeToStatsContent", "parseServerTiming", "criticalApiCount"]:
            self.assertIn(needle, perf)
        timing = (ROOT / "app" / "web" / "common" / "timing.py").read_text(encoding="utf-8")
        self.assertIn("Server-Timing", timing)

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

    def test_router_uses_screen_data_for_all_primary_pages(self):
        router = (ROOT / "app" / "web" / "static" / "miniapp" / "router.js").read_text(encoding="utf-8")
        for needle in [
            '"stats", "salary", "analytics", "income", "profile", "project"',
            'screenReady("income")',
            'screenReady("profile")',
            'screenReady("project")',
            "loadScreenData",
            "function screenReady",
            "renderRouteOrLoading",
        ]:
            self.assertIn(needle, router)
        self.assertIn("lazyJobs.push(global.loadIncomeHistoryDomain", router)
        self.assertNotIn("loadPayrollDomain?.", router)
        self.assertNotIn('queryReady("incomeSummary")', router)

    def test_analytics_uses_single_screen_source(self):
        analytics = (ROOT / "app" / "web" / "static" / "miniapp" / "views" / "admin" / "AdminAnalyticsView.js").read_text(encoding="utf-8")
        actions = (ROOT / "app" / "web" / "static" / "miniapp" / "actions" / "dataActions.js").read_text(encoding="utf-8")
        runtime = (ROOT / "app" / "web" / "static" / "miniapp" / "components" / "NotificationsRuntime.js").read_text(encoding="utf-8")
        for needle in ["refreshAnalyticsPageSoft", "analyticsVmMatchesPeriod"]:
            self.assertIn(needle, analytics if needle != "analyticsVmMatchesPeriod" else actions)
        self.assertNotIn("getAnalyticsPayrollTotal", analytics)
        self.assertIn("refreshAnalyticsPageSoft", runtime)
        self.assertIn("vm.finance", analytics)
        self.assertNotIn('"screen:analytics"', runtime)

    def test_salary_screen_waits_for_payroll_ready(self):
        screen_routes = (ROOT / "app" / "web" / "routes" / "screen_routes.py").read_text(encoding="utf-8")
        for needle in ["_payroll_payload_ready", "payroll_ready", "_admin_payroll_pair_for_screen"]:
            self.assertIn(needle, screen_routes)
        self.assertIn("_refresh_admin_payroll_pair_parallel", screen_routes)
        self.assertNotIn('"revenue_amount"', screen_routes)
        actions = (ROOT / "app" / "web" / "static" / "miniapp" / "actions" / "dataActions.js").read_text(encoding="utf-8")
        self.assertIn("function salaryScreenReady", actions)
        self.assertIn("_screenPayloadRenderable", actions)
        self.assertIn("ensureScreenLoaded", actions)
        router = (ROOT / "app" / "web" / "static" / "miniapp" / "router.js").read_text(encoding="utf-8")
        for needle in [
            'if (page === "salary") return screenReady("salary");',
            "scheduleScreenRetry",
            "finishRouteRender",
            'credentials: "same-origin"',
        ]:
            self.assertIn(needle, router if "credentials" not in needle else (ROOT / "app" / "web" / "static" / "miniapp" / "api" / "client.js").read_text(encoding="utf-8"))
        self.assertIn("DOMContentLoaded", (ROOT / "app" / "web" / "static" / "miniapp" / "bootstrap" / "init.js").read_text(encoding="utf-8"))

    def test_screen_routes_are_registered(self):
        api_text = (ROOT / "app" / "web" / "api_miniapp.py").read_text(encoding="utf-8")
        self.assertIn("register_screen_routes", api_text)
        screen_routes = (ROOT / "app" / "web" / "routes" / "screen_routes.py").read_text(encoding="utf-8")
        for needle in [
            '"/screens/stats"',
            '"/screens/salary"',
            '"/screens/analytics"',
            '"/screens/income"',
            '"/screens/profile"',
            '"/screens/project"',
        ]:
            self.assertIn(needle, screen_routes)
        view_models = (ROOT / "app" / "services" / "miniapp_view_models.py").read_text(encoding="utf-8")
        for needle in [
            "income_screen_payload",
            "profile_screen_payload",
            "project_screen_payload",
            "finance",
        ]:
            self.assertIn(needle, view_models)

    def test_store_has_screen_data(self):
        store = (ROOT / "app" / "web" / "static" / "miniapp" / "state" / "store.js").read_text(encoding="utf-8")
        for needle in ["screenData", "setScreenData", "getScreenVm"]:
            self.assertIn(needle, store)

    def test_frontend_has_real_teams_domain_loader(self):
        actions = (ROOT / "app" / "web" / "static" / "miniapp" / "actions" / "dataActions.js").read_text(encoding="utf-8")
        query_client = (ROOT / "app" / "web" / "static" / "miniapp" / "state" / "queryClient.js").read_text(encoding="utf-8")
        self.assertIn("async function loadTeamsDomain", actions)
        self.assertIn('loadQuery("teams"', actions)
        self.assertIn("setQueryData", query_client)
        self.assertIn("getTeamProgressFromVm", actions)
        self.assertIn("getIncomeScreenVm", actions)
        self.assertIn("getProfileScreenVm", actions)

    def test_views_do_not_force_team_dashboard_directly(self):
        views_dir = ROOT / "app" / "web" / "static" / "miniapp" / "views"
        offenders = []
        for js_file in views_dir.rglob("*.js"):
            text = js_file.read_text(encoding="utf-8")
            if "await loadTeamDashboard(true);" in text or "loadTeamDashboard(true)\n" in text:
                offenders.append(js_file.relative_to(ROOT).as_posix())
        self.assertEqual(offenders, [], f"Views bypass teams domain loader: {offenders}")

    def test_payroll_view_does_not_fallback_to_legacy_arrays(self):
        payroll = (ROOT / "app" / "web" / "static" / "miniapp" / "views" / "admin" / "AdminPayrollView.js").read_text(encoding="utf-8")
        self.assertNotIn("OPERATOR_PAYROLL || []", payroll)

    def test_frontend_has_no_legacy_summary_loaders(self):
        miniapp = ROOT / "app" / "web" / "static" / "miniapp"
        forbidden = [
            "loadProfileSummaryDomain",
            "loadIncomeSummaryDomain",
            "loadAnalyticsSummaryDomain",
            "loadPayrollSummaryDomain",
            "loadPayrollDomain",
            "loadOperatorPayroll",
            "loadModelPayroll",
            "loadMyPayroll",
            "async function loadPayroll",
            "clearLegacyScreenMirrors",
            "IncomeApi.summary",
            "PayrollApi.summary",
            "analyticsSummary",
            'queryReady("incomeSummary")',
            'queryReady("payrollSummary")',
            'queryReady("analyticsSummary")',
            'queryReady("profileSummary")',
            "payrollSummary:",
            "incomeSummary:",
            "analyticsSummary:",
            "profileSummary:",
            "S.analyticsScreen",
            "S.incomeSummary",
            "getAnalyticsPayrollTotal",
        ]
        offenders = []
        for js_file in miniapp.rglob("*.js"):
            text = js_file.read_text(encoding="utf-8")
            rel = js_file.relative_to(ROOT).as_posix()
            for needle in forbidden:
                if needle in text:
                    offenders.append(f"{rel}: {needle}")
        self.assertEqual(offenders, [], f"Legacy summary loaders remain: {offenders}")

    def test_achievements_ribbon_disabled_globally(self):
        config = (ROOT / "app" / "web" / "static" / "miniapp" / "insights" / "insightConfig.js").read_text(encoding="utf-8")
        visibility = (ROOT / "app" / "web" / "static" / "miniapp" / "insights" / "insightVisibility.js").read_text(encoding="utf-8")
        self.assertIn("ACHIEVEMENTS_RIBBON_ENABLED: false", config)
        self.assertIn('sectionId !== "achievements"', visibility)
        self.assertIn("applyInsightSectionPolicy", visibility)

    def test_main_pages_reserve_space_above_bottom_nav(self):
        app_css = (ROOT / "app" / "web" / "static" / "miniapp" / "styles" / "app.css").read_text(encoding="utf-8")
        design_css = (ROOT / "app" / "web" / "static" / "miniapp" / "styles" / "design-system.css").read_text(encoding="utf-8")
        for needle in [
            "--bnav-clearance:",
            "--bnav-scroll-pad:",
            "padding:14px 14px var(--bnav-scroll-pad)",
            "padding:var(--app-page-pad) var(--app-page-pad) var(--bnav-scroll-pad)",
        ]:
            self.assertIn(needle, app_css)
        for needle in [
            "padding:12px 12px var(--bnav-scroll-pad)",
            "padding-bottom:var(--bnav-scroll-pad)",
        ]:
            self.assertIn(needle, design_css)


if __name__ == "__main__":
    unittest.main()
