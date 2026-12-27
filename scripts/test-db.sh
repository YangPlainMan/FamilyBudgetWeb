#!/usr/bin/env bash
# Runs the migration + SQL test suite against a throwaway PostgreSQL 16
# container with the minimal Supabase auth/roles bootstrap.
set -euo pipefail

cd "$(dirname "$0")/.."
CONTAINER="familybudget-pg-test-$$"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run --rm -d --name "$CONTAINER" \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=postgres \
  postgres:16 -c wal_level=logical >/dev/null

echo "waiting for postgres..."
until docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1; do
  sleep 1
done

run_sql() {
  docker exec -i "$CONTAINER" \
    psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q
}

echo "== supabase/tests/ci_bootstrap.sql"
run_sql < supabase/tests/ci_bootstrap.sql
for f in supabase/migrations/*.sql; do
  echo "== $f"
  run_sql < "$f"
done
for t in \
  supabase/tests/rls_test.sql \
  supabase/tests/invite_rpc_test.sql \
  supabase/tests/integrity_0012_test.sql \
  supabase/tests/integrity_0014_test.sql \
  supabase/tests/integrity_0015_test.sql \
  supabase/tests/integrity_0016_test.sql \
  supabase/tests/rollover_rpc_test.sql \
  supabase/tests/security_hardening_test.sql; do
  echo "== $t"
  run_sql < "$t"
done

echo "ALL SQL TESTS PASSED"
