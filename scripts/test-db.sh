#!/usr/bin/env bash
# Runs the migration + SQL test suite against a throwaway PostgreSQL 16
# instance with the minimal Supabase auth/roles bootstrap.
#
# Backend selection (TEST_DB_BACKEND=auto|local|docker):
#   * local  — use local initdb/postgres (Homebrew/PostgreSQL binaries);
#   * docker — run postgres:16 in a throwaway container;
#   * auto   — prefer local when initdb is on PATH, otherwise docker.
set -euo pipefail

cd "$(dirname "$0")/.."
BACKEND="${TEST_DB_BACKEND:-auto}"

if [ "$BACKEND" = "auto" ]; then
  if command -v initdb >/dev/null 2>&1 && command -v pg_ctl >/dev/null 2>&1; then
    BACKEND="local"
  else
    BACKEND="docker"
  fi
fi

if [ "$BACKEND" = "local" ]; then
  DATA_DIR="$(mktemp -d "${TMPDIR:-/tmp}/familybudget-pg-data.XXXXXX")"
  SOCKET_DIR="$(mktemp -d "${TMPDIR:-/tmp}/familybudget-pg-sock.XXXXXX")"
  PORT=$(( 20000 + RANDOM % 30000 ))
  LOG_FILE="$SOCKET_DIR/postgres.log"

  cleanup() {
    pg_ctl -D "$DATA_DIR" -m immediate stop >/dev/null 2>&1 || true
    rm -rf "$DATA_DIR" "$SOCKET_DIR"
  }
  trap cleanup EXIT

  initdb -D "$DATA_DIR" -U postgres --auth=trust --encoding=UTF8 --locale=C >/dev/null
  pg_ctl -D "$DATA_DIR" -l "$LOG_FILE" \
    -o "-k $SOCKET_DIR -h '' -p $PORT -c wal_level=logical" start >/dev/null

  echo "waiting for postgres..."
  until pg_isready -h "$SOCKET_DIR" -p "$PORT" -U postgres >/dev/null 2>&1; do
    sleep 0.2
  done

  run_sql() {
    psql -h "$SOCKET_DIR" -p "$PORT" -U postgres -d postgres \
      -v ON_ERROR_STOP=1 -q
  }
else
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
fi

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
  supabase/tests/security_hardening_test.sql \
  supabase/tests/integrity_0025_test.sql \
  supabase/tests/integrity_0026_test.sql \
  supabase/tests/integrity_0027_test.sql \
  supabase/tests/integrity_0028_test.sql; do
  echo "== $t"
  run_sql < "$t"
done

echo "ALL SQL TESTS PASSED"
