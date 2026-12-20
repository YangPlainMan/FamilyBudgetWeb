#!/usr/bin/env bash
# Applies supabase/migrations/*.sql to the BudgetApp project through the
# Supabase Management API.
#
# Usage:
#   export SUPABASE_ACCESS_TOKEN=sbp_xxx   # Account -> Access Tokens
#   ./supabase/deploy.sh [migration.sql]
#
# The access token is a personal secret. Never commit it.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$SCRIPT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

PROJECT_REF="${SUPABASE_PROJECT_REF:-sfmnltmrsqjkzjyanges}"
SQL_FILE="${1:-$SCRIPT_DIR/migrations/0001_init.sql}"

if [[ -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  echo "error: SUPABASE_ACCESS_TOKEN is not set" >&2
  echo "Create one at https://supabase.com/dashboard/account/tokens" >&2
  exit 1
fi

if [[ ! -f "$SQL_FILE" ]]; then
  echo "error: migration not found: $SQL_FILE" >&2
  exit 1
fi

payload="$(mktemp)"
trap 'rm -f "$payload"' EXIT
python3 - "$SQL_FILE" > "$payload" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as handle:
    print(json.dumps({"query": handle.read()}))
PY

echo "deploying $(basename "$SQL_FILE") to project $PROJECT_REF ..."
curl --fail-with-body --silent --show-error \
  -X POST "https://api.supabase.com/v1/projects/$PROJECT_REF/database/query" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @"$payload"

echo
echo "done. verify with: ./supabase/check_schema.sh"
