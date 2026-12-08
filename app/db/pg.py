"""PostgreSQL connection layer for miniapp."""
from contextlib import contextmanager
import time

from psycopg2.extras import RealDictCursor
import psycopg2
from psycopg2 import InterfaceError, OperationalError
from psycopg2.errors import QueryCanceledError
from psycopg2.pool import PoolError, ThreadedConnectionPool

_pool: ThreadedConnectionPool | None = None


class DBUnavailableError(RuntimeError):
    """A temporary database/pool failure safe to expose as HTTP 503."""


def _record_timing(name: str, elapsed_ms: float) -> None:
    try:
        from flask import g, has_request_context

        if not has_request_context():
            return
        setattr(g, name, float(getattr(g, name, 0.0)) + max(0.0, elapsed_ms))
    except Exception:
        return


def _execute(cur, sql, params):
    started_at = time.perf_counter()
    try:
        return cur.execute(sql, params or ())
    finally:
        _record_timing("db_time_ms", (time.perf_counter() - started_at) * 1000)
        _record_timing("db_query_count", 1)


def _db_settings():
    from app.config import (
        DATABASE_URL,
        PG_CONNECT_TIMEOUT_SEC,
        PG_LOCK_TIMEOUT_MS,
        PG_POOL_MAX,
        PG_POOL_MIN,
        PG_STATEMENT_TIMEOUT_MS,
    )

    return (
        DATABASE_URL,
        PG_POOL_MIN,
        PG_POOL_MAX,
        PG_CONNECT_TIMEOUT_SEC,
        PG_STATEMENT_TIMEOUT_MS,
        PG_LOCK_TIMEOUT_MS,
    )


def _get_pool() -> ThreadedConnectionPool:
    global _pool
    if _pool is None:
        (
            database_url,
            pool_min,
            pool_max,
            connect_timeout_sec,
            statement_timeout_ms,
            lock_timeout_ms,
        ) = _db_settings()
        if not database_url:
            raise RuntimeError("DATABASE_URL is not configured")
        options = (
            f"-c statement_timeout={max(0, statement_timeout_ms)} "
            f"-c lock_timeout={max(0, lock_timeout_ms)}"
        )
        try:
            _pool = ThreadedConnectionPool(
                pool_min,
                pool_max,
                database_url,
                connect_timeout=max(1, connect_timeout_sec),
                options=options,
            )
        except (OperationalError, InterfaceError, PoolError) as exc:
            raise DBUnavailableError("database connection failed") from exc
    return _pool


def close_pool():
    global _pool
    if _pool is not None:
        _pool.closeall()
        _pool = None


@contextmanager
def pg_conn():
    pool = _get_pool()
    started_at = time.perf_counter()
    try:
        conn = pool.getconn()
    except PoolError as exc:
        raise DBUnavailableError("database connection pool exhausted") from exc
    finally:
        _record_timing("db_pool_wait_ms", (time.perf_counter() - started_at) * 1000)
    try:
        yield conn
        conn.commit()
    except (OperationalError, InterfaceError, QueryCanceledError) as exc:
        try:
            conn.rollback()
        except Exception:
            pass
        raise DBUnavailableError("database request unavailable") from exc
    except Exception:
        conn.rollback()
        raise
    finally:
        pool.putconn(conn, close=bool(getattr(conn, "closed", False)))


def _rows(cur):
    return [dict(r) for r in cur.fetchall()]


def pg_fetch(sql: str, params=None, conn=None) -> list[dict]:
    if conn is not None:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            _execute(cur, sql, params)
            return _rows(cur)
    with pg_conn() as own_conn:
        with own_conn.cursor(cursor_factory=RealDictCursor) as cur:
            _execute(cur, sql, params)
            return _rows(cur)


def pg_one(sql: str, params=None, conn=None) -> dict | None:
    rows = pg_fetch(sql, params, conn=conn)
    return rows[0] if rows else None


def pg_exec(sql: str, params=None, conn=None) -> dict | None:
    """Execute DML and return first row (for RETURNING clauses)."""
    active_conn = conn
    if active_conn is not None:
        with active_conn.cursor(cursor_factory=RealDictCursor) as cur:
            _execute(cur, sql, params)
            try:
                row = cur.fetchone()
                return dict(row) if row else None
            except Exception:
                return None
    with pg_conn() as own_conn:
        with own_conn.cursor(cursor_factory=RealDictCursor) as cur:
            _execute(cur, sql, params)
            try:
                row = cur.fetchone()
                return dict(row) if row else None
            except Exception:
                return None
