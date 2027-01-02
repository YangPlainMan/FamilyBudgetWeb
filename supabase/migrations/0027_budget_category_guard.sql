-- 0027_budget_category_guard.sql
-- 为 budget_plans / budget_instances 增加 BEFORE INSERT/UPDATE 触发器，
-- 阻止直写路径跨家庭挂分类、挂收入分类或父分类。
--
-- 校验口径与前端 validateBudgetCategory / categories_tree_guard 对齐：
--   * monthly_category 行的 category_id 必须存在；
--   * 分类属于同一 household（budget_instances 以所属 budget_periods 的
--     household_id 为准）；
--   * 分类 kind 必须是 expense，且必须是二级叶子（parent_id is not null）；
--   * 父级存在、同家庭、同 expense、且父级自身不再有父级（最多两级）。
--
-- 说明：归档/历史（__system.legacy.*）叶子仍允许存在与更新，因为它们是
-- 只读历史预算，保存预算和备份导入不应破坏既有数据。触发器只校验新写入
-- 或更新后的行，不改写历史数据。
--
-- PRECONDITIONS: 0001–0026 applied。幂等、单事务。

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if to_regclass('public.budget_plans') is null then
    missing := array_append(missing, 'public.budget_plans');
  end if;
  if to_regclass('public.budget_instances') is null then
    missing := array_append(missing, 'public.budget_instances');
  end if;
  if to_regclass('public.budget_periods') is null then
    missing := array_append(missing, 'public.budget_periods');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0027 前置检查失败：缺少对象 %。请先执行 0001–0026 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public._assert_budget_category(
  p_household_id uuid,
  p_category_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category public.categories%rowtype;
  v_parent public.categories%rowtype;
begin
  if p_category_id is null then
    raise exception '分类预算必须选择分类';
  end if;
  select * into v_category
  from public.categories c
  where c.id = p_category_id and c.household_id = p_household_id;
  if not found then
    raise exception '预算分类不存在或属于其他家庭';
  end if;
  if v_category.kind <> 'expense' then
    raise exception '预算只能使用支出分类';
  end if;
  if v_category.parent_id is null then
    raise exception '预算必须使用二级分类';
  end if;

  select * into v_parent
  from public.categories c
  where c.id = v_category.parent_id;
  if not found then
    raise exception '预算分类父级不存在';
  end if;
  if v_parent.household_id <> p_household_id then
    raise exception '预算分类父级属于其他家庭';
  end if;
  if v_parent.kind <> 'expense' then
    raise exception '预算分类父级类型不一致';
  end if;
  if v_parent.parent_id is not null then
    raise exception '分类最多支持两级';
  end if;
end;
$$;

revoke all on function public._assert_budget_category(uuid, uuid) from public, anon, authenticated;

create or replace function public.budget_plans_category_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.household_id is distinct from old.household_id then
    raise exception '预算计划所属家庭不可修改';
  end if;
  if new.scope = 'monthly_category' then
    perform public._assert_budget_category(new.household_id, new.category_id);
  end if;
  return new;
end;
$$;

drop trigger if exists budget_plans_category_guard on public.budget_plans;
create trigger budget_plans_category_guard
  before insert or update on public.budget_plans
  for each row execute function public.budget_plans_category_guard();

create or replace function public.budget_instances_category_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_household_id uuid;
begin
  if new.scope = 'monthly_category' then
    select household_id into v_household_id
    from public.budget_periods
    where id = new.period_id;
    if v_household_id is null then
      raise exception '预算周期不存在';
    end if;
    perform public._assert_budget_category(v_household_id, new.category_id);
  end if;
  return new;
end;
$$;

drop trigger if exists budget_instances_category_guard on public.budget_instances;
create trigger budget_instances_category_guard
  before insert or update on public.budget_instances
  for each row execute function public.budget_instances_category_guard();

commit;
