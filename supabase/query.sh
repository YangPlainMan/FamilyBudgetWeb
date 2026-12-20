#!/usr/bin/env bash
# Runs an ad-hoc SQL file against the project through the Management API and
# pretty-prints the JSON result.
#
# Usage:
#   ./supabase/query.sh path/to/query.sql
#   echo "select 1;" | ./supabase/query.sh -
#
# Requires SUPABASE_ACCESS_TOKEN in the environment or supabase/.env.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$SCRIPT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

PROJECT_REF="${SUPABASE_PROJECT_REF:-sfmnltmrsqjkzjyanges}"
SQL_FILE="${1:?usage: query.sh <sql-file>|-}"

if [[ -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  echo "error: SUPABASE_ACCESS_TOKEN is not set" >&2
  exit 1
fi

payload="$(mktemp)"
response="$(mktemp)"
trap 'rm -f "$payload" "$response"' EXIT

if [[ "$SQL_FILE" == "-" ]]; then
  python3 -c 'import json,sys; print(json.dumps({"query": sys.stdin.read()}))' > "$payload"
else
  python3 - "$SQL_FILE" > "$payload" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as handle:
    print(json.dumps({"query": handle.read()}))
PY
fi

code="$(curl --silent --show-error -o "$response" -w '%{http_code}' \
  -X POST "https://api.supabase.com/v1/projects/$PROJECT_REF/database/query" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @"$payload")"

python3 - "$response" "$code" <<'PY'
import json
import sys

body = open(sys.argv[1], encoding="utf-8").read()
print(f"HTTP {sys.argv[2]}")
try:
    print(json.dumps(json.loads(body), ensure_ascii=False, indent=2))
except json.JSONDecodeError:
    print(body)
PY

[[ "$code" == "200" || "$code" == "201" ]]
