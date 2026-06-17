"""Turn ```chart JSON blocks into QuickChart image URLs for Rich Messages."""
from __future__ import annotations

import json
import re
from urllib.parse import quote

_CHART_BLOCK_RE = re.compile(r"```chart\s*\n([\s\S]*?)\n```", re.IGNORECASE)


def _build_quickchart_url(spec: dict) -> str:
    encoded = quote(json.dumps(spec, ensure_ascii=False, separators=(",", ":")))
    return f"https://quickchart.io/chart?c={encoded}"


def _normalize_chart_spec(raw: dict) -> dict | None:
    if not isinstance(raw, dict):
        return None
    if "type" in raw and "data" in raw:
        return raw
    labels = raw.get("labels")
    values = raw.get("values") or raw.get("data")
    if isinstance(labels, list) and isinstance(values, list) and labels and values:
        chart_type = str(raw.get("chart_type") or raw.get("type") or "bar")
        if chart_type == "bar":
            chart_type = "bar"
        return {
            "type": chart_type,
            "data": {
                "labels": [str(x) for x in labels],
                "datasets": [
                    {
                        "label": str(raw.get("label") or "Значение"),
                        "data": values,
                        "backgroundColor": raw.get("colors") or "#4e79a7",
                    }
                ],
            },
            "options": {
                "plugins": {"legend": {"display": bool(raw.get("label"))}},
                "scales": {"y": {"beginAtZero": True}},
            },
        }
    return None


def inject_chart_images(markdown: str) -> str:
    text = markdown or ""

    def repl(match: re.Match[str]) -> str:
        try:
            spec = json.loads(match.group(1))
        except json.JSONDecodeError:
            return match.group(0)
        normalized = _normalize_chart_spec(spec)
        if not normalized:
            return match.group(0)
        title = str(spec.get("title") or "График").strip()
        url = _build_quickchart_url(normalized)
        return f"![{title}]({url})"

    return _CHART_BLOCK_RE.sub(repl, text)
