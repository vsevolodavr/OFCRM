#!/usr/bin/env bash
# Compare production (of_bot_main / ofbot_db) vs OFBOT staging (ofbot_clone_db).
set -euo pipefail

export PGPASSWORD="${PGPASSWORD:-REMOVED_DB_PASSWORD}"
PROD="${PROD_DATABASE_URL:-postgresql://ofbot@localhost:5432/ofbot_db}"
CLONE="${CLONE_DATABASE_URL:-postgresql://ofbot@localhost:5432/ofbot_clone_db}"

echo "=== Row counts ==="
for table in app_users operators models income_entries admin_notifications miniapp_operator_payouts miniapp_teams miniapp_team_members; do
  p=$(psql "$PROD" -At -c "SELECT count(*) FROM ${table}" 2>/dev/null || echo "?")
  c=$(psql "$CLONE" -At -c "SELECT count(*) FROM ${table}" 2>/dev/null || echo "?")
  ok="="
  [[ "$p" == "$c" ]] || ok="≠"
  printf "%-28s prod=%8s clone=%8s %s\n" "$table" "$p" "$c" "$ok"
done

echo ""
echo "=== OPERATORS prod (active) ==="
psql "$PROD" -c "SELECT o.id, o.display_name, o.telegram_username, au.telegram_id FROM operators o LEFT JOIN app_users au ON au.id=o.user_id WHERE o.is_active ORDER BY o.display_name;"

echo "=== OPERATORS clone (active) ==="
psql "$CLONE" -c "SELECT o.id, o.display_name, o.telegram_username, au.telegram_id FROM operators o LEFT JOIN app_users au ON au.id=o.user_id WHERE o.is_active ORDER BY o.display_name;"

echo ""
echo "=== INCOME approved May 2026 ==="
echo "--- prod ---"
psql "$PROD" -c "SELECT entry_type, count(*), round(sum(amount)::numeric,2) FROM income_entries WHERE status='approved' AND occurred_at >= '2026-05-01' AND occurred_at < '2026-06-01' GROUP BY entry_type ORDER BY 1;"
echo "--- clone ---"
psql "$CLONE" -c "SELECT entry_type, count(*), round(sum(amount)::numeric,2) FROM income_entries WHERE status='approved' AND occurred_at >= '2026-05-01' AND occurred_at < '2026-06-01' GROUP BY entry_type ORDER BY 1;"

echo ""
echo "=== PAYOUTS 1-15 May ==="
echo "--- prod ---"
psql "$PROD" -c "SELECT o.display_name, round(p.revenue_amount::numeric,2), round(p.total_amount::numeric,2), CASE WHEN p.created_by_user_id IS NOT NULL THEN 'paid' ELSE coalesce(p.payload_json->>'status','pending') END AS st, p.payload_json->>'period_label' AS lbl FROM miniapp_operator_payouts p JOIN operators o ON o.id=p.operator_id WHERE p.period_from >= '2026-05-01' AND p.period_to <= '2026-05-16' ORDER BY p.total_amount DESC;"
echo "--- clone (target paid totals) ---"
psql "$CLONE" -c "SELECT o.display_name, round(p.revenue_amount::numeric,2), round(p.total_amount::numeric,2), CASE WHEN p.created_by_user_id IS NOT NULL THEN 'paid' ELSE coalesce(p.payload_json->>'status','pending') END AS st, p.payload_json->>'period_label' AS lbl FROM miniapp_operator_payouts p JOIN operators o ON o.id=p.operator_id WHERE p.period_from >= '2026-05-01' AND p.period_to <= '2026-05-16' ORDER BY p.total_amount DESC;"

echo ""
echo "=== TEAMS clone ==="
psql "$CLONE" -c "SELECT t.name, o.display_name, tm.role FROM miniapp_teams t JOIN miniapp_team_members tm ON tm.team_id=t.id JOIN operators o ON o.id=tm.operator_id WHERE tm.is_active ORDER BY t.name, o.display_name;" 2>/dev/null || echo "(no teams on clone)"
