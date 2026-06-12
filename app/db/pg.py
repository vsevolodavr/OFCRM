"""PostgreSQL connection layer for miniapp."""
from contextlib import contextmanager

from psycopg2.extras import RealDictCursor
import psycopg2
from psycopg2.pool import ThreadedConnectionPool

_pool: ThreadedConnectionPool | None = None


def _db_settings():
    from app.config import DATABASE_URL, PG_POOL_MAX, PG_POOL_MIN

    return DATABASE_URL, PG_POOL_MIN, PG_POOL_MAX


def _get_pool() -> ThreadedConnectionPool:
    global _pool
    if _pool is None:
        database_url, pool_min, pool_max = _db_settings()
        if not database_url:
            raise RuntimeError("DATABASE_URL is not configured")
        _pool = ThreadedConnectionPool(pool_min, pool_max, database_url)
    return _pool


def close_pool():
    global _pool
    if _pool is not None:
        _pool.closeall()
        _pool = None


@contextmanager
def pg_conn():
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


def pg_fetch(sql: str, params=None, conn=None) -> list[dict]:
    if conn is not None:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            return _rows(cur)
    with pg_conn() as own_conn:
        with own_conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            return _rows(cur)


def pg_one(sql: str, params=None, conn=None) -> dict | None:
    rows = pg_fetch(sql, params, conn=conn)
    return rows[0] if rows else None


def pg_exec(sql: str, params=None, conn=None) -> dict | None:
    """Execute DML and return first row (for RETURNING clauses)."""
    active_conn = conn
    if active_conn is not None:
        with active_conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            try:
                row = cur.fetchone()
                return dict(row) if row else None
            except Exception:
                return None
    with pg_conn() as own_conn:
        with own_conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(sql, params or ())
            try:
                row = cur.fetchone()
                return dict(row) if row else None
            except Exception:
                return None
