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


if __name__ == "__main__":
    unittest.main()

