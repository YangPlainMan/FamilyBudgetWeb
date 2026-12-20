#!/usr/bin/env bash
# Verifies that the BudgetApp schema is reachable with the publishable key.
#
# Usage:
#   export SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx
#   ./supabase/check_schema.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$SCRIPT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

PROJECT_REF="${SUPABASE_PROJECT_REF:-sfmnltmrsqjkzjyanges}"
BASE="https://${PROJECT_REF}.supabase.co"
KEY="${SUPABASE_PUBLISHABLE_KEY:-}"

if [[ -z "$KEY" ]]; then
  echo "error: SUPABASE_PUBLISHABLE_KEY is not set" >&2
  exit 1
fi

tables=(
  profiles households household_members household_invites categories accounts
  budget_plans budget_periods budget_instances transactions budget_alerts audit_logs
)

failed=0
for table in "${tables[@]}"; do
  body="$(mktemp)"
  code="$(curl --silent --max-time 15 -o "$body" -w '%{http_code}' \
    "${BASE}/rest/v1/${table}?select=*&limit=1" \
    -H "apikey: ${KEY}" -H "Authorization: Bearer ${KEY}")"
  if [[ "$code" == "200" ]]; then
    echo "ok    ${table}"
  else
    echo "FAIL  ${table} (HTTP ${code}) $(head -c 120 "$body")"
    failed=1
  fi
  rm -f "$body"
done

if [[ "$failed" -ne 0 ]]; then
  echo
  echo "schema is not deployed. Run ./supabase/deploy.sh or execute the SQL in the dashboard."
  exit 1
fi

echo
echo "all tables reachable."
