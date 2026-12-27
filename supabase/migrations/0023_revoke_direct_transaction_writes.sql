-- 0023_revoke_direct_transaction_writes.sql
-- Only the atomic RPCs may write transactions and transaction_tags.
--
-- 0012's RPCs validate type, amount, note length (<= 2000), category
-- household, visibility/paid_by handling and tag constraints, but the table
-- privileges from 0002 / 0011 still allowed clients to INSERT/UPDATE/DELETE
-- directly through PostgREST and bypass those checks (for example writing a
-- 5000-char note, pointing category_id at another household or rewriting
-- visibility/paid_by/version).
--
-- The web client (src/) already performs every transaction write through
-- create_transaction_with_tags / update_transaction_with_tags /
-- soft_delete_transaction / restore_transaction / import_transactions_atomic
-- (0012) and the recurring RPCs (0014); SELECT stays available for reads.
-- service_role keeps full access (0013) for server-side backup/restore, and
-- SECURITY DEFINER RPCs run as the function owner.
--
-- NOTE: categories, budget_plans, budget_periods and budget_instances still
-- have legitimate direct admin writes in src/lib/data.ts (no complete RPC
-- coverage yet), so their privileges are intentionally left unchanged. Their
-- RLS policies already have WITH CHECK clauses.
--
-- PRECONDITIONS: 0001–0022 applied.
-- Idempotent; single transaction.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'public.transactions');
  end if;
  if to_regclass('public.transaction_tags') is null then
    missing := array_append(missing, 'public.transaction_tags');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0023 前置检查失败：缺少对象 %。请先执行 0001–0022。',
      array_to_string(missing, ', ');
  end if;
end $$;

revoke insert, update, delete on public.transactions from public, anon, authenticated;
revoke insert, update, delete on public.transaction_tags from public, anon, authenticated;

-- Explicitly keep service_role able to restore backups / run server jobs.
grant select, insert, update, delete on public.transactions to service_role;
grant select, insert, update, delete on public.transaction_tags to service_role;

commit;
