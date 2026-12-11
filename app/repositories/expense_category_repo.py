"""SQL for expense categories (spec item 6). Expenses reference a category by name (miniapp_expenses.expense_type)."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def sync_from_expenses(conn=None):
    """Adds categories that exist only in expenses (e.g. written by older code), at the end of the list."""
    pg_exec(
        """INSERT INTO miniapp_expense_categories (name, sort_order)
           SELECT e.expense_type,
                  (SELECT coalesce(max(sort_order), 0) FROM miniapp_expense_categories)
                    + (row_number() OVER (ORDER BY e.expense_type))::int
           FROM (SELECT DISTINCT expense_type FROM miniapp_expenses
                 WHERE btrim(coalesce(expense_type, '')) <> '') e
           WHERE NOT EXISTS (SELECT 1 FROM miniapp_expense_categories c WHERE c.name = e.expense_type)
           ON CONFLICT (name) DO NOTHING""",
        conn=conn,
    )


def list_categories(conn=None) -> list[dict]:
    return pg_fetch(
        """SELECT c.id::text AS id, c.name, c.sort_order, c.archived_at, c.created_at, c.updated_at,
                  (SELECT count(*) FROM miniapp_expenses e WHERE e.expense_type = c.name)::int AS expenses_count
           FROM miniapp_expense_categories c
           ORDER BY (c.archived_at IS NOT NULL), c.sort_order, c.name""",
        conn=conn,
    )


def get_category(category_id: str, conn=None, lock: bool = False) -> dict | None:
    return pg_one(
        f"""SELECT id::text AS id, name, sort_order, archived_at
            FROM miniapp_expense_categories WHERE id::text = %s{' FOR UPDATE' if lock else ''}""",
        (category_id,),
        conn=conn,
    )


def get_category_by_name(name: str, conn=None) -> dict | None:
    return pg_one(
        "SELECT id::text AS id, name, sort_order, archived_at FROM miniapp_expense_categories WHERE name = %s",
        (name,),
        conn=conn,
    )


def insert_category(name: str, user_id: str | None, conn=None) -> dict | None:
    return pg_exec(
        """INSERT INTO miniapp_expense_categories (name, sort_order, created_by_user_id)
           VALUES (%s, (SELECT coalesce(max(sort_order), 0) + 1 FROM miniapp_expense_categories), %s)
           ON CONFLICT (name) DO NOTHING
           RETURNING id::text AS id, name, sort_order, archived_at""",
        (name, user_id),
        conn=conn,
    )


def rename_category(category_id: str, new_name: str, conn=None):
    pg_exec(
        "UPDATE miniapp_expense_categories SET name = %s, updated_at = now() WHERE id::text = %s",
        (new_name, category_id),
        conn=conn,
    )


def rename_expenses(old_name: str, new_name: str, conn=None) -> int:
    row = pg_exec(
        """WITH u AS (UPDATE miniapp_expenses SET expense_type = %s, updated_at = now()
                      WHERE expense_type = %s RETURNING 1)
           SELECT count(*)::int AS n FROM u""",
        (new_name, old_name),
        conn=conn,
    )
    return int((row or {}).get("n") or 0)


def delete_category(category_id: str, conn=None):
    pg_exec("DELETE FROM miniapp_expense_categories WHERE id::text = %s", (category_id,), conn=conn)


def set_archived(category_id: str, archived: bool, conn=None):
    pg_exec(
        f"""UPDATE miniapp_expense_categories
            SET archived_at = {'now()' if archived else 'NULL'}, updated_at = now()
            WHERE id::text = %s""",
        (category_id,),
        conn=conn,
    )


def count_expenses(name: str, conn=None) -> int:
    row = pg_one("SELECT count(*)::int AS n FROM miniapp_expenses WHERE expense_type = %s", (name,), conn=conn)
    return int((row or {}).get("n") or 0)


def set_sort_order(category_id: str, sort_order: int, conn=None):
    pg_exec(
        "UPDATE miniapp_expense_categories SET sort_order = %s, updated_at = now() WHERE id::text = %s",
        (sort_order, category_id),
        conn=conn,
    )
