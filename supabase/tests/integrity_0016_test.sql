-- 0016 activity budget regression test.
-- Run after 0001..0016 against a Supabase database or the CI PostgreSQL
-- bootstrap (supabase/tests/ci_bootstrap.sql).

-- MARK: - Cleanup from a previous run

delete from public.activities where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.transaction_tags where transaction_id in (
  'e5555555-0000-4000-8000-000000000001',
  'e5555555-0000-4000-8000-000000000002',
  'e5555555-0000-4000-8000-000000000003'
);
delete from public.transactions where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.tags where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.categories where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.households where id = 'c5555555-5555-4555-8555-555555555555';
delete from auth.users where id in (
  'a5555555-5555-4555-8555-555555555555',
  'b5555555-5555-4555-8555-555555555555'
);

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a5555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'r16-a@example.invalid', now(), now(), now()),
  ('b5555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'r16-b@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a5555555-5555-4555-8555-555555555555","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('c5555555-5555-4555-8555-555555555555', 'R16 Test',
        'a5555555-5555-4555-8555-555555555555');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values ('d5555555-5555-4555-8555-555555555555', 'c5555555-5555-4555-8555-555555555555',
        '活动测试分类', 'expense', '活动测试分类', '✈️', '#DDDDDD', 0);

insert into public.tags (id, household_id, name, emoji, color, created_by)
values ('f5555555-5555-4555-8555-555555555555', 'c5555555-5555-4555-8555-555555555555',
        '春节回家', '🧧', '#F7C6C7', 'a5555555-5555-4555-8555-555555555555');

-- MARK: - Activity CRUD + RLS

insert into public.activities
  (id, household_id, name, budget_cents, tag_id, start_date, end_date, include_in_daily_budget)
values
  ('11111111-5555-4555-8555-555555555555', 'c5555555-5555-4555-8555-555555555555',
   '2027 春节回家', 300000, 'f5555555-5555-4555-8555-555555555555',
   '2027-01-20', '2027-02-20', false);

do $$
declare
  n int;
begin
  select count(*) into n from public.activities
  where id = '11111111-5555-4555-8555-555555555555'
    and created_by = 'a5555555-5555-4555-8555-555555555555'
    and include_in_daily_budget = false;
  if n <> 1 then raise exception 'FAIL activity insert/creator'; end if;

  -- Duplicate active activity on the same tag is rejected.
  begin
    insert into public.activities
      (household_id, name, budget_cents, tag_id, start_date, end_date)
    values
      ('c5555555-5555-4555-8555-555555555555', '重复活动', 1000,
       'f5555555-5555-4555-8555-555555555555', '2027-01-01', '2027-01-31');
    raise exception 'FAIL duplicate active tag accepted' using errcode = 'P0002';
  exception when unique_violation then null;
  end;
end;
$$;

-- MARK: - Summary calculation

-- 0023: direct transaction / transaction_tags writes are revoked for
-- authenticated, so seed the read-only fixture rows as superuser.
reset role;
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id,
   occurred_at, occurred_on, note)
values
  ('e5555555-0000-4000-8000-000000000001', 'c5555555-5555-4555-8555-555555555555',
   'a5555555-5555-4555-8555-555555555555', 'expense', 200000,
   'd5555555-5555-4555-8555-555555555555', '2027-01-25T12:00:00Z', '2027-01-25', '路费'),
  ('e5555555-0000-4000-8000-000000000002', 'c5555555-5555-4555-8555-555555555555',
   'a5555555-5555-4555-8555-555555555555', 'refund', 20000,
   'd5555555-5555-4555-8555-555555555555', '2027-01-26T12:00:00Z', '2027-01-26', '退票'),
  ('e5555555-0000-4000-8000-000000000003', 'c5555555-5555-4555-8555-555555555555',
   'a5555555-5555-4555-8555-555555555555', 'income', 50000,
   'd5555555-5555-4555-8555-555555555555', '2027-01-27T12:00:00Z', '2027-01-27', '红包');

insert into public.transaction_tags (transaction_id, tag_id)
values
  ('e5555555-0000-4000-8000-000000000001', 'f5555555-5555-4555-8555-555555555555'),
  ('e5555555-0000-4000-8000-000000000002', 'f5555555-5555-4555-8555-555555555555'),
  ('e5555555-0000-4000-8000-000000000003', 'f5555555-5555-4555-8555-555555555555');
set role authenticated;
set request.jwt.claims = '{"sub":"a5555555-5555-4555-8555-555555555555","role":"authenticated"}';

do $$
declare
  spent bigint;
begin
  select s.spent_cents into spent
  from public.get_activity_summaries('c5555555-5555-4555-8555-555555555555') s
  where s.activity_id = '11111111-5555-4555-8555-555555555555';
  if spent <> 180000 then
    raise exception 'FAIL activity spent expected 180000 got %', spent;
  end if;
end;
$$;

-- A transaction outside the activity date range is not counted.
reset role;
update public.transactions
set occurred_on = '2027-03-01', occurred_at = '2027-03-01T12:00:00Z'
where id = 'e5555555-0000-4000-8000-000000000001';
set role authenticated;
set request.jwt.claims = '{"sub":"a5555555-5555-4555-8555-555555555555","role":"authenticated"}';

do $$
declare
  spent bigint;
begin
  select s.spent_cents into spent
  from public.get_activity_summaries('c5555555-5555-4555-8555-555555555555') s
  where s.activity_id = '11111111-5555-4555-8555-555555555555';
  if spent <> -20000 then
    raise exception 'FAIL activity date range expected -20000 got %', spent;
  end if;
end;
$$;

-- MARK: - Outsider isolation

set request.jwt.claims = '{"sub":"b5555555-5555-4555-8555-555555555555","role":"authenticated"}';

do $$
declare
  n int;
begin
  select count(*) into n from public.activities;
  if n <> 0 then raise exception 'FAIL outsider read activities (%)', n; end if;
  select count(*) into n from public.get_activity_summaries('c5555555-5555-4555-8555-555555555555');
  if n <> 0 then raise exception 'FAIL outsider activity summaries (%)', n; end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.activities where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.transaction_tags where transaction_id in (
  'e5555555-0000-4000-8000-000000000001',
  'e5555555-0000-4000-8000-000000000002',
  'e5555555-0000-4000-8000-000000000003'
);
delete from public.transactions where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.tags where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.categories where household_id = 'c5555555-5555-4555-8555-555555555555';
delete from public.households where id = 'c5555555-5555-4555-8555-555555555555';
delete from auth.users where id in (
  'a5555555-5555-4555-8555-555555555555',
  'b5555555-5555-4555-8555-555555555555'
);

select 'INTEGRITY 0016 TESTS PASSED' as result;
