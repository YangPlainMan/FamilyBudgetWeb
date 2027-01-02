-- RLS regression test for the FamilyBudget household schema.
--
-- Run with: ./supabase/query.sh supabase/tests/rls_test.sql
-- The script creates three temporary auth users, exercises the policies as
-- each role, then removes all test data. Any failed assertion aborts and is
-- returned by the Management API.

-- MARK: - Cleanup from a previous run

delete from public.transactions where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from public.categories where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' and parent_id is not null;
delete from public.categories where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from public.households where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from auth.users where id in (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
);

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'rls-a@example.invalid', now(), now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'rls-b@example.invalid', now(), now(), now()),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'authenticated', 'authenticated', 'rls-c@example.invalid', now(), now(), now());

insert into public.profiles (id, display_name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'RLS A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'RLS B'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'RLS C');

-- MARK: - Owner creates a household, budget and transactions

set role authenticated;
set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'RLS Test', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

do $$
declare
  n int;
begin
  select count(*) into n from public.household_members
  where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    and user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if n <> 1 then
    raise exception 'FAIL: household trigger did not add the owner';
  end if;

  select count(*) into n from public.household_members
  where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    and user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    and role = 'owner' and status = 'active';
  if n <> 1 then
    raise exception 'FAIL: owner membership has wrong role/status';
  end if;
end;
$$;

insert into public.budget_periods (id, household_id, kind, start_date, end_date)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        'monthly', '2026-12-01', '2027-01-01');

insert into public.budget_plans (id, household_id, scope, amount_cents, effective_from, created_by)
values ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        'monthly_total', 300000, '2026-12-01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

insert into public.budget_instances (id, period_id, scope, amount_cents)
values ('11111111-2222-4333-8444-555555555555', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        'monthly_total', 300000);

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('44444444-1111-4111-8111-111111111110', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   '测试分类组', 'expense', '测试分类组', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('44444444-1111-4111-8111-111111111111', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   '44444444-1111-4111-8111-111111111110', '测试分类', 'expense', '测试分类', '📦', '#DDDDDD', 0);

-- 0023: authenticated writes go through RPCs only.
do $$
begin
  perform public.create_transaction_with_tags(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid, 'expense', 1000,
    '44444444-1111-4111-8111-111111111111'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'household', '{}');
end;
$$;

-- Private fixture row is seeded as superuser (clients cannot set visibility).
reset role;
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id,
   occurred_at, occurred_on, note, visibility)
values
  ('77777777-7777-4777-8777-777777777777', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'expense', 2000,
   '44444444-1111-4111-8111-111111111111',
   '2026-12-01T12:00:00Z', '2026-12-01', 'private', 'private');
set role authenticated;
set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}';

-- MARK: - Outsider B sees nothing and cannot write

set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}';

do $$
declare
  n int;
  denied boolean := false;
begin
  select count(*) into n from public.households;
  if n <> 0 then raise exception 'FAIL: non-member read households'; end if;

  select count(*) into n from public.transactions;
  if n <> 0 then raise exception 'FAIL: non-member read transactions'; end if;

  begin
    insert into public.transactions
      (id, household_id, created_by, type, amount_cents, occurred_at, occurred_on)
    values
      ('88888888-8888-4888-8888-888888888888', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'expense', 999, now(), current_date);
  exception
    when insufficient_privilege then denied := true;
  end;
  if not denied then
    raise exception 'FAIL: non-member inserted a transaction';
  end if;
end;
$$;

-- MARK: - Owner adds B as a member

set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}';

insert into public.household_members (household_id, user_id, role, status, joined_at)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'member', 'active', now());

-- MARK: - Member reads household data, sees no private rows, cannot edit budgets

set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}';

do $$
declare
  n int;
  denied boolean := false;
begin
  select count(*) into n from public.households;
  if n <> 1 then raise exception 'FAIL: member did not read household'; end if;

  select count(*) into n from public.transactions;
  if n <> 1 then raise exception 'FAIL: member saw private transaction or missed household row'; end if;

  select count(*) into n from public.budget_plans;
  if n <> 1 then raise exception 'FAIL: member did not read budget plan'; end if;

  update public.budget_plans set amount_cents = 999999
  where id = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: member updated a budget plan'; end if;

  begin
    insert into public.budget_plans
      (id, household_id, scope, amount_cents, effective_from, created_by)
    values
      ('99999999-9999-4999-8999-999999999999', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
       'monthly_total', 1, current_date, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  exception
    when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'FAIL: member created a budget plan'; end if;

  -- Direct transaction writes are revoked for authenticated (0023); the
  -- atomic RPC remains the supported write path for members.
  begin
    insert into public.transactions
      (id, household_id, created_by, type, amount_cents, occurred_at, occurred_on)
    values
      ('aaaaaaaa-1111-4111-8111-111111111111', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'expense', 500, now(), current_date);
    raise exception 'FAIL: member inserted a transaction directly';
  exception
    when insufficient_privilege then null;
  end;

  perform public.create_transaction_with_tags(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid, 'expense', 500,
    '44444444-1111-4111-8111-111111111111'::uuid,
    '2026-12-02T12:00:00Z'::timestamptz, '2026-12-02'::date, 'member', '{}');
end;
$$;

-- MARK: - Outsider C still sees nothing

set request.jwt.claims = '{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","role":"authenticated"}';

do $$
declare
  n int;
begin
  select count(*) into n from public.households;
  if n <> 0 then raise exception 'FAIL: outsider read household'; end if;
  select count(*) into n from public.transactions;
  if n <> 0 then raise exception 'FAIL: outsider read transactions'; end if;
end;
$$;

-- MARK: - Owner sees everything including private rows

set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}';

do $$
declare
  n int;
  dup boolean := false;
begin
  select count(*) into n from public.transactions;
  if n <> 3 then raise exception 'FAIL: owner expected 3 transactions, got %', n; end if;

  insert into public.budget_alerts (id, household_id, budget_id, period_id, threshold)
  values ('22222222-3333-4444-8555-666666666666', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          '11111111-2222-4333-8444-555555555555', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'exhausted');

  begin
    insert into public.budget_alerts (id, household_id, budget_id, period_id, threshold)
    values ('33333333-4444-4555-8666-777777777777', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
            '11111111-2222-4333-8444-555555555555', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'exhausted');
  exception
    when unique_violation then dup := true;
  end;
  if not dup then raise exception 'FAIL: duplicate budget alert was accepted'; end if;

  select count(*) into n from public.audit_logs;
  if n <> 0 then raise exception 'FAIL: unexpected audit rows'; end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.transactions where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from public.categories where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' and parent_id is not null;
delete from public.categories where household_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from public.households where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
delete from auth.users where id in (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
);

select 'RLS TESTS PASSED' as result;
