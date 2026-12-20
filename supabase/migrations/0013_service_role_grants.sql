-- 0013: Grant table privileges to service_role for server-side backup/restore.
--
-- 0002 granted table access only to anon/authenticated. PostgREST requests
-- made with SUPABASE_SERVICE_ROLE_KEY run as the service_role database role,
-- which therefore failed with 42501 "permission denied for table profiles"
-- (GitHub Actions backup workflow, 2026-12-20).
--
-- service_role is a server-only secret that bypasses RLS by design; it needs
-- table privileges to read (backup.mjs) and write (restore-backup.mjs).
-- Idempotent and safe to re-run.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;
alter default privileges in schema public
  grant execute on functions to service_role;
