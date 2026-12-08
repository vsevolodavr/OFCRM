import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tests import _db_guard  # noqa: E402,F401  (must run before any app import)
