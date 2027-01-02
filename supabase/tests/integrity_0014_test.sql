-- 0014 regression test: idempotent offline create, recurring rules/occurrences,
-- and push subscription RLS.
--
-- Run after 0001..0014 against a Supabase database or the CI PostgreSQL
-- bootstrap (see supabase/tests/ci_bootstrap.sql).

-- MARK: - Cleanup from a previous run

delete from public.push_subscriptions where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.recurring_occurrences where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.recurring_rules where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.transactions where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.categories where household_id = 'c4444444-4444-4444-8444-444444444444' and parent_id is not null;
delete from public.categories where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.households where id = 'c4444444-4444-4444-8444-444444444444';
delete from auth.users where id in (
  'a4444444-4444-4444-8444-444444444444',
  'b4444444-4444-4444-8444-444444444444'
);

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a4444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'r14-a@example.invalid', now(), now(), now()),
  ('b4444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'r14-b@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a4444444-4444-4444-8444-444444444444","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('c4444444-4444-4444-8444-444444444444', 'R14 Test',
        'a4444444-4444-4444-8444-444444444444');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('d4444444-4444-4444-8444-444444444447', 'c4444444-4444-4444-8444-444444444444',
   '房租测试组', 'expense', '房租测试组', '🏠', '#DDDDDD', 0),
  ('d4444444-4444-4444-8444-444444444448', 'c4444444-4444-4444-8444-444444444444',
   '工资测试组', 'income', '工资测试组', '💰', '#DDDDDD', 1);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d4444444-4444-4444-8444-444444444445', 'c4444444-4444-4444-8444-444444444444',
   'd4444444-4444-4444-8444-444444444447',
   '房租测试分类', 'expense', '房租测试分类', '🏠', '#DDDDDD', 0),
  ('d4444444-4444-4444-8444-444444444446', 'c4444444-4444-4444-8444-444444444444',
   'd4444444-4444-4444-8444-444444444448',
   '工资测试分类', 'income', '工资测试分类', '💰', '#DDDDDD', 1);

-- MARK: - Idempotent offline create (p_id)

do $$
declare
  v_addr public.transactions%rowtype;
  v_first uuid := '11111111-4444-4444-8444-444444444444';
  v_count int;
begin
  v_addr := public.create_transaction_with_tags(
    'c4444444-4444-4444-8444-444444444444'::uuid, 'expense', 1234,
    'd4444444-4444-4444-8444-444444444445'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'offline',
    '{}'::uuid[], v_first
  );
  if v_addr.id <> v_first then raise exception 'FAIL create p_id ignored'; end if;

  -- Retry with the same p_id returns the same row, no duplicate.
  v_addr := public.create_transaction_with_tags(
    'c4444444-4444-4444-8444-444444444444'::uuid, 'expense', 1234,
    'd4444444-4444-4444-8444-444444444445'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'offline',
    '{}'::uuid[], v_first
  );
  select count(*) into v_count from public.transactions where id = v_first;
  if v_count <> 1 then raise exception 'FAIL idempotent create duplicated: %', v_count; end if;
end;
$$;

-- MARK: - Recurring rules + occurrences

insert into public.recurring_rules
  (id, household_id, name, kind, amount_cents, category_id, note, frequency,
   day_of_month, start_date, auto_generate)
values
  ('e4444444-4444-4444-8444-444444444444', 'c4444444-4444-4444-8444-444444444444',
   '房租', 'expense', 350000, 'd4444444-4444-4444-8444-444444444445',
   '每月房租', 'monthly', 5, '2026-12-05', true),
  ('e4444444-4444-4444-8444-444444444445', 'c4444444-4444-4444-8444-444444444444',
   '工资', 'income', 1000000, 'd4444444-4444-4444-8444-444444444446',
   '', 'monthly', 10, '2026-12-10', false);

do $$
declare
  v_res jsonb;
  v_count int;
  v_tx_id uuid;
begin
  -- Materialize the rent occurrence.
  v_res := public.materialize_recurring_occurrence(
    'e4444444-4444-4444-8444-444444444444'::uuid, '2026-12-05'::date);
  if (v_res->>'created')::boolean is not true then
    raise exception 'FAIL materialize first call created=%', v_res;
  end if;
  v_tx_id := (v_res->>'transactionId')::uuid;

  select count(*) into v_count from public.transactions where id = v_tx_id;
  if v_count <> 1 then raise exception 'FAIL materialized transaction missing'; end if;

  -- 0014 canonical timestamp: occurrence date at 12:00 UTC (same convention
  -- as manual non-today entries via occurredAtForDate).
  if not exists (
    select 1 from public.transactions
    where id = v_tx_id
      and occurred_on = '2026-12-05'
      and occurred_at = '2026-12-05T12:00:00Z'::timestamptz
  ) then
    raise exception 'FAIL materialized occurred_at not 12:00 UTC';
  end if;

  select count(*) into v_count from public.recurring_occurrences
  where rule_id = 'e4444444-4444-4444-8444-444444444444'
    and occurrence_date = '2026-12-05'
    and status = 'generated';
  if v_count <> 1 then raise exception 'FAIL occurrence row missing'; end if;

  -- Second call is idempotent (no second transaction).
  v_res := public.materialize_recurring_occurrence(
    'e4444444-4444-4444-8444-444444444444'::uuid, '2026-12-05'::date);
  if (v_res->>'created')::boolean is not false then
    raise exception 'FAIL materialize retry created=%', v_res;
  end if;
  select count(*) into v_count from public.transactions
  where household_id = 'c4444444-4444-4444-8444-444444444444'
    and category_id = 'd4444444-4444-4444-8444-444444444445';
  if v_count <> 2 then
    raise exception 'FAIL duplicate materialized transaction count=%', v_count;
  end if;

  -- Skip the salary occurrence: no transaction created.
  v_res := public.skip_recurring_occurrence(
    'e4444444-4444-4444-8444-444444444445'::uuid, '2026-12-10'::date);
  if (v_res->>'status') <> 'skipped' then
    raise exception 'FAIL skip status=%', v_res;
  end if;
  select count(*) into v_count from public.transactions
  where category_id = 'd4444444-4444-4444-8444-444444444446';
  if v_count <> 0 then raise exception 'FAIL skipped occurrence created transaction'; end if;
end;
$$;

-- Direct occurrence writes are denied to clients.
do $$
declare
  denied boolean := false;
begin
  begin
    insert into public.recurring_occurrences
      (rule_id, household_id, occurrence_date, status)
    values
      ('e4444444-4444-4444-8444-444444444444',
       'c4444444-4444-4444-8444-444444444444', '2027-01-05', 'generated');
  exception
    when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'FAIL direct occurrence insert allowed'; end if;
end;
$$;

-- MARK: - Outsider cannot materialize

set request.jwt.claims = '{"sub":"b4444444-4444-4444-8444-444444444444","role":"authenticated"}';

do $$
declare
  denied boolean := false;
begin
  begin
    perform public.materialize_recurring_occurrence(
      'e4444444-4444-4444-8444-444444444444'::uuid, '2027-01-05'::date);
  exception
    when sqlstate '42501' then denied := true;
  end;
  if not denied then raise exception 'FAIL outsider materialized occurrence'; end if;
end;
$$;

-- MARK: - Push subscriptions are private to the owning user

set request.jwt.claims = '{"sub":"a4444444-4444-4444-8444-444444444444","role":"authenticated"}';

insert into public.push_subscriptions
  (household_id, endpoint, p256dh, auth)
values
  ('c4444444-4444-4444-8444-444444444444',
   'https://push.example.invalid/sub/aaaaaaaa', 'p256dh-key-aaaaaaaaaa', 'auth-aaaa');

set request.jwt.claims = '{"sub":"b4444444-4444-4444-8444-444444444444","role":"authenticated"}';

do $$
declare
  n int;
begin
  select count(*) into n from public.push_subscriptions;
  if n <> 0 then raise exception 'FAIL outsider read push subscriptions (%)', n; end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.push_subscriptions where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.recurring_occurrences where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.recurring_rules where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.transactions where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.categories where household_id = 'c4444444-4444-4444-8444-444444444444' and parent_id is not null;
delete from public.categories where household_id = 'c4444444-4444-4444-8444-444444444444';
delete from public.households where id = 'c4444444-4444-4444-8444-444444444444';
delete from auth.users where id in (
  'a4444444-4444-4444-8444-444444444444',
  'b4444444-4444-4444-8444-444444444444'
);

select 'INTEGRITY 0014 TESTS PASSED' as result;
