"""In-memory per-user rate limiting."""
from __future__ import annotations

import time
from collections import defaultdict, deque

from app.config import LLM_RATE_LIMIT_PER_MIN

_WINDOW_SEC = 60.0
_hits: dict[int, deque[float]] = defaultdict(deque)


def allow(telegram_id: int) -> bool:
    if int(LLM_RATE_LIMIT_PER_MIN or 0) <= 0:
        return True
    now = time.monotonic()
    bucket = _hits[int(telegram_id)]
    while bucket and now - bucket[0] > _WINDOW_SEC:
        bucket.popleft()
    if len(bucket) >= int(LLM_RATE_LIMIT_PER_MIN):
        return False
    bucket.append(now)
    return True


def reset_for_tests() -> None:
    _hits.clear()
