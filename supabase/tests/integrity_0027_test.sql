-- 0027 budget category guard regression test.
-- Run after 0001..0027 against a Supabase database or the CI PostgreSQL
-- bootstrap (supabase/tests/ci_bootstrap.sql). Exercises:
--   * budget_plans / budget_instances reject cross-household, income and
--     parent categories on INSERT and UPDATE
--   * valid expense leaf plans/instances (including archived historical
--     leaves) and total rows still work

-- MARK: - Cleanup from a previous run

delete from public.budget_instances where period_id in (
  'ea990000-0000-4000-8000-000000000001',
  'ea990000-0000-4000-8000-000000000002'
);
delete from public.budget_periods where id in (
  'ea990000-0000-4000-8000-000000000001',
  'ea990000-0000-4000-8000-000000000002'
);
delete from public.budget_plans where household_id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
);
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
);
delete from public.households where id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
);
delete from auth.users where id = 'a9900000-0000-4000-8000-000000000011';

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a9900000-0000-4000-8000-000000000011', 'authenticated', 'authenticated',
   'r27@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a9900000-0000-4000-8000-000000000011","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values
  ('c9900000-0000-4000-8000-000000000011', 'R27 Main',
   'a9900000-0000-4000-8000-000000000011'),
  ('c9900000-0000-4000-8000-000000000012', 'R27 Other',
   'a9900000-0000-4000-8000-000000000011');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('d9900000-0000-4000-8000-000000000031', 'c9900000-0000-4000-8000-000000000011',
   'r27-exp-parent', 'expense', '支出父类', '📦', '#DDDDDD', 0),
  ('d9900000-0000-4000-8000-000000000032', 'c9900000-0000-4000-8000-000000000011',
   'r27-inc-parent', 'income', '收入父类', '💰', '#DDDDDD', 1),
  ('d9900000-0000-4000-8000-000000000033', 'c9900000-0000-4000-8000-000000000012',
   'r27-other-parent', 'expense', '外部父类', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d9900000-0000-4000-8000-000000000041', 'c9900000-0000-4000-8000-000000000011',
   'd9900000-0000-4000-8000-000000000031', 'r27-exp-leaf', 'expense', '支出叶子', '📦', '#DDDDDD', 0),
  ('d9900000-0000-4000-8000-000000000042', 'c9900000-0000-4000-8000-000000000011',
   'd9900000-0000-4000-8000-000000000031', 'r27-archived-leaf', 'expense', '归档叶子', '📦', '#DDDDDD', 1),
  ('d9900000-0000-4000-8000-000000000043', 'c9900000-0000-4000-8000-000000000011',
   'd9900000-0000-4000-8000-000000000032', 'r27-inc-leaf', 'income', '收入叶子', '💰', '#DDDDDD', 0),
  ('d9900000-0000-4000-8000-000000000044', 'c9900000-0000-4000-8000-000000000012',
   'd9900000-0000-4000-8000-000000000033', 'r27-other-leaf', 'expense', '外部叶子', '📦', '#DDDDDD', 0);

update public.categories
set archived_at = now()
where id = 'd9900000-0000-4000-8000-000000000042';

insert into public.budget_periods (id, household_id, kind, start_date, end_date)
values
  ('ea990000-0000-4000-8000-000000000001', 'c9900000-0000-4000-8000-000000000011',
   'monthly', '2026-12-01', '2027-01-01'),
  ('ea990000-0000-4000-8000-000000000002', 'c9900000-0000-4000-8000-000000000012',
   'monthly', '2026-12-01', '2027-01-01');

-- MARK: - budget_plans guard

do $$
declare
  h uuid := 'c9900000-0000-4000-8000-000000000011';
  uid uuid := 'a9900000-0000-4000-8000-000000000011';
  leaf uuid := 'd9900000-0000-4000-8000-000000000041';
  archived uuid := 'd9900000-0000-4000-8000-000000000042';
  inc_leaf uuid := 'd9900000-0000-4000-8000-000000000043';
  other_leaf uuid := 'd9900000-0000-4000-8000-000000000044';
  exp_parent uuid := 'd9900000-0000-4000-8000-000000000031';
  plan_id uuid := 'b9900000-0000-4000-8000-000000000001';
  archived_plan_id uuid := 'b9900000-0000-4000-8000-000000000002';
  total_plan_id uuid := 'b9900000-0000-4000-8000-000000000003';
  denied boolean;
begin
  -- Valid leaf, archived leaf (read-only history) and total plan.
  insert into public.budget_plans
    (id, household_id, scope, category_id, amount_cents, effective_from, created_by)
  values
    (plan_id, h, 'monthly_category', leaf, 1000, '2026-12-01', uid),
    (archived_plan_id, h, 'monthly_category', archived, 2000, '2026-12-01', uid),
    (total_plan_id, h, 'monthly_total', null, 5000, '2026-12-01', uid);

  -- Cross-household category.
  denied := false;
  begin
    insert into public.budget_plans
      (household_id, scope, category_id, amount_cents, effective_from, created_by)
    values (h, 'monthly_category', other_leaf, 1000, '2026-12-01', uid);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL plan accepted cross-household category'; end if;

  -- Income category.
  denied := false;
  begin
    insert into public.budget_plans
      (household_id, scope, category_id, amount_cents, effective_from, created_by)
    values (h, 'monthly_category', inc_leaf, 1000, '2026-12-01', uid);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL plan accepted income category'; end if;

  -- Parent category.
  denied := false;
  begin
    insert into public.budget_plans
      (household_id, scope, category_id, amount_cents, effective_from, created_by)
    values (h, 'monthly_category', exp_parent, 1000, '2026-12-01', uid);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL plan accepted parent category'; end if;

  -- UPDATE cannot move a plan to a cross-household or parent category.
  denied := false;
  begin
    update public.budget_plans
    set category_id = other_leaf
    where id = plan_id;
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL plan update accepted cross-household category'; end if;

  denied := false;
  begin
    update public.budget_plans
    set category_id = exp_parent
    where id = plan_id;
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL plan update accepted parent category'; end if;

  -- Household cannot be changed.
  denied := false;
  begin
    update public.budget_plans
    set household_id = 'c9900000-0000-4000-8000-000000000012'
    where id = plan_id;
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL plan household update accepted'; end if;

  -- Legitimate amount/active updates still work.
  update public.budget_plans
  set amount_cents = 1500, active = false
  where id = plan_id;
  if not exists (
    select 1 from public.budget_plans
    where id = plan_id and amount_cents = 1500 and active = false
  ) then
    raise exception 'FAIL valid plan update';
  end if;
end;
$$;

-- MARK: - budget_instances guard

do $$
declare
  h uuid := 'c9900000-0000-4000-8000-000000000011';
  period_id uuid := 'ea990000-0000-4000-8000-000000000001';
  leaf uuid := 'd9900000-0000-4000-8000-000000000041';
  inc_leaf uuid := 'd9900000-0000-4000-8000-000000000043';
  other_leaf uuid := 'd9900000-0000-4000-8000-000000000044';
  exp_parent uuid := 'd9900000-0000-4000-8000-000000000031';
  instance_id uuid := 'da990000-0000-4000-8000-000000000001';
  denied boolean;
begin
  insert into public.budget_instances
    (id, period_id, scope, category_id, amount_cents)
  values
    (instance_id, period_id, 'monthly_category', leaf, 1000);
  insert into public.budget_instances
    (period_id, scope, category_id, amount_cents)
  values
    (period_id, 'monthly_total', null, 5000);

  -- Cross-household category.
  denied := false;
  begin
    insert into public.budget_instances
      (period_id, scope, category_id, amount_cents)
    values (period_id, 'monthly_category', other_leaf, 1000);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL instance accepted cross-household category'; end if;

  -- Income category.
  denied := false;
  begin
    insert into public.budget_instances
      (period_id, scope, category_id, amount_cents)
    values (period_id, 'monthly_category', inc_leaf, 1000);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL instance accepted income category'; end if;

  -- Parent category.
  denied := false;
  begin
    insert into public.budget_instances
      (period_id, scope, category_id, amount_cents)
    values (period_id, 'monthly_category', exp_parent, 1000);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL instance accepted parent category'; end if;

  -- UPDATE cannot switch an instance to another household's category.
  denied := false;
  begin
    update public.budget_instances
    set category_id = other_leaf
    where id = instance_id;
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL instance update accepted cross-household category'; end if;

  -- Legitimate amount update still works.
  update public.budget_instances
  set amount_cents = 1200
  where id = instance_id;
  if not exists (
    select 1 from public.budget_instances
    where id = instance_id and amount_cents = 1200
  ) then
    raise exception 'FAIL valid instance update';
  end if;

  -- h is intentionally referenced for household consistency documentation.
  if not exists (
    select 1 from public.budget_periods
    where id = period_id and household_id = h
  ) then
    raise exception 'FAIL fixture household mismatch';
  end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.budget_instances where period_id in (
  'ea990000-0000-4000-8000-000000000001',
  'ea990000-0000-4000-8000-000000000002'
);
delete from public.budget_periods where id in (
  'ea990000-0000-4000-8000-000000000001',
  'ea990000-0000-4000-8000-000000000002'
);
delete from public.budget_plans where household_id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
);
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
);
delete from public.households where id in (
  'c9900000-0000-4000-8000-000000000011',
  'c9900000-0000-4000-8000-000000000012'
);
delete from auth.users where id = 'a9900000-0000-4000-8000-000000000011';

select 'INTEGRITY 0027 TESTS PASSED' as result;
