"""Prepare model output for Telegram Rich Markdown / Rich HTML delivery."""
from __future__ import annotations

import re
from html import escape

from app.plugins.llm_assistant.charts import inject_chart_images
from app.plugins.llm_assistant.compress import clean_model_reply

_MAX_RICH_CHARS = 32768
_PLAIN_CHUNK = 4096
_FENCE_RE = re.compile(r"```(?:markdown|md|text|table)?\s*\n([\s\S]*?)```", re.IGNORECASE)
_TABLE_SEP_RE = re.compile(r"^\|[\s\-:|]+\|$")
_BOLD_RE = re.compile(r"\*\*(.+?)\*\*")
_ITALIC_RE = re.compile(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)")
_CODE_RE = re.compile(r"`([^`]+)`")
_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(([^)]+)\)")


def _looks_like_table(text: str) -> bool:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    pipe_lines = [line for line in lines if line.startswith("|") and line.count("|") >= 2]
    return len(pipe_lines) >= 2


def _normalize_table_block(text: str) -> str:
    rows = [line.strip() for line in text.splitlines() if line.strip().startswith("|")]
    if not rows:
        return text.strip()
    if len(rows) >= 2 and _TABLE_SEP_RE.match(rows[1]):
        return "\n".join(rows)
    col_count = max(1, rows[0].count("|") - 1)
    separator = "|" + "|".join([" --- "] * col_count) + "|"
    return "\n".join([rows[0], separator, *rows[1:]])


def unwrap_code_fenced_tables(text: str) -> str:
    """Models often wrap pipe tables in ``` — Rich Messages render that as code, not a table."""

    def repl(match: re.Match[str]) -> str:
        inner = match.group(1).strip()
        tag = (match.group(0) or "").lower()
        if "chart" in tag:
            return match.group(0)
        if _looks_like_table(inner):
            return _normalize_table_block(inner)
        return inner

    return _FENCE_RE.sub(repl, text or "")


def prepare_rich_markdown(text: str) -> str:
    cleaned = clean_model_reply(text or "")
    cleaned = unwrap_code_fenced_tables(cleaned)
    cleaned = inject_chart_images(cleaned)
    cleaned = cleaned.strip()
    if len(cleaned) > _MAX_RICH_CHARS:
        cleaned = cleaned[: _MAX_RICH_CHARS - 1].rstrip() + "…"
    return cleaned


def _inline_md_to_html(value: str) -> str:
    value = escape(value or "")
    value = _IMAGE_RE.sub(r'<img src="\2" alt="\1" />', value)
    value = _LINK_RE.sub(r'<a href="\2">\1</a>', value)
    value = _BOLD_RE.sub(r"<b>\1</b>", value)
    value = _ITALIC_RE.sub(r"<i>\1</i>", value)
    value = _CODE_RE.sub(r"<code>\1</code>", value)
    return value


def _pipe_table_to_html(rows: list[str]) -> str:
    parsed: list[list[str]] = []
    for row in rows:
        stripped = row.strip()
        if _TABLE_SEP_RE.match(stripped):
            continue
        cells = [cell.strip() for cell in stripped.strip("|").split("|")]
        if cells:
            parsed.append(cells)
    if not parsed:
        return ""

    lines = ["<table>"]
    lines.append(
        "<tr>" + "".join(f"<th>{_inline_md_to_html(cell)}</th>" for cell in parsed[0]) + "</tr>"
    )
    for row in parsed[1:]:
        lines.append(
            "<tr>" + "".join(f"<td>{_inline_md_to_html(cell)}</td>" for cell in row) + "</tr>"
        )
    lines.append("</table>")
    return "".join(lines)


def markdown_to_rich_html(text: str) -> str:
    src = prepare_rich_markdown(text)
    lines = src.splitlines()
    out: list[str] = []
    idx = 0

    while idx < len(lines):
        line = lines[idx]
        stripped = line.strip()

        if stripped.startswith("|") and _looks_like_table("\n".join(lines[idx : idx + 3])):
            table_lines = []
            while idx < len(lines) and lines[idx].strip().startswith("|"):
                table_lines.append(lines[idx])
                idx += 1
            table_html = _pipe_table_to_html(table_lines)
            if table_html:
                out.append(table_html)
            continue

        if stripped.startswith("###### "):
            out.append(f"<h6>{_inline_md_to_html(stripped[7:])}</h6>")
        elif stripped.startswith("##### "):
            out.append(f"<h5>{_inline_md_to_html(stripped[6:])}</h5>")
        elif stripped.startswith("#### "):
            out.append(f"<h4>{_inline_md_to_html(stripped[5:])}</h4>")
        elif stripped.startswith("### "):
            out.append(f"<h3>{_inline_md_to_html(stripped[4:])}</h3>")
        elif stripped.startswith("## "):
            out.append(f"<h2>{_inline_md_to_html(stripped[3:])}</h2>")
        elif stripped.startswith("# "):
            out.append(f"<h1>{_inline_md_to_html(stripped[2:])}</h1>")
        elif stripped == "---":
            out.append("<hr/>")
        elif stripped.startswith("- "):
            out.append(f"<li>{_inline_md_to_html(stripped[2:])}</li>")
        elif stripped.startswith("!["):
            out.append(f"<p>{_inline_md_to_html(stripped)}</p>")
        elif stripped:
            out.append(f"<p>{_inline_md_to_html(stripped)}</p>")
        idx += 1

    html = "\n".join(out).strip()
    if len(html) > _MAX_RICH_CHARS:
        html = html[: _MAX_RICH_CHARS - 1].rstrip() + "…"
    return html


def build_rich_payload(text: str) -> dict[str, str]:
    """Pick Rich HTML for tabular answers — renders reliably in Telegram clients."""
    markdown = prepare_rich_markdown(text)
    if _looks_like_table(markdown):
        return {"html": markdown_to_rich_html(markdown)}
    return {"markdown": markdown}


def rich_to_html_fallback(text: str) -> str:
    """Minimal HTML fallback when Rich API is unavailable."""
    return markdown_to_rich_html(text)[:_PLAIN_CHUNK]


def split_plain_chunks(text: str) -> list[str]:
    src = clean_model_reply(text or "").strip()
    if not src:
        return [""]
    chunks: list[str] = []
    while src:
        chunks.append(src[:_PLAIN_CHUNK])
        src = src[_PLAIN_CHUNK:]
    return chunks
