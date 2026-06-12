"""Stage 4 analytics payloads for heatmap, efficiency, growth and momentum."""

from datetime import date, datetime, timedelta

from app.repositories import stage4_analytics_repo


def _date_range(period: str):
    today = date.today()
    if period == "day":
        start = today
    elif period == "week":
        start = today - timedelta(days=today.weekday())
    else:
        start = today.replace(day=1)
    return start.isoformat(), today.isoformat()


def _previous_range(date_from: str, date_to: str):
    start = datetime.fromisoformat(date_from).date()
    end = datetime.fromisoformat(date_to).date()
    span = max(1, (end - start).days + 1)
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span - 1)
    return prev_start.isoformat(), prev_end.isoformat()


def _float(value):
    try:
        return float(value or 0)
    except Exception:
        return 0.0


def _int(value):
    try:
        return int(value or 0)
    except Exception:
        return 0


def _build_streaks(rows):
    by_operator = {}
    for row in rows:
        op_id = str(row.get("operator_id") or "")
        if not op_id:
            continue
        by_operator.setdefault(op_id, []).append(row)

    streaks = []
    for op_id, op_rows in by_operator.items():
        sorted_rows = sorted(op_rows, key=lambda r: str(r.get("day") or ""))
        current = 0
        best = 0
        previous_day = None
        for row in sorted_rows:
            day = row.get("day")
            if hasattr(day, "isoformat"):
                cur_day = day
            else:
                cur_day = datetime.fromisoformat(str(day)).date()
            if _int(row.get("kpi_count")) <= 0:
                current = 0
            elif previous_day and (cur_day - previous_day).days == 1:
                current += 1
            else:
                current = 1
            best = max(best, current)
            previous_day = cur_day
        streaks.append({"operator_id": op_id, "current_kpi_streak": current, "best_kpi_streak": best})
    return {row["operator_id"]: row for row in streaks}


def analytics_payload(scope, period: str):
    period = period if period in ("day", "week", "month") else "month"
    date_from, date_to = _date_range(period)
    prev_from, prev_to = _previous_range(date_from, date_to)

    heatmap_rows = stage4_analytics_repo.hourly_sales(date_from, date_to)
    operator_rows = stage4_analytics_repo.operator_period_rows(date_from, date_to)
    daily_rows = stage4_analytics_repo.operator_daily_kpi_rows(date_from, date_to)
    streaks = _build_streaks(daily_rows)
    prev_amounts = stage4_analytics_repo.previous_operator_amounts(prev_from, prev_to)

    operators = []
    for idx, row in enumerate(operator_rows, start=1):
        op_id = str(row.get("operator_id") or "")
        amount = _float(row.get("amount_total"))
        kpi = _int(row.get("kpi_count"))
        shift_minutes = _int(row.get("shift_minutes"))
        prev = prev_amounts.get(op_id, {}) if op_id else {}
        prev_amount = _float((prev or {}).get("amount_total"))
        if amount > prev_amount * 1.08 and amount > 0:
            momentum = "growing"
        elif amount < prev_amount * 0.85 and prev_amount > 0:
            momentum = "down"
        elif amount > 0:
            momentum = "stable"
        else:
            momentum = "quiet"
        growth_pct = None if prev_amount <= 0 else round(((amount - prev_amount) / prev_amount) * 100, 1)
        hours = shift_minutes / 60 if shift_minutes else 0
        operators.append(
            {
                "rank": idx,
                "operator_id": op_id,
                "operator_name": row.get("operator_name") or "Оператор",
                "amount_total": round(amount, 2),
                "kpi_count": kpi,
                "best_check": round(_float(row.get("best_check")), 2),
                "shift_minutes": shift_minutes,
                "efficiency_per_hour": round(amount / hours, 2) if hours > 0 else None,
                "growth_pct": growth_pct,
                "momentum": momentum,
                "streak": streaks.get(op_id, {"current_kpi_streak": 0, "best_kpi_streak": 0}),
            }
        )

    mvp = operators[0] if operators else None
    heatmap = [
        {
            "hour": _int(row.get("hour")),
            "sales_count": _int(row.get("sales_count")),
            "amount_total": round(_float(row.get("amount_total")), 2),
            "kpi_count": _int(row.get("kpi_count")),
        }
        for row in heatmap_rows
    ]

    return {
        "ok": True,
        "period": period,
        "date_from": date_from,
        "date_to": date_to,
        "heatmap": heatmap,
        "operators": operators,
        "mvp": mvp,
    }, 200
