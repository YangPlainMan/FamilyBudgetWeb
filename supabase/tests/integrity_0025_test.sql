-- 0025 save_budget_atomic regression test.
-- Run after 0001..0027 against a Supabase database or the CI PostgreSQL
-- bootstrap (supabase/tests/ci_bootstrap.sql). Exercises:
--   * one RPC atomically updates household settings, periods, instances, plans
--   * periods and plan effective dates derive from p_anchor (not today)
--   * archived/legacy leaf plans and instances are preserved
--   * invalid input / non-admin / outsider calls fail without partial writes
--   * repeated saves leave exactly one active total plan

-- MARK: - Cleanup from a previous run

delete from public.budget_instances where period_id in (
  'e8800000-0000-4000-8000-000000000001',
  'e8800000-0000-4000-8000-000000000002',
  'e8800000-0000-4000-8000-000000000003',
  'e8800000-0000-4000-8000-000000000004'
);
delete from public.budget_periods where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from public.budget_plans where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from public.categories where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from public.households where id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from auth.users where id in (
  'a8800000-0000-4000-8000-000000000001',
  'b8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000001'
);

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a8800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'r25-a@example.invalid', now(), now(), now()),
  ('b8800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'r25-b@example.invalid', now(), now(), now()),
  ('c8800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'r25-c@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a8800000-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values
  ('c8800000-0000-4000-8000-000000000001', 'R25 Main',
   'a8800000-0000-4000-8000-000000000001'),
  ('c8800000-0000-4000-8000-000000000002', 'R25 Other',
   'a8800000-0000-4000-8000-000000000001');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('d8800000-0000-4000-8000-000000000001', 'c8800000-0000-4000-8000-000000000001',
   'r25-exp-parent', 'expense', '支出父类', '📦', '#DDDDDD', 0),
  ('d8800000-0000-4000-8000-000000000002', 'c8800000-0000-4000-8000-000000000001',
   'r25-inc-parent', 'income', '收入父类', '💰', '#DDDDDD', 1),
  ('d8800000-0000-4000-8000-000000000003', 'c8800000-0000-4000-8000-000000000002',
   'r25-other-parent', 'expense', '外部父类', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d8800000-0000-4000-8000-000000000011', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000001', 'r25-leaf-1', 'expense', '叶子一', '📦', '#DDDDDD', 0),
  ('d8800000-0000-4000-8000-000000000012', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000001', 'r25-leaf-2', 'expense', '叶子二', '📦', '#DDDDDD', 1),
  ('d8800000-0000-4000-8000-000000000013', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000001', 'r25-archived', 'expense', '归档叶子', '📦', '#DDDDDD', 2),
  ('d8800000-0000-4000-8000-000000000014', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000002', 'r25-income', 'income', '收入叶子', '💰', '#DDDDDD', 0),
  ('d8800000-0000-4000-8000-000000000015', 'c8800000-0000-4000-8000-000000000002',
   'd8800000-0000-4000-8000-000000000003', 'r25-other-leaf', 'expense', '外部叶子', '📦', '#DDDDDD', 0);

update public.categories
set archived_at = now()
where id = 'd8800000-0000-4000-8000-000000000013';

-- Member B (active) and legacy categories/seed data as superuser.
reset role;
select set_config('request.jwt.claims', '', false);

insert into public.household_members (household_id, user_id, role, status)
values
  ('c8800000-0000-4000-8000-000000000001',
   'b8800000-0000-4000-8000-000000000001', 'member', 'active');

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d8800000-0000-4000-8000-000000000021', 'c8800000-0000-4000-8000-000000000001',
   null, '__system.legacy.expense', 'expense', '未细分', '📦', '#DDDDDD', 9),
  ('d8800000-0000-4000-8000-000000000022', 'c8800000-0000-4000-8000-000000000001',
   'd8800000-0000-4000-8000-000000000021', 'r25-legacy-leaf', 'expense', '旧分类', '📦', '#DDDDDD', 0);

insert into public.budget_periods (id, household_id, kind, start_date, end_date)
values
  ('e8800000-0000-4000-8000-000000000001', 'c8800000-0000-4000-8000-000000000001',
   'monthly', '2026-12-15', '2027-01-15'),
  ('e8800000-0000-4000-8000-000000000002', 'c8800000-0000-4000-8000-000000000001',
   'annual', '2026-04-01', '2027-04-01'),
  ('e8800000-0000-4000-8000-000000000003', 'c8800000-0000-4000-8000-000000000002',
   'monthly', '2026-12-01', '2027-01-01');

insert into public.budget_plans
  (id, household_id, scope, category_id, amount_cents, effective_from, active, created_by)
values
  ('b8800000-0000-4000-8000-000000000001', 'c8800000-0000-4000-8000-000000000001',
   'monthly_total', null, 90000, '2026-11-15', true, 'a8800000-0000-4000-8000-000000000001'),
  ('b8800000-0000-4000-8000-000000000002', 'c8800000-0000-4000-8000-000000000001',
   'monthly_category', 'd8800000-0000-4000-8000-000000000011', 111, '2026-11-15', true,
   'a8800000-0000-4000-8000-000000000001'),
  ('b8800000-0000-4000-8000-000000000003', 'c8800000-0000-4000-8000-000000000001',
   'monthly_category', 'd8800000-0000-4000-8000-000000000012', 222, '2026-11-15', true,
   'a8800000-0000-4000-8000-000000000001'),
  ('b8800000-0000-4000-8000-000000000004', 'c8800000-0000-4000-8000-000000000001',
   'monthly_category', 'd8800000-0000-4000-8000-000000000013', 777, '2026-01-01', true,
   'a8800000-0000-4000-8000-000000000001'),
  ('b8800000-0000-4000-8000-000000000005', 'c8800000-0000-4000-8000-000000000001',
   'monthly_category', 'd8800000-0000-4000-8000-000000000022', 888, '2026-01-01', true,
   'a8800000-0000-4000-8000-000000000001'),
  ('b8800000-0000-4000-8000-000000000006', 'c8800000-0000-4000-8000-000000000001',
   'annual_total', null, 999999, '2026-04-01', true,
   'a8800000-0000-4000-8000-000000000001');

insert into public.budget_instances (period_id, scope, category_id, amount_cents)
values
  ('e8800000-0000-4000-8000-000000000001', 'monthly_total', null, 90000),
  ('e8800000-0000-4000-8000-000000000001', 'monthly_category', 'd8800000-0000-4000-8000-000000000011', 111),
  ('e8800000-0000-4000-8000-000000000001', 'monthly_category', 'd8800000-0000-4000-8000-000000000012', 222),
  ('e8800000-0000-4000-8000-000000000001', 'monthly_category', 'd8800000-0000-4000-8000-000000000013', 777),
  ('e8800000-0000-4000-8000-000000000001', 'monthly_category', 'd8800000-0000-4000-8000-000000000022', 888),
  ('e8800000-0000-4000-8000-000000000002', 'annual_total', null, 999999);

set role authenticated;
set request.jwt.claims = '{"sub":"a8800000-0000-4000-8000-000000000001","role":"authenticated"}';

-- MARK: - Atomic save and read-only preservation

do $$
declare
  h uuid := 'c8800000-0000-4000-8000-000000000001';
  lid1 uuid := 'd8800000-0000-4000-8000-000000000011';
  lid2 uuid := 'd8800000-0000-4000-8000-000000000012';
  archived uuid := 'd8800000-0000-4000-8000-000000000013';
  legacy uuid := 'd8800000-0000-4000-8000-000000000022';
  v_res jsonb;
  n int;
  v bigint;
begin
  v_res := public.save_budget_atomic(
    h, 15, 4, 1, '2026-12-20'::date, 100000, 1200000,
    jsonb_build_array(
      jsonb_build_object('category_id', lid1, 'amount_cents', 30000),
      jsonb_build_object('category_id', archived, 'amount_cents', 5000)
    ),
    false
  );
  if (v_res->>'monthlyPeriodStart')::date <> '2026-12-15'
     or (v_res->>'monthlyPeriodEnd')::date <> '2027-01-15'
     or (v_res->>'annualPeriodStart')::date <> '2026-04-01'
     or (v_res->>'annualPeriodEnd')::date <> '2027-04-01' then
    raise exception 'FAIL period calculation from anchor: %', v_res;
  end if;

  if not exists (
    select 1 from public.households
    where id = h
      and cycle_start_day = 15
      and annual_start_month = 4
      and annual_start_day = 1
      and category_rollover_enabled = false
  ) then
    raise exception 'FAIL household settings not updated';
  end if;

  if not exists (
    select 1 from public.budget_periods
    where household_id = h and kind = 'monthly'
      and start_date = '2026-12-15' and end_date = '2027-01-15'
  ) or not exists (
    select 1 from public.budget_periods
    where household_id = h and kind = 'annual'
      and start_date = '2026-04-01' and end_date = '2027-04-01'
  ) then
    raise exception 'FAIL budget_periods rows missing';
  end if;

  -- Monthly instances: total + editable leaf 1 replaced; leaf 2 cleared;
  -- archived and legacy leaf instances preserved.
  select amount_cents into v from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and scope = 'monthly_total';
  if v <> 100000 then raise exception 'FAIL monthly total instance=%', v; end if;
  select amount_cents into v from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and scope = 'monthly_category' and category_id = lid1;
  if v <> 30000 then raise exception 'FAIL leaf1 instance=%', v; end if;
  select count(*) into n from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and category_id = lid2;
  if n <> 0 then raise exception 'FAIL leaf2 instance not removed'; end if;
  select amount_cents into v from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and category_id = archived;
  if v <> 777 then raise exception 'FAIL archived instance changed=%', v; end if;
  select amount_cents into v from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and category_id = legacy;
  if v <> 888 then raise exception 'FAIL legacy instance changed=%', v; end if;

  -- Annual instances replaced with a single annual_total row.
  select count(*) into n from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000002';
  if n <> 1 then raise exception 'FAIL annual instance count=%', n; end if;
  select amount_cents into v from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000002';
  if v <> 1200000 then raise exception 'FAIL annual instance amount=%', v; end if;

  -- Plans: exactly one active total, new effective_from = period.end.
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_total';
  if n <> 1 then raise exception 'FAIL active monthly_total plans=%', n; end if;
  select amount_cents into v from public.budget_plans
  where household_id = h and active and scope = 'monthly_total';
  if v <> 100000 then raise exception 'FAIL monthly_total plan amount=%', v; end if;
  if not exists (
    select 1 from public.budget_plans
    where household_id = h and active and scope = 'monthly_total'
      and effective_from = '2027-01-15'
  ) then
    raise exception 'FAIL monthly total effective_from';
  end if;
  if not exists (
    select 1 from public.budget_plans
    where household_id = h and active and scope = 'annual_total'
      and amount_cents = 1200000 and effective_from = '2027-04-01'
  ) then
    raise exception 'FAIL annual plan';
  end if;
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_category'
    and category_id = lid1 and amount_cents = 30000
    and effective_from = '2027-01-15';
  if n <> 1 then raise exception 'FAIL leaf1 plan'; end if;
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_category'
    and category_id = lid2;
  if n <> 0 then raise exception 'FAIL leaf2 active plan remains'; end if;
  select amount_cents into v from public.budget_plans
  where household_id = h and active and category_id = archived;
  if v <> 777 then raise exception 'FAIL archived plan changed=%', v; end if;
  select amount_cents into v from public.budget_plans
  where household_id = h and active and category_id = legacy;
  if v <> 888 then raise exception 'FAIL legacy plan changed=%', v; end if;

  -- Second save replaces the first snapshot without duplicate active plans.
  perform public.save_budget_atomic(
    h, 15, 4, 1, '2026-12-20'::date, 200000, 2400000,
    jsonb_build_array(
      jsonb_build_object('category_id', lid2, 'amount_cents', 40000)
    ),
    false
  );
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_total';
  if n <> 1 then raise exception 'FAIL duplicate active total after resave=%', n; end if;
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_category'
    and category_id = lid1;
  if n <> 0 then raise exception 'FAIL old leaf1 plan still active'; end if;
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_category'
    and category_id = lid2 and amount_cents = 40000;
  if n <> 1 then raise exception 'FAIL leaf2 resave plan'; end if;
  select count(*) into n from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and scope = 'monthly_category' and category_id = lid1;
  if n <> 0 then raise exception 'FAIL old leaf1 instance remains'; end if;
  select count(*) into n from public.budget_instances
  where period_id = 'e8800000-0000-4000-8000-000000000001'
    and scope = 'monthly_category' and category_id = lid2;
  if n <> 1 then raise exception 'FAIL leaf2 resave instance'; end if;
end;
$$;

-- MARK: - Validation, permissions and atomic rollback

do $$
declare
  h uuid := 'c8800000-0000-4000-8000-000000000001';
  lid1 uuid := 'd8800000-0000-4000-8000-000000000011';
  lid2 uuid := 'd8800000-0000-4000-8000-000000000012';
  exp_parent uuid := 'd8800000-0000-4000-8000-000000000001';
  inc_leaf uuid := 'd8800000-0000-4000-8000-000000000014';
  other_leaf uuid := 'd8800000-0000-4000-8000-000000000015';
  denied boolean;
  n int;
begin
  -- Cross-household category rejects the whole call and leaves state untouched.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 20, 4, 1, '2026-12-20'::date, 500000, 5000000,
      jsonb_build_array(
        jsonb_build_object('category_id', lid1, 'amount_cents', 1000),
        jsonb_build_object('category_id', other_leaf, 'amount_cents', 1000)
      ), true);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL cross-household category accepted'; end if;
  if not exists (
    select 1 from public.households
    where id = h and cycle_start_day = 15 and category_rollover_enabled = false
  ) then
    raise exception 'FAIL invalid save partially updated household';
  end if;
  select count(*) into n from public.budget_plans
  where household_id = h and active and scope = 'monthly_total'
    and amount_cents = 200000;
  if n <> 1 then raise exception 'FAIL invalid save partially updated plans'; end if;

  -- Income category rejected.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 4, 1, '2026-12-20'::date, 200000, 2400000,
      jsonb_build_array(
        jsonb_build_object('category_id', inc_leaf, 'amount_cents', 1000)
      ), false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL income category accepted'; end if;

  -- Parent category rejected.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 4, 1, '2026-12-20'::date, 200000, 2400000,
      jsonb_build_array(
        jsonb_build_object('category_id', exp_parent, 'amount_cents', 1000)
      ), false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL parent category accepted'; end if;

  -- Duplicate category rejected.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 4, 1, '2026-12-20'::date, 200000, 2400000,
      jsonb_build_array(
        jsonb_build_object('category_id', lid1, 'amount_cents', 1000),
        jsonb_build_object('category_id', lid1, 'amount_cents', 2000)
      ), false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL duplicate category accepted'; end if;

  -- Negative / overflow amount rejected.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 4, 1, '2026-12-20'::date, -1, 2400000, '[]'::jsonb, false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL negative total accepted'; end if;

  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 4, 1, '2026-12-20'::date, 200000, 2400000,
      jsonb_build_array(
        jsonb_build_object('category_id', lid1, 'amount_cents', 1000000000)
      ), false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL overflow category amount accepted'; end if;

  -- Category sum above monthly total rejected.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 4, 1, '2026-12-20'::date, 1000, 2400000,
      jsonb_build_array(
        jsonb_build_object('category_id', lid1, 'amount_cents', 2000)
      ), false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL category sum over total accepted'; end if;

  -- Invalid cycle settings rejected.
  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 32, 4, 1, '2026-12-20'::date, 200000, 2400000, '[]'::jsonb, false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL invalid cycle day accepted'; end if;

  denied := false;
  begin
    perform public.save_budget_atomic(
      h, 15, 2, 30, '2026-12-20'::date, 200000, 2400000, '[]'::jsonb, false);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL impossible annual start date accepted'; end if;
end;
$$;

-- Plain member cannot save.
set request.jwt.claims = '{"sub":"b8800000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
declare
  denied boolean := false;
begin
  begin
    perform public.save_budget_atomic(
      'c8800000-0000-4000-8000-000000000001', 15, 4, 1,
      '2026-12-20'::date, 100000, 1200000, '[]'::jsonb, false);
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then raise exception 'FAIL member saved budget'; end if;
end;
$$;

-- Outsider cannot save.
set request.jwt.claims = '{"sub":"c8800000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
declare
  denied boolean := false;
begin
  begin
    perform public.save_budget_atomic(
      'c8800000-0000-4000-8000-000000000001', 15, 4, 1,
      '2026-12-20'::date, 100000, 1200000, '[]'::jsonb, false);
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then raise exception 'FAIL outsider saved budget'; end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.budget_instances where period_id in (
  'e8800000-0000-4000-8000-000000000001',
  'e8800000-0000-4000-8000-000000000002',
  'e8800000-0000-4000-8000-000000000003',
  'e8800000-0000-4000-8000-000000000004'
);
delete from public.budget_periods where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from public.budget_plans where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from public.categories where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from public.households where id in (
  'c8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000002'
);
delete from auth.users where id in (
  'a8800000-0000-4000-8000-000000000001',
  'b8800000-0000-4000-8000-000000000001',
  'c8800000-0000-4000-8000-000000000001'
);

select 'INTEGRITY 0025 TESTS PASSED' as result;
