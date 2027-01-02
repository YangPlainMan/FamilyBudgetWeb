-- 0026_transaction_category_validation.sql
-- 收紧流水 RPC 的服务端分类校验，与前端 validateCategorySelection 对齐。
--
-- 0012 的 _assert_valid_transaction_fields 只校验分类存在且属于当前家庭。
-- 本迁移替换该函数（保持签名不变，create_transaction_with_tags /
-- update_transaction_with_tags / import_transactions_atomic 继续生效），
-- 补充校验：
--   * 分类 kind 与流水类型一致：income -> income；expense / refund /
--     transfer -> expense（与前端 categoryKindForType 一致）；
--   * 必须是二级叶子（parent_id is not null），且父级存在、同家庭、同 kind、
--     父级自身不再有父级（最多两级）；
--   * 分类不得归档（archived_at is null）。
--
-- 兼容性说明：
--   * 历史分类（父级为 __system.legacy.*）下的叶子仍可通过，保证编辑旧流水
--     不受影响（是否允许改选历史分类由前端 allowLegacy 规则控制）；
--   * 归档分类与父分类上的历史流水仍保留在库中，但不能再通过 RPC 新增或
--     修改为这些分类（与前端新记录校验口径一致）。
--
-- PRECONDITIONS: 0001–0025 applied（含 0012 校验函数、0010 archived_at）。
-- 幂等、单事务。

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if to_regprocedure('public._assert_valid_transaction_fields(uuid, text, bigint, uuid, timestamptz, date, text)') is null then
    missing := array_append(missing, 'public._assert_valid_transaction_fields(...) (0012)');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'categories'
      and column_name = 'parent_id'
  ) then
    missing := array_append(missing, 'categories.parent_id');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'categories'
      and column_name = 'archived_at'
  ) then
    missing := array_append(missing, 'categories.archived_at (0010)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0026 前置检查失败：缺少对象 %。请先执行 0001–0025 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public._assert_valid_transaction_fields(
  p_household_id uuid,
  p_type text,
  p_amount_cents bigint,
  p_category_id uuid,
  p_occurred_at timestamptz,
  p_occurred_on date,
  p_note text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_expected_kind text;
  v_category public.categories%rowtype;
  v_parent public.categories%rowtype;
begin
  if p_type is null or p_type not in ('expense', 'income', 'transfer', 'refund') then
    raise exception '无效的流水类型';
  end if;
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > 999999999 then
    raise exception '金额必须在 0.01 到 9,999,999.99 之间';
  end if;
  if p_occurred_at is null or p_occurred_on is null then
    raise exception '缺少流水日期';
  end if;
  if char_length(v_note) > 2000 then
    raise exception '备注最多 2000 个字符';
  end if;

  if p_category_id is null then
    raise exception '分类不存在或不属于当前家庭';
  end if;
  select * into v_category
  from public.categories c
  where c.id = p_category_id and c.household_id = p_household_id;
  if not found then
    raise exception '分类不存在或不属于当前家庭';
  end if;

  v_expected_kind := case when p_type = 'income' then 'income' else 'expense' end;
  if v_category.kind <> v_expected_kind then
    raise exception '分类收支类型不一致';
  end if;
  if v_category.archived_at is not null then
    raise exception '该分类已归档，不能用于新记录';
  end if;
  if v_category.parent_id is null then
    raise exception '请选择二级分类';
  end if;

  select * into v_parent
  from public.categories c
  where c.id = v_category.parent_id;
  if not found then
    raise exception '分类父级不存在';
  end if;
  if v_parent.household_id <> p_household_id then
    raise exception '分类父级属于其他家庭';
  end if;
  if v_parent.kind <> v_expected_kind then
    raise exception '分类父级类型不一致';
  end if;
  if v_parent.parent_id is not null then
    raise exception '分类最多支持两级';
  end if;

  return v_note;
end;
$$;

revoke all on function public._assert_valid_transaction_fields(uuid, text, bigint, uuid, timestamptz, date, text) from public, anon, authenticated;

commit;
