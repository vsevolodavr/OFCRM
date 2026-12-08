"""Timestamp bounds for inclusive calendar-date filters."""

import os
import re
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

BUSINESS_TIMEZONE = os.getenv("PAYROLL_TIMEZONE", "Europe/Kyiv")


def business_timezone_name() -> str:
    tz = (BUSINESS_TIMEZONE or "Europe/Kyiv").strip()
    if re.match(r"^[A-Za-z_]+(?:/[A-Za-z_]+)+$", tz):
        return tz
    return "Europe/Kyiv"


def business_tzinfo() -> ZoneInfo:
    return ZoneInfo(business_timezone_name())


def timestamptz_to_business_date_sql(column: str) -> str:
    """SQL expression: calendar date of timestamptz in business TZ (MSK by default)."""
    tz = business_timezone_name()
    return f"(({column} AT TIME ZONE '{tz}')::date)"


def coalesce_timestamptz_business_date_sql(*columns: str) -> str:
    """COALESCE of business-calendar dates for the first non-null timestamptz column."""
    parts = [timestamptz_to_business_date_sql(col) for col in columns]
    if len(parts) == 1:
        return parts[0]
    return f"COALESCE({', '.join(parts)})"


def _parse_date(value: str) -> date:
    return datetime.fromisoformat(str(value).strip()).date()


def business_today_iso() -> str:
    return datetime.now(business_tzinfo()).date().isoformat()


def entry_business_day(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        dt = value
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(business_tzinfo()).date().isoformat()
    text = str(value).strip()
    if not text:
        return ""
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(business_tzinfo()).date().isoformat()
    except Exception:
        return text[:10]


def inclusive_date_range_bounds(date_from: str | None, date_to: str | None):
    """Return UTC bounds for inclusive business-calendar date filters."""
    start_ts = None
    end_ts = None
    tz = business_tzinfo()
    if date_from:
        start_day = _parse_date(date_from)
        start_ts = datetime.combine(start_day, datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)
    if date_to:
        end_day = _parse_date(date_to)
        end_ts = datetime.combine(end_day + timedelta(days=1), datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)
    return start_ts, end_ts


def occurred_at_range_clause(column: str = "occurred_at") -> str:
    return f"{column} >= %s AND {column} < %s"
