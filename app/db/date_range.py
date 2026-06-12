"""Timestamp bounds for inclusive calendar-date filters."""

from datetime import date, datetime, timedelta


def _parse_date(value: str) -> date:
    return datetime.fromisoformat(str(value).strip()).date()


def inclusive_date_range_bounds(date_from: str | None, date_to: str | None):
    """Return (start_ts inclusive, end_ts exclusive) for occurred_at filters."""
    start_ts = None
    end_ts = None
    if date_from:
        start_day = _parse_date(date_from)
        start_ts = datetime.combine(start_day, datetime.min.time())
    if date_to:
        end_day = _parse_date(date_to)
        end_ts = datetime.combine(end_day + timedelta(days=1), datetime.min.time())
    return start_ts, end_ts


def occurred_at_range_clause(column: str = "occurred_at") -> str:
    return f"{column} >= %s AND {column} < %s"
