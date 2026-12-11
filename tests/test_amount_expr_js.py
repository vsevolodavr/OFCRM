"""Spec item 5: calculator in amount fields (app/web/static/miniapp/core/amountExpr.js), run with node."""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "app/web/static/miniapp/core/amountExpr.js"

CASES = [
    ("150+150", 300), ("1200-35", 1165), ("40*3", 120), ("300/2", 150),
    ("10,5+0,25", 10.75), ("1/3", 0.33), ("2/3", 0.67), ("(10+5)*2", 30), ("12", 12), ("12.5", 12.5),
    ("", 0), ("150+150=", 300), ("10×3", 30), ("9÷3", 3), ("0.1+0.2", 0.3), (" 100 - 1 ", 99),
    # invalid -> None (NaN): saving is refused
    ("5-10", None), ("5++", None), ("1/0", None), ("abc", None), ("1..2", None), ("(1+2", None),
]


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class AmountExprTests(unittest.TestCase):
    def test_cases(self):
        script = (
            "const X=require(process.argv[1]);"
            "const cases=JSON.parse(process.argv[2]);"
            "console.log(JSON.stringify(cases.map(c=>{const v=X.read(c);return Number.isNaN(v)?null:v;})));"
        )
        out = subprocess.run(
            ["node", "-e", script, str(MODULE), json.dumps([c for c, _ in CASES])],
            capture_output=True, text=True, timeout=20, check=True,
        ).stdout
        got = json.loads(out)
        for (expr, want), value in zip(CASES, got):
            self.assertEqual(value, want, f"{expr!r}")


if __name__ == "__main__":
    unittest.main()
