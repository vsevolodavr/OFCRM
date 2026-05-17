"""Dedicated PostgreSQL connection layer for Telegram Aggregator."""
from __future__ import annotations

import os
from contextlib import contextmanager

import psycopg2
from psycopg2.extras import RealDictCursor
from psycopg2.pool import ThreadedConnectionPool


_pool: ThreadedConnectionPool | None = None


def _database_url() -> str:
    database_url = os.getenv("TGAGG_DATABASE_URL", "")
    if not database_url:
        raise RuntimeError("tgagg_database_not_configured")
    return database_url


def _get_pool() -> ThreadedConnectionPool:
    global _pool
    if _pool is None:
        pool_min = int(os.getenv("TGAGG_PG_POOL_MIN", "1") or 1)
        pool_max = int(os.getenv("TGAGG_PG_POOL_MAX", "5") or 5)
        _pool = ThreadedConnectionPool(pool_min, pool_max, _database_url())
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.closeall()
        _pool = None


@contextmanager
def tgagg_conn():
    pool = _get_pool()
    conn = pool.getconn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        pool.putconn(conn)


def _rows(cur):
    return [dict(r) for r in cur.fetchall()]


def tgagg_fetch(sql: str, params=None, conn=None) -> list[dict]:
    if conn is not None:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            return _rows(cur)
    with tgagg_conn() as own_conn:
        with own_conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            return _rows(cur)


def tgagg_one(sql: str, params=None, conn=None) -> dict | None:
    rows = tgagg_fetch(sql, params, conn=conn)
    return rows[0] if rows else None


def tgagg_exec(sql: str, params=None, conn=None) -> dict | None:
    active_conn = conn
    if active_conn is not None:
        with active_conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            try:
                row = cur.fetchone()
                return dict(row) if row else None
            except Exception:
                return None
    with tgagg_conn() as own_conn:
        with own_conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            try:
                row = cur.fetchone()
                return dict(row) if row else None
            except Exception:
                return None
