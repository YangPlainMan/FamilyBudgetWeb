-- 0025_save_budget_atomic.sql
-- 将「保存预算」改为单事务安全定义 RPC，修复顺序写表导致的半写与并发重复。
--
-- 背景：saveBudget() 以前依次更新 households 周期设置、删插
-- budget_instances、去活并插入 budget_plans；中途失败会半写，两个管理员
-- 并发保存会产生重复 active 计划或 23505。
--
-- 本迁移新增 save_budget_atomic(...)：
--   * 单事务内完成 households 周期设置 + budget_instances + budget_plans；
--   * 先校验调用者必须是家庭所有者/管理员（is_household_admin）；
--   * 锁定 households 行，串行化同一家庭的并发保存；
--   * 周期与生效日期全部基于调用方传入的 p_anchor（不再在内部重算 today），
--     与前端 monthlyPeriod/annualPeriod 使用同一份锚点（0020 周期函数）；
--   * 校验周期参数、金额范围、分类属于同一家庭且为支出二级叶子；
--   * 复刻前端只读语义：归档/历史（__system.legacy.*）分类的计划与实例保持
--     原样；只替换总预算与可编辑叶子的计划/实例。
--
-- PRECONDITIONS: 0001–0024 applied（含 0019 category_rollover_enabled 与
-- 0020 周期辅助函数）。幂等、单事务。

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.households') is null then
    missing := array_append(missing, 'public.households');
  end if;
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if to_regclass('public.budget_plans') is null then
    missing := array_append(missing, 'public.budget_plans');
  end if;
  if to_regclass('public.budget_periods') is null then
    missing := array_append(missing, 'public.budget_periods');
  end if;
  if to_regclass('public.budget_instances') is null then
    missing := array_append(missing, 'public.budget_instances');
  end if;
  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'public.is_household_admin(uuid)');
  end if;
  if to_regprocedure('public._rollover_days_in_month(integer, integer)') is null then
    missing := array_append(missing, 'public._rollover_days_in_month(integer, integer) (0020)');
  end if;
  if to_regprocedure('public._rollover_monthly_period(date, integer)') is null then
    missing := array_append(missing, 'public._rollover_monthly_period(date, integer) (0020)');
  end if;
  if to_regprocedure('public._rollover_annual_period(date, integer, integer)') is null then
    missing := array_append(missing, 'public._rollover_annual_period(date, integer, integer) (0020)');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'households'
      and column_name = 'category_rollover_enabled'
  ) then
    missing := array_append(missing, 'households.category_rollover_enabled (0019)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0025 前置检查失败：缺少对象 %。请先执行 0001–0024 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public.save_budget_atomic(
  p_household_id uuid,
  p_cycle_start_day int,
  p_annual_start_month int,
  p_annual_start_day int,
  p_anchor date,
  p_monthly_total_cents bigint,
  p_annual_total_cents bigint,
  p_categories jsonb default '[]'::jsonb,
  p_rollover_enabled boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_category_id uuid;
  v_amount bigint;
  v_category public.categories%rowtype;
  v_parent public.categories%rowtype;
  v_seen uuid[] := '{}';
  v_category_sum bigint := 0;
  v_monthly_start date;
  v_monthly_end date;
  v_annual_start date;
  v_annual_end date;
  v_monthly_period_id uuid;
  v_annual_period_id uuid;
  v_editable_ids uuid[];
  v_editable_count int := 0;
  v_plan_count int := 0;
  v_instance_count int := 0;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if not public.is_household_admin(p_household_id) then
    raise exception '只有家庭所有者/管理员可以修改家庭预算' using errcode = '42501';
  end if;

  -- 锁定家庭行，串行化并发的预算保存（避免重复 active 计划/23505）。
  perform 1 from public.households where id = p_household_id for update;
  if not found then
    raise exception '家庭不存在' using errcode = 'P0002';
  end if;

  -- 周期设置校验（与前端 validateCycleSettings 对齐）。
  if p_cycle_start_day is null or p_cycle_start_day < 1 or p_cycle_start_day > 31 then
    raise exception '每月起始日需为 1–31 的整数' using errcode = '22023';
  end if;
  if p_annual_start_month is null or p_annual_start_month < 1 or p_annual_start_month > 12 then
    raise exception '年度起始月需为 1–12 的整数' using errcode = '22023';
  end if;
  if p_annual_start_day is null or p_annual_start_day < 1 or p_annual_start_day > 31 then
    raise exception '年度起始日需为 1–31 的整数' using errcode = '22023';
  end if;
  if p_annual_start_day > public._rollover_days_in_month(2024, p_annual_start_month) then
    raise exception '年度起始日 % 在 % 月不存在', p_annual_start_day, p_annual_start_month
      using errcode = '22023';
  end if;
  if p_anchor is null then
    raise exception '缺少预算周期锚点日期' using errcode = '22023';
  end if;

  if p_monthly_total_cents is null
     or p_monthly_total_cents < 0
     or p_monthly_total_cents > 999999999 then
    raise exception '预算金额必须在 0 到 9,999,999.99 之间' using errcode = '22023';
  end if;
  if p_annual_total_cents is null
     or p_annual_total_cents < 0
     or p_annual_total_cents > 999999999 then
    raise exception '预算金额必须在 0 到 9,999,999.99 之间' using errcode = '22023';
  end if;

  if p_categories is null or jsonb_typeof(p_categories) <> 'array' then
    raise exception '分类预算格式无效' using errcode = '22023';
  end if;

  -- 先校验所有分类条目，再执行任何写入。
  for v_item in
    select value from jsonb_array_elements(p_categories)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception '分类预算格式无效' using errcode = '22023';
    end if;
    if coalesce(v_item->>'category_id', '')
       !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception '预算分类无效' using errcode = '22023';
    end if;
    v_category_id := (v_item->>'category_id')::uuid;

    if coalesce(v_item->>'amount_cents', '') !~ '^-?[0-9]{1,12}$' then
      raise exception '预算金额无效' using errcode = '22023';
    end if;
    v_amount := (v_item->>'amount_cents')::bigint;
    if v_amount < 0 or v_amount > 999999999 then
      raise exception '预算金额无效' using errcode = '22023';
    end if;

    if v_category_id = any(v_seen) then
      raise exception '同一分类不能重复设置预算' using errcode = '22023';
    end if;
    v_seen := array_append(v_seen, v_category_id);

    select * into v_category
    from public.categories
    where id = v_category_id;
    if not found then
      raise exception '预算分类不存在' using errcode = '22023';
    end if;
    if v_category.household_id <> p_household_id then
      raise exception '预算分类属于其他家庭' using errcode = '22023';
    end if;
    if v_category.kind <> 'expense' then
      raise exception '预算只能使用支出分类' using errcode = '22023';
    end if;
    if v_category.parent_id is null then
      raise exception '预算必须使用二级分类' using errcode = '22023';
    end if;

    select * into v_parent
    from public.categories
    where id = v_category.parent_id;
    if not found then
      raise exception '预算分类父级不存在' using errcode = '22023';
    end if;
    if v_parent.household_id <> p_household_id then
      raise exception '预算分类父级属于其他家庭' using errcode = '22023';
    end if;
    if v_parent.kind <> 'expense' then
      raise exception '预算分类父级类型不一致' using errcode = '22023';
    end if;
    if v_parent.parent_id is not null then
      raise exception '分类最多支持两级' using errcode = '22023';
    end if;

    v_category_sum := v_category_sum + v_amount;
  end loop;

  if v_category_sum > p_monthly_total_cents then
    raise exception '分类预算合计不能超过月度总预算' using errcode = '22023';
  end if;

  -- 周期完全基于 p_anchor 与本次设置计算（不重算 today）。
  select period_start, period_end
  into v_monthly_start, v_monthly_end
  from public._rollover_monthly_period(p_anchor, p_cycle_start_day);

  select period_start, period_end
  into v_annual_start, v_annual_end
  from public._rollover_annual_period(p_anchor, p_annual_start_month, p_annual_start_day);

  -- 家庭周期设置。
  update public.households
  set cycle_start_day = p_cycle_start_day,
      annual_start_month = p_annual_start_month,
      annual_start_day = p_annual_start_day,
      category_rollover_enabled = coalesce(p_rollover_enabled, true)
  where id = p_household_id;

  -- 可编辑叶子：本家庭支出二级叶子中未归档、且父级不是历史只读组的分类。
  select coalesce(array_agg(c.id), '{}'::uuid[])
  into v_editable_ids
  from public.categories c
  join public.categories p on p.id = c.parent_id
  where c.household_id = p_household_id
    and c.kind = 'expense'
    and c.parent_id is not null
    and c.archived_at is null
    and p.household_id = p_household_id
    and p.kind = 'expense'
    and p.parent_id is null
    and left(p.name, 16) <> '__system.legacy.';
  v_editable_count := coalesce(array_length(v_editable_ids, 1), 0);

  -- 月度周期：创建或复用预算周期行。
  insert into public.budget_periods (household_id, kind, start_date, end_date)
  values (p_household_id, 'monthly', v_monthly_start, v_monthly_end)
  on conflict (household_id, kind, start_date)
  do update set end_date = excluded.end_date
  returning id into v_monthly_period_id;

  -- 年度周期同理。
  insert into public.budget_periods (household_id, kind, start_date, end_date)
  values (p_household_id, 'annual', v_annual_start, v_annual_end)
  on conflict (household_id, kind, start_date)
  do update set end_date = excluded.end_date
  returning id into v_annual_period_id;

  -- 月度实例：只替换总预算与可编辑叶子；归档/历史叶子实例保持原样。
  delete from public.budget_instances
  where period_id = v_monthly_period_id
    and scope = 'monthly_total';
  if v_editable_count > 0 then
    delete from public.budget_instances
    where period_id = v_monthly_period_id
      and scope = 'monthly_category'
      and category_id = any(v_editable_ids);
  end if;

  insert into public.budget_instances
    (period_id, scope, category_id, amount_cents, source_plan_id)
  values
    (v_monthly_period_id, 'monthly_total', null, p_monthly_total_cents, null);
  v_instance_count := 1;

  for v_item in
    select value from jsonb_array_elements(p_categories)
  loop
    v_category_id := (v_item->>'category_id')::uuid;
    v_amount := (v_item->>'amount_cents')::bigint;

    select * into v_category
    from public.categories
    where id = v_category_id;
    select * into v_parent
    from public.categories
    where id = v_category.parent_id;

    -- 与前端 isEditableBudgetLeaf 对齐：归档或历史分类只读，不写入。
    if v_category.archived_at is not null
       or left(v_parent.name, 16) = '__system.legacy.' then
      continue;
    end if;

    insert into public.budget_instances
      (period_id, scope, category_id, amount_cents, source_plan_id)
    values
      (v_monthly_period_id, 'monthly_category', v_category_id, v_amount, null);
    v_instance_count := v_instance_count + 1;
  end loop;

  -- 年度实例：整期替换为单一总预算。
  delete from public.budget_instances
  where period_id = v_annual_period_id;
  insert into public.budget_instances
    (period_id, scope, category_id, amount_cents, source_plan_id)
  values
    (v_annual_period_id, 'annual_total', null, p_annual_total_cents, null);
  v_instance_count := v_instance_count + 1;

  -- 预算计划：去活总预算与可编辑叶子，保留只读叶子当前计划。
  update public.budget_plans
  set active = false
  where household_id = p_household_id
    and active = true
    and scope in ('monthly_total', 'annual_total');
  if v_editable_count > 0 then
    update public.budget_plans
    set active = false
    where household_id = p_household_id
      and active = true
      and scope = 'monthly_category'
      and category_id = any(v_editable_ids);
  end if;

  insert into public.budget_plans
    (household_id, scope, category_id, amount_cents, effective_from, active, created_by)
  values
    (p_household_id, 'monthly_total', null, p_monthly_total_cents,
     v_monthly_end, true, auth.uid());
  v_plan_count := 1;

  for v_item in
    select value from jsonb_array_elements(p_categories)
  loop
    v_category_id := (v_item->>'category_id')::uuid;
    v_amount := (v_item->>'amount_cents')::bigint;

    select * into v_category
    from public.categories
    where id = v_category_id;
    select * into v_parent
    from public.categories
    where id = v_category.parent_id;

    if v_category.archived_at is not null
       or left(v_parent.name, 16) = '__system.legacy.' then
      continue;
    end if;

    insert into public.budget_plans
      (household_id, scope, category_id, amount_cents, effective_from, active, created_by)
    values
      (p_household_id, 'monthly_category', v_category_id, v_amount,
       v_monthly_end, true, auth.uid());
    v_plan_count := v_plan_count + 1;
  end loop;

  insert into public.budget_plans
    (household_id, scope, category_id, amount_cents, effective_from, active, created_by)
  values
    (p_household_id, 'annual_total', null, p_annual_total_cents,
     v_annual_end, true, auth.uid());
  v_plan_count := v_plan_count + 1;

  return jsonb_build_object(
    'monthlyPeriodId', v_monthly_period_id,
    'annualPeriodId', v_annual_period_id,
    'monthlyPeriodStart', v_monthly_start,
    'monthlyPeriodEnd', v_monthly_end,
    'annualPeriodStart', v_annual_start,
    'annualPeriodEnd', v_annual_end,
    'plans', v_plan_count,
    'instances', v_instance_count
  );
end;
$$;

revoke all on function public.save_budget_atomic(uuid, int, int, int, date, bigint, bigint, jsonb, boolean) from public, anon;
grant execute on function public.save_budget_atomic(uuid, int, int, int, date, bigint, bigint, jsonb, boolean) to authenticated;
grant all on function public.save_budget_atomic(uuid, int, int, int, date, bigint, bigint, jsonb, boolean) to service_role;

commit;
