-- 0020 category rollover RPC regression test.
-- Run after 0001..0020 against a Supabase database or the CI PostgreSQL
-- bootstrap (supabase/tests/ci_bootstrap.sql).

-- MARK: - Cleanup from a previous run

delete from public.activities where household_id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
);
delete from public.transaction_tags where transaction_id in (
  select id from public.transactions where household_id in (
    'c7777777-0000-4000-8000-000000000001',
    'c7777777-0000-4000-8000-000000000002',
    'c7777777-0000-4000-8000-000000000003'
  )
);
delete from public.transactions where household_id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
);
delete from public.budget_instances where period_id in (
  'e7777777-0000-4000-8000-000000000001',
  'e7777777-0000-4000-8000-000000000002',
  'e7777777-0000-4000-8000-000000000003'
);
delete from public.budget_periods where id in (
  'e7777777-0000-4000-8000-000000000001',
  'e7777777-0000-4000-8000-000000000002',
  'e7777777-0000-4000-8000-000000000003'
);
delete from public.budget_plans where household_id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
);
delete from public.tags where household_id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
);
delete from public.categories where household_id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
);
delete from public.households where id in (
  'c7777777-0000-4000-8000-000000000001',
  'c7777777-0000-4000-8000-000000000002',
  'c7777777-0000-4000-8000-000000000003'
);
delete from auth.users where id in (
  'a7777777-0000-4000-8000-000000000001',
  'b7777777-0000-4000-8000-000000000001'
);

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a7777777-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'r20-a@example.invalid', now(), now(), now()),
  ('b7777777-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'r20-b@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a7777777-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.households (id, name, owner_id, cycle_start_day)
values
  ('c7777777-0000-4000-8000-000000000001', 'R20 Standard', 'a7777777-0000-4000-8000-000000000001', 1),
  ('c7777777-0000-4000-8000-000000000002', 'R20 CustomCycle', 'a7777777-0000-4000-8000-000000000001', 15),
  ('c7777777-0000-4000-8000-000000000003', 'R20 ActivityToggle', 'a7777777-0000-4000-8000-000000000001', 1);

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('d7777777-0000-4000-8000-000000000011', 'c7777777-0000-4000-8000-000000000001', 'r20-standard-parent', 'expense', 'R20 Standard Group', '🍚', '#DDDDDD', 0),
  ('d7777777-0000-4000-8000-000000000012', 'c7777777-0000-4000-8000-000000000002', 'r20-cycle-parent', 'expense', 'R20 Cycle Group', '🍚', '#DDDDDD', 1),
  ('d7777777-0000-4000-8000-000000000013', 'c7777777-0000-4000-8000-000000000003', 'r20-activity-parent', 'expense', 'R20 Activity Group', '🍚', '#DDDDDD', 2);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d7777777-0000-4000-8000-000000000001', 'c7777777-0000-4000-8000-000000000001', 'd7777777-0000-4000-8000-000000000011', 'r20-standard', 'expense', 'R20 Standard', '🍚', '#DDDDDD', 0),
  ('d7777777-0000-4000-8000-000000000002', 'c7777777-0000-4000-8000-000000000002', 'd7777777-0000-4000-8000-000000000012', 'r20-cycle', 'expense', 'R20 Cycle', '🍚', '#DDDDDD', 1),
  ('d7777777-0000-4000-8000-000000000003', 'c7777777-0000-4000-8000-000000000003', 'd7777777-0000-4000-8000-000000000013', 'r20-activity', 'expense', 'R20 Activity', '🍚', '#DDDDDD', 2);

insert into public.tags (id, household_id, name, emoji, color, created_by)
values ('f7777777-0000-4000-8000-000000000003', 'c7777777-0000-4000-8000-000000000003', 'R20 活动', '🎉', '#F7C6C7', 'a7777777-0000-4000-8000-000000000001');

insert into public.budget_plans (id, household_id, scope, category_id, amount_cents, effective_from, created_by)
values
  ('b7777777-0000-4000-8000-000000000001', 'c7777777-0000-4000-8000-000000000001', 'monthly_category', 'd7777777-0000-4000-8000-000000000001', 180000, '2026-01-01', 'a7777777-0000-4000-8000-000000000001'),
  ('b7777777-0000-4000-8000-000000000002', 'c7777777-0000-4000-8000-000000000002', 'monthly_category', 'd7777777-0000-4000-8000-000000000002', 100000, '2026-01-01', 'a7777777-0000-4000-8000-000000000001'),
  ('b7777777-0000-4000-8000-000000000003', 'c7777777-0000-4000-8000-000000000003', 'monthly_category', 'd7777777-0000-4000-8000-000000000003', 100000, '2026-01-01', 'a7777777-0000-4000-8000-000000000001');

insert into public.budget_periods (id, household_id, kind, start_date, end_date)
values
  ('e7777777-0000-4000-8000-000000000001', 'c7777777-0000-4000-8000-000000000001', 'monthly', '2026-12-01', '2027-01-01'),
  ('e7777777-0000-4000-8000-000000000002', 'c7777777-0000-4000-8000-000000000002', 'monthly', '2026-03-15', '2026-04-15'),
  ('e7777777-0000-4000-8000-000000000003', 'c7777777-0000-4000-8000-000000000003', 'monthly', '2026-02-01', '2026-03-01');

insert into public.budget_instances (period_id, scope, category_id, amount_cents)
values
  ('e7777777-0000-4000-8000-000000000001', 'monthly_category', 'd7777777-0000-4000-8000-000000000001', 180000),
  ('e7777777-0000-4000-8000-000000000002', 'monthly_category', 'd7777777-0000-4000-8000-000000000002', 100000),
  ('e7777777-0000-4000-8000-000000000003', 'monthly_category', 'd7777777-0000-4000-8000-000000000003', 100000);

-- 0023: direct transaction / transaction_tags writes are revoked for
-- authenticated, so seed the read-only fixtures as superuser.
reset role;

-- Scenario 1: documented rollover example (Jan 1500, Feb-Nov 1800, open Dec)
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id, occurred_at, occurred_on)
values
  ('17777777-0000-4000-8000-000000000001', 'c7777777-0000-4000-8000-000000000001', 'a7777777-0000-4000-8000-000000000001', 'expense', 150000, 'd7777777-0000-4000-8000-000000000001', '2026-01-10T12:00:00Z', '2026-01-10');
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id, occurred_at, occurred_on)
select gen_random_uuid(), 'c7777777-0000-4000-8000-000000000001', 'a7777777-0000-4000-8000-000000000001',
       'expense', 180000, 'd7777777-0000-4000-8000-000000000001',
       (make_date(2026, m, 10)::text || 'T12:00:00Z')::timestamptz, make_date(2026, m, 10)
from generate_series(2, 11) m;

-- Scenario 2: monthlyStartDay=15, mid-cycle effective_from rounds to next cycle
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id, occurred_at, occurred_on)
values
  ('27777777-0000-4000-8000-000000000001', 'c7777777-0000-4000-8000-000000000002', 'a7777777-0000-4000-8000-000000000001', 'expense', 5000, 'd7777777-0000-4000-8000-000000000002', '2025-12-20T12:00:00Z', '2025-12-20'),
  ('27777777-0000-4000-8000-000000000002', 'c7777777-0000-4000-8000-000000000002', 'a7777777-0000-4000-8000-000000000001', 'expense', 6000, 'd7777777-0000-4000-8000-000000000002', '2026-01-10T12:00:00Z', '2026-01-10'),
  ('27777777-0000-4000-8000-000000000003', 'c7777777-0000-4000-8000-000000000002', 'a7777777-0000-4000-8000-000000000001', 'expense', 10000, 'd7777777-0000-4000-8000-000000000002', '2026-01-20T12:00:00Z', '2026-01-20'),
  ('27777777-0000-4000-8000-000000000004', 'c7777777-0000-4000-8000-000000000002', 'a7777777-0000-4000-8000-000000000001', 'expense', 20000, 'd7777777-0000-4000-8000-000000000002', '2026-02-20T12:00:00Z', '2026-02-20'),
  ('27777777-0000-4000-8000-000000000005', 'c7777777-0000-4000-8000-000000000002', 'a7777777-0000-4000-8000-000000000001', 'expense', 5000, 'd7777777-0000-4000-8000-000000000002', '2026-03-16T12:00:00Z', '2026-03-16'),
  ('27777777-0000-4000-8000-000000000006', 'c7777777-0000-4000-8000-000000000002', 'a7777777-0000-4000-8000-000000000001', 'expense', 7000, 'd7777777-0000-4000-8000-000000000002', '2026-04-15T12:00:00Z', '2026-04-15');

-- Scenario 3: independent activity exclusion + rollover toggle off
insert into public.activities
  (id, household_id, name, budget_cents, tag_id, start_date, end_date, include_in_daily_budget)
values
  ('87777777-0000-4000-8000-000000000003', 'c7777777-0000-4000-8000-000000000003', 'R20 活动', 50000, 'f7777777-0000-4000-8000-000000000003', '2026-01-01', '2026-01-31', false);
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id, occurred_at, occurred_on)
values
  ('37777777-0000-4000-8000-000000000001', 'c7777777-0000-4000-8000-000000000003', 'a7777777-0000-4000-8000-000000000001', 'expense', 15000, 'd7777777-0000-4000-8000-000000000003', '2026-01-10T12:00:00Z', '2026-01-10'),
  ('37777777-0000-4000-8000-000000000002', 'c7777777-0000-4000-8000-000000000003', 'a7777777-0000-4000-8000-000000000001', 'expense', 30000, 'd7777777-0000-4000-8000-000000000003', '2026-01-20T12:00:00Z', '2026-01-20');
insert into public.transaction_tags (transaction_id, tag_id)
values ('37777777-0000-4000-8000-000000000001', 'f7777777-0000-4000-8000-000000000003');

set role authenticated;
set request.jwt.claims = '{"sub":"a7777777-0000-4000-8000-000000000001","role":"authenticated"}';

-- MARK: - Assertions

do $$
declare
  r record;
begin
  select * into r
  from public.get_category_rollovers('c7777777-0000-4000-8000-000000000001', '2026-12-15')
  where category_id = 'd7777777-0000-4000-8000-000000000001';
  if r.carryover_cents <> 30000
     or r.monthly_available_cents <> 210000
     or r.annual_budget_cents <> 2160000
     or r.annual_spent_cents <> 1950000
     or r.annual_remaining_cents <> 210000
     or r.months_elapsed <> 11
     or r.last_month_balance_cents <> 0 then
    raise exception 'FAIL standard rollover: %', r;
  end if;

  select * into r
  from public.get_category_rollovers('c7777777-0000-4000-8000-000000000002', '2026-03-20')
  where category_id = 'd7777777-0000-4000-8000-000000000002';
  if r.months_elapsed <> 2
     or r.carryover_cents <> 170000
     or r.monthly_available_cents <> 270000
     or r.last_month_balance_cents <> 80000
     or r.annual_budget_cents <> 1200000
     or r.annual_spent_cents <> 35000
     or r.annual_remaining_cents <> 1165000 then
    raise exception 'FAIL custom cycle rollover: %', r;
  end if;

  select * into r
  from public.get_category_rollovers('c7777777-0000-4000-8000-000000000003', '2026-02-15')
  where category_id = 'd7777777-0000-4000-8000-000000000003';
  if r.carryover_cents <> 70000
     or r.monthly_available_cents <> 170000
     or r.annual_spent_cents <> 30000
     or r.last_month_balance_cents <> 70000 then
    raise exception 'FAIL activity exclusion: %', r;
  end if;
end;
$$;

update public.households
set category_rollover_enabled = false
where id = 'c7777777-0000-4000-8000-000000000003';

do $$
declare
  r record;
begin
  select * into r
  from public.get_category_rollovers('c7777777-0000-4000-8000-000000000003', '2026-02-15')
  where category_id = 'd7777777-0000-4000-8000-000000000003';
  if r.carryover_cents <> 0
     or r.monthly_available_cents <> 100000
     or r.annual_spent_cents <> 30000
     or r.annual_remaining_cents <> 1170000
     or r.last_month_balance_cents is not null then
    raise exception 'FAIL rollover off: %', r;
  end if;
end;
$$;

-- MARK: - Outsider isolation

set request.jwt.claims = '{"sub":"b7777777-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  denied boolean := false;
begin
  begin
    perform * from public.get_category_rollovers('c7777777-0000-4000-8000-000000000001', '2026-12-15');
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'FAIL outsider could read rollovers'; end if;
end;
$$;

reset role;
