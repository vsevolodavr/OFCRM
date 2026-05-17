"""Shared API response helpers for Mini App routes."""
from datetime import date, datetime
from uuid import UUID

from flask import jsonify


def jsonify_safe(data, status=200):
    """jsonify that serializes UUID and datetime/date values."""

    def _fix(obj):
        if isinstance(obj, dict):
            return {k: _fix(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [_fix(v) for v in obj]
        if isinstance(obj, UUID):
            return str(obj)
        if isinstance(obj, (datetime, date)):
            return obj.isoformat()
        return obj

    return jsonify(_fix(data)), status
