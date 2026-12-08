"""Server-Timing helpers for miniapp responses."""

from flask import Response


def attach_server_timing(response: Response, phases: dict[str, float]) -> Response:
    parts = []
    existing = (response.headers.get("Server-Timing") or "").strip()
    if existing:
        parts.append(existing)
    for name, dur in (phases or {}).items():
        try:
            ms = max(0.0, float(dur))
        except Exception:
            ms = 0.0
        parts.append(f"{name};dur={ms:.1f}")
    if parts:
        response.headers["Server-Timing"] = ", ".join(parts)
    return response
