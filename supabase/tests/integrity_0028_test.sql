-- 0028 recurring category validation regression test.
-- Run after 0001..0028 against a Supabase database or the CI PostgreSQL
-- bootstrap (supabase/tests/ci_bootstrap.sql). Exercises:
--   * materialize_recurring_occurrence rejects a rule whose category was
--     archived after the rule was created (and writes nothing)
--   * it also rejects a rule that points at a parent category
--   * a valid active leaf still materializes normally
--   * re-calling for an existing occurrence is idempotent (created=false)
--   * a legacy (__system.legacy.*) leaf rule is not rejected
--   * service_role keeps EXECUTE on materialize_recurring_occurrence

-- MARK: - Cleanup from a previous run

delete from public.recurring_occurrences where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.recurring_rules where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.transactions where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.categories where household_id = 'c8800000-0000-4000-8000-000000000001' and parent_id is not null;
delete from public.categories where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.households where id = 'c8800000-0000-4000-8000-000000000001';
delete from auth.users where id = 'a8800000-0000-4000-8000-000000000001';

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a8800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'r28@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a8800000-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values
  ('c8800000-0000-4000-8000-000000000001', 'R28 Main',
   'a8800000-0000-4000-8000-000000000001');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('d8800000-0000-4000-8000-000000000031', 'c8800000-0000-4000-8000-000000000001',
   'r28-exp-parent', 'expense', '支出父类', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d8800000-0000-4000-8000-000000000041', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000031', 'r28-leaf', 'expense', '支出叶子', '📦', '#DDDDDD', 0);

insert into public.recurring_rules
  (id, household_id, name, kind, amount_cents, category_id, note, frequency,
   day_of_month, start_date, auto_generate)
values
  ('e8800000-0000-4000-8000-000000000041', 'c8800000-0000-4000-8000-000000000001',
   '归档规则', 'expense', 1200, 'd8800000-0000-4000-8000-000000000041',
   '', 'monthly', 1, '2027-01-01', true),
  ('e8800000-0000-4000-8000-000000000042', 'c8800000-0000-4000-8000-000000000001',
   '父分类规则', 'expense', 1200, 'd8800000-0000-4000-8000-000000000031',
   '', 'monthly', 1, '2027-01-01', true);

-- Legacy parent/leaf are seeded as superuser (clients cannot create __system.*).
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d8800000-0000-4000-8000-000000000051', 'c8800000-0000-4000-8000-000000000001',
   null, '__system.legacy.expense', 'expense', '未细分', '📦', '#DDDDDD', 9),
  ('d8800000-0000-4000-8000-000000000052', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000051', 'r28-legacy-leaf', 'expense', '旧分类', '📦', '#DDDDDD', 0);
set role authenticated;
set request.jwt.claims = '{"sub":"a8800000-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.recurring_rules
  (id, household_id, name, kind, amount_cents, category_id, note, frequency,
   day_of_month, start_date, auto_generate)
values
  ('e8800000-0000-4000-8000-000000000043', 'c8800000-0000-4000-8000-000000000001',
   '历史规则', 'expense', 1200, 'd8800000-0000-4000-8000-000000000052',
   '', 'monthly', 1, '2027-01-01', true);

-- MARK: - Archived leaf is rejected, nothing is written

update public.categories
set archived_at = now()
where id = 'd8800000-0000-4000-8000-000000000041';

do $$
declare
  v_failed boolean := false;
begin
  begin
    perform public.materialize_recurring_occurrence(
      'e8800000-0000-4000-8000-000000000041'::uuid, '2027-01-01'::date);
  exception when others then
    v_failed := true;
    if sqlerrm not like '%已归档%' then
      raise exception 'FAIL unexpected error: %', sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'FAIL archived category was accepted';
  end if;

  if exists (
    select 1 from public.transactions
    where household_id = 'c8800000-0000-4000-8000-000000000001'
  ) then
    raise exception 'FAIL rejected materialize still wrote a transaction';
  end if;
  if exists (
    select 1 from public.recurring_occurrences
    where rule_id = 'e8800000-0000-4000-8000-000000000041'
  ) then
    raise exception 'FAIL rejected materialize still wrote an occurrence';
  end if;
end $$;

-- MARK: - Parent category is rejected

do $$
declare
  v_failed boolean := false;
begin
  begin
    perform public.materialize_recurring_occurrence(
      'e8800000-0000-4000-8000-000000000042'::uuid, '2027-01-01'::date);
  exception when others then
    v_failed := true;
    if sqlerrm not like '%二级分类%' then
      raise exception 'FAIL unexpected error: %', sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'FAIL parent category was accepted';
  end if;
end $$;

-- MARK: - Valid active leaf still works

update public.categories
set archived_at = null
where id = 'd8800000-0000-4000-8000-000000000041';

do $$
declare
  v_res jsonb;
  v_tx uuid;
  v_again jsonb;
  v_legacy jsonb;
begin
  v_res := public.materialize_recurring_occurrence(
    'e8800000-0000-4000-8000-000000000041'::uuid, '2027-01-01'::date);
  if (v_res->>'created')::boolean is not true then
    raise exception 'FAIL valid materialize created=%', v_res;
  end if;
  v_tx := (v_res->>'transactionId')::uuid;
  if not exists (
    select 1 from public.transactions
    where id = v_tx
      and occurred_on = '2027-01-01'
      and occurred_at = '2027-01-01T12:00:00Z'::timestamptz
  ) then
    raise exception 'FAIL valid materialize transaction missing or wrong time';
  end if;

  -- Idempotent retry: same occurrence returns created=false and same tx.
  v_again := public.materialize_recurring_occurrence(
    'e8800000-0000-4000-8000-000000000041'::uuid, '2027-01-01'::date);
  if (v_again->>'created')::boolean is not false then
    raise exception 'FAIL idempotent retry created=%', v_again;
  end if;
  if (v_again->>'transactionId')::uuid is distinct from v_tx then
    raise exception 'FAIL idempotent retry transactionId changed';
  end if;

  -- Legacy (unarchived) leaf rule must still materialize.
  v_legacy := public.materialize_recurring_occurrence(
    'e8800000-0000-4000-8000-000000000043'::uuid, '2027-01-01'::date);
  if (v_legacy->>'created')::boolean is not true then
    raise exception 'FAIL legacy rule materialize created=%', v_legacy;
  end if;
  if not exists (
    select 1 from public.transactions
    where id = (v_legacy->>'transactionId')::uuid
      and category_id = 'd8800000-0000-4000-8000-000000000052'
  ) then
    raise exception 'FAIL legacy rule transaction missing/wrong category';
  end if;
end $$;

-- MARK: - service_role keeps EXECUTE on the RPC

reset role;
set request.jwt.claims = '{"sub":"a8800000-0000-4000-8000-000000000001","role":"service_role"}';
set role service_role;

do $$
declare
  v_res jsonb;
begin
  v_res := public.materialize_recurring_occurrence(
    'e8800000-0000-4000-8000-000000000041'::uuid, '2027-02-01'::date);
  if (v_res->>'created')::boolean is not true then
    raise exception 'FAIL service_role materialize created=%', v_res;
  end if;
end $$;

reset role;
set role authenticated;
set request.jwt.claims = '{"sub":"a8800000-0000-4000-8000-000000000001","role":"authenticated"}';

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.recurring_occurrences where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.recurring_rules where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.transactions where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.categories where household_id = 'c8800000-0000-4000-8000-000000000001' and parent_id is not null;
delete from public.categories where household_id = 'c8800000-0000-4000-8000-000000000001';
delete from public.households where id = 'c8800000-0000-4000-8000-000000000001';
delete from auth.users where id = 'a8800000-0000-4000-8000-000000000001';

select 'INTEGRITY 0028 TESTS PASSED' as result;
