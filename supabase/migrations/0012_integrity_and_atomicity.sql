-- 0012_integrity_and_atomicity.sql
-- Atomic writes, optimistic concurrency, soft delete, and input bounds.
--
-- PRECONDITIONS
--   * 0001–0011 applied: public.transactions (with version + deleted_at),
--     public.tags, public.transaction_tags, public.budget_plans,
--     public.budget_periods, public.budget_instances,
--     public.is_household_member(uuid), public.is_household_admin(uuid).
--   * This script fails before any DDL when a prerequisite is missing.
--
-- WHAT THIS SCRIPT DOES (additive, single transaction, idempotent)
--   1. Adds updated_at / updated_by to public.transactions and a BEFORE
--      INSERT/UPDATE guard that bumps version and preserves household_id /
--      created_by (audit + optimistic lock).
--   2. Adds a NOT VALID amount-range constraint (new writes only) and a
--      partial index for live (not soft-deleted) transactions.
--   3. Replaces the two-step client writes with security-definer RPCs that run
--      in one transaction:
--        create_transaction_with_tags(...)
--        update_transaction_with_tags(... p_expected_version ...)
--        soft_delete_transaction(uuid)
--        restore_transaction(uuid)
--        import_transactions_atomic(household, transactions jsonb, links jsonb)
--        import_budget_atomic(household, plans jsonb, periods jsonb)
--   4. Validates type, amount (1..999,999,999 cents), note length (<=2000),
--      category household, tag household/archive/count, and the caller's
--      membership/permissions on the server side.
--
-- ROLLBACK (only before clients depend on it):
--   drop function if exists public.import_budget_atomic(uuid, jsonb, jsonb);
--   drop function if exists public.import_transactions_atomic(uuid, jsonb, jsonb);
--   drop function if exists public.restore_transaction(uuid);
--   drop function if exists public.soft_delete_transaction(uuid);
--   drop function if exists public.update_transaction_with_tags(uuid,bigint,text,bigint,uuid,timestamptz,date,text,uuid[]);
--   drop function if exists public.create_transaction_with_tags(uuid,text,bigint,uuid,timestamptz,date,text,uuid[]);
--   drop trigger if exists transactions_guard on public.transactions;
--   drop function if exists public.transactions_guard();
--   alter table public.transactions drop column if exists updated_by;
--   alter table public.transactions drop column if exists updated_at;
--   alter table public.transactions drop constraint if exists transactions_amount_cents_range;
--   drop index if exists public.transactions_household_live_date_idx;
--   (Data added by the new columns/triggers remains safe for older clients.)

begin;

-- ---------------------------------------------------------------------------
-- 0. Preflight
-- ---------------------------------------------------------------------------

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'table public.transactions');
  end if;
  if to_regclass('public.tags') is null then
    missing := array_append(missing, 'table public.tags');
  end if;
  if to_regclass('public.transaction_tags') is null then
    missing := array_append(missing, 'table public.transaction_tags');
  end if;
  if to_regclass('public.budget_plans') is null then
    missing := array_append(missing, 'table public.budget_plans');
  end if;
  if to_regclass('public.budget_periods') is null then
    missing := array_append(missing, 'table public.budget_periods');
  end if;
  if to_regclass('public.budget_instances') is null then
    missing := array_append(missing, 'table public.budget_instances');
  end if;
  if to_regprocedure('public.is_household_member(uuid)') is null then
    missing := array_append(missing, 'function public.is_household_member(uuid)');
  end if;
  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'function public.is_household_admin(uuid)');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'transactions'
      and column_name = 'version'
  ) then
    missing := array_append(missing, 'column transactions.version');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'transactions'
      and column_name = 'deleted_at'
  ) then
    missing := array_append(missing, 'column transactions.deleted_at');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0012 前置检查失败：缺少对象 %。请先完整执行 0001–0011 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Audit columns, constraints, indexes
-- ---------------------------------------------------------------------------

alter table public.transactions add column if not exists updated_at timestamptz not null default now();
alter table public.transactions add column if not exists updated_by uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.transactions'::regclass
      and conname = 'transactions_amount_cents_range'
  ) then
    -- NOT VALID keeps historical rows untouched while enforcing new writes.
    alter table public.transactions add constraint transactions_amount_cents_range
      check (amount_cents > 0 and amount_cents <= 999999999) not valid;
  end if;
end $$;

create index if not exists transactions_household_live_date_idx
  on public.transactions (household_id, occurred_on desc)
  where deleted_at is null;

-- ---------------------------------------------------------------------------
-- 2. Version / audit guard
-- ---------------------------------------------------------------------------

create or replace function public.transactions_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.version := coalesce(new.version, 1);
    if new.note is null then
      new.note := '';
    end if;
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.created_by);
    return new;
  end if;

  if new.household_id is distinct from old.household_id then
    raise exception '流水所属家庭不可修改';
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception '流水创建人不可修改';
  end if;
  new.version := coalesce(old.version, 1) + 1;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), old.updated_by);
  return new;
end;
$$;

drop trigger if exists transactions_guard on public.transactions;
create trigger transactions_guard
  before insert or update on public.transactions
  for each row execute function public.transactions_guard();

-- ---------------------------------------------------------------------------
-- 3. Shared validation helpers (internal use only)
-- ---------------------------------------------------------------------------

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
  if p_category_id is null or not exists (
    select 1 from public.categories c
    where c.id = p_category_id and c.household_id = p_household_id
  ) then
    raise exception '分类不存在或不属于当前家庭';
  end if;
  return v_note;
end;
$$;

create or replace function public._normalize_transaction_tags(
  p_household_id uuid,
  p_tag_ids uuid[],
  p_existing_transaction_id uuid default null
)
returns uuid[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seen uuid[] := '{}';
  v_tag uuid;
begin
  if p_tag_ids is null then
    return v_seen;
  end if;
  if array_length(p_tag_ids, 1) > 5 then
    raise exception '每笔流水最多添加 5 个标签';
  end if;

  foreach v_tag in array p_tag_ids loop
    if v_tag = any(v_seen) then
      continue;
    end if;
    if not exists (
      select 1 from public.tags t
      where t.id = v_tag
        and t.household_id = p_household_id
        and (
          t.archived_at is null
          or (
            p_existing_transaction_id is not null
            and exists (
              select 1 from public.transaction_tags tt
              where tt.transaction_id = p_existing_transaction_id
                and tt.tag_id = t.id
            )
          )
        )
    ) then
      raise exception '标签不存在、已归档或属于其他家庭';
    end if;
    v_seen := array_append(v_seen, v_tag);
  end loop;

  return v_seen;
end;
$$;

revoke all on function public._assert_valid_transaction_fields(uuid, text, bigint, uuid, timestamptz, date, text) from public, anon, authenticated;
revoke all on function public._normalize_transaction_tags(uuid, uuid[], uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Atomic transaction RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_transaction_with_tags(
  p_household_id uuid,
  p_type text,
  p_amount_cents bigint,
  p_category_id uuid,
  p_occurred_at timestamptz,
  p_occurred_on date,
  p_note text,
  p_tag_ids uuid[] default '{}'
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions%rowtype;
  v_note text;
  v_tags uuid[];
  v_tag uuid;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if not public.is_household_member(p_household_id) then
    raise exception '没有权限在此家庭记账' using errcode = '42501';
  end if;

  v_note := public._assert_valid_transaction_fields(
    p_household_id, p_type, p_amount_cents, p_category_id,
    p_occurred_at, p_occurred_on, p_note
  );
  v_tags := public._normalize_transaction_tags(p_household_id, p_tag_ids, null);

  insert into public.transactions
    (household_id, created_by, type, amount_cents, category_id,
     occurred_at, occurred_on, note, visibility)
  values
    (p_household_id, auth.uid(), p_type, p_amount_cents, p_category_id,
     p_occurred_at, p_occurred_on, v_note, 'household')
  returning * into v_tx;

  foreach v_tag in array v_tags loop
    insert into public.transaction_tags (transaction_id, tag_id)
    values (v_tx.id, v_tag);
  end loop;

  return v_tx;
end;
$$;

create or replace function public.update_transaction_with_tags(
  p_transaction_id uuid,
  p_expected_version bigint,
  p_type text,
  p_amount_cents bigint,
  p_category_id uuid,
  p_occurred_at timestamptz,
  p_occurred_on date,
  p_note text,
  p_tag_ids uuid[] default null
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions%rowtype;
  v_note text;
  v_tags uuid[];
  v_tag uuid;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_tx
  from public.transactions
  where id = p_transaction_id
  for update;

  if not found or v_tx.deleted_at is not null then
    raise exception '流水不存在或已删除' using errcode = 'P0002';
  end if;
  if not (
    public.is_household_admin(v_tx.household_id)
    or v_tx.created_by = auth.uid()
  ) then
    raise exception '没有权限修改这笔流水' using errcode = '42501';
  end if;
  if p_expected_version is not null and v_tx.version <> p_expected_version then
    raise exception '这笔流水已在其他设备被修改，请刷新后重试' using errcode = '40001';
  end if;

  v_note := public._assert_valid_transaction_fields(
    v_tx.household_id, p_type, p_amount_cents, p_category_id,
    p_occurred_at, p_occurred_on, p_note
  );

  -- p_tag_ids = null means "leave existing tag links untouched".
  if p_tag_ids is not null then
    v_tags := public._normalize_transaction_tags(
      v_tx.household_id, p_tag_ids, p_transaction_id
    );
  end if;

  update public.transactions
  set type = p_type,
      amount_cents = p_amount_cents,
      category_id = p_category_id,
      occurred_at = p_occurred_at,
      occurred_on = p_occurred_on,
      note = v_note
  where id = p_transaction_id
  returning * into v_tx;

  if p_tag_ids is not null then
    delete from public.transaction_tags where transaction_id = p_transaction_id;
    foreach v_tag in array v_tags loop
      insert into public.transaction_tags (transaction_id, tag_id)
      values (p_transaction_id, v_tag);
    end loop;
  end if;

  return v_tx;
end;
$$;

create or replace function public.soft_delete_transaction(p_transaction_id uuid)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_tx
  from public.transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception '流水不存在' using errcode = 'P0002';
  end if;
  if not (
    public.is_household_admin(v_tx.household_id)
    or v_tx.created_by = auth.uid()
  ) then
    raise exception '没有权限删除这笔流水' using errcode = '42501';
  end if;

  if v_tx.deleted_at is null then
    update public.transactions
    set deleted_at = now()
    where id = p_transaction_id
    returning * into v_tx;
  end if;

  return v_tx;
end;
$$;

create or replace function public.restore_transaction(p_transaction_id uuid)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_tx
  from public.transactions
  where id = p_transaction_id
  for update;

  if not found then
    raise exception '流水不存在' using errcode = 'P0002';
  end if;
  if not (
    public.is_household_admin(v_tx.household_id)
    or v_tx.created_by = auth.uid()
  ) then
    raise exception '没有权限恢复这笔流水' using errcode = '42501';
  end if;

  if v_tx.deleted_at is not null then
    update public.transactions
    set deleted_at = null
    where id = p_transaction_id
    returning * into v_tx;
  end if;

  return v_tx;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Atomic import RPCs
-- ---------------------------------------------------------------------------

create or replace function public.import_transactions_atomic(
  p_household_id uuid,
  p_transactions jsonb default '[]'::jsonb,
  p_tag_links jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_link jsonb;
  v_id uuid;
  v_tag_id uuid;
  v_note text;
  v_inserted uuid[] := '{}';
  v_links integer := 0;
  v_seen_links text[] := '{}';
  v_link_key text;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if not public.is_household_member(p_household_id) then
    raise exception '没有权限导入到此家庭' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_transactions, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_tag_links, '[]'::jsonb)) <> 'array' then
    raise exception '导入数据格式无效';
  end if;

  for v_item in
    select value from jsonb_array_elements(coalesce(p_transactions, '[]'::jsonb))
  loop
    if nullif(v_item->>'id', '') is null then
      raise exception '导入流水缺少 ID，导入已中止';
    end if;
    if coalesce(v_item->>'household_id', '') <> p_household_id::text then
      raise exception '导入流水的家庭不一致，导入已中止';
    end if;

    v_note := public._assert_valid_transaction_fields(
      p_household_id,
      v_item->>'type',
      (v_item->>'amount_cents')::bigint,
      nullif(v_item->>'category_id', '')::uuid,
      (v_item->>'occurred_at')::timestamptz,
      (v_item->>'occurred_on')::date,
      v_item->>'note'
    );

    v_id := null;
    insert into public.transactions
      (id, household_id, created_by, type, amount_cents, category_id,
       occurred_at, occurred_on, note, visibility, created_at)
    values
      ((v_item->>'id')::uuid, p_household_id, auth.uid(),
       v_item->>'type', (v_item->>'amount_cents')::bigint,
       nullif(v_item->>'category_id', '')::uuid,
       (v_item->>'occurred_at')::timestamptz,
       (v_item->>'occurred_on')::date,
       v_note, 'household',
       coalesce(nullif(v_item->>'created_at', '')::timestamptz, now()))
    on conflict (id) do nothing
    returning id into v_id;

    if v_id is not null then
      v_inserted := array_append(v_inserted, v_id);
    end if;
  end loop;

  for v_link in
    select value from jsonb_array_elements(coalesce(p_tag_links, '[]'::jsonb))
  loop
    v_id := nullif(v_link->>'transaction_id', '')::uuid;
    v_tag_id := nullif(v_link->>'tag_id', '')::uuid;
    -- Only links for rows inserted by THIS call are written. Existing rows
    -- (including soft-deleted ones) keep their tags untouched.
    if v_id is null or not (v_id = any(v_inserted)) then
      continue;
    end if;
    v_link_key := v_id::text || ':' || coalesce(v_tag_id::text, '');
    if v_link_key = any(v_seen_links) then
      continue;
    end if;
    v_seen_links := array_append(v_seen_links, v_link_key);

    if v_tag_id is null or not exists (
      select 1 from public.tags t
      where t.id = v_tag_id
        and t.household_id = p_household_id
        and t.archived_at is null
    ) then
      raise exception '导入流水引用了无效或已归档的标签，导入已中止';
    end if;

    insert into public.transaction_tags (transaction_id, tag_id)
    values (v_id, v_tag_id);
    v_links := v_links + 1;
  end loop;

  return jsonb_build_object(
    'inserted', coalesce(array_length(v_inserted, 1), 0),
    'tagLinks', v_links
  );
end;
$$;

create or replace function public.import_budget_atomic(
  p_household_id uuid,
  p_plans jsonb default '[]'::jsonb,
  p_periods jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan jsonb;
  v_period jsonb;
  v_budget jsonb;
  v_id uuid;
  v_period_id uuid;
  v_scope text;
  v_category_id uuid;
  v_amount bigint;
  v_source_plan_id uuid;
  v_plan_ids uuid[] := '{}';
  v_plans integer := 0;
  v_periods integer := 0;
  v_budgets integer := 0;
  v_kind text;
  v_start date;
  v_end date;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if not public.is_household_member(p_household_id) then
    raise exception '没有权限导入到此家庭' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_plans, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_periods, '[]'::jsonb)) <> 'array' then
    raise exception '导入数据格式无效';
  end if;

  if jsonb_array_length(coalesce(p_plans, '[]'::jsonb)) > 0
     or jsonb_array_length(coalesce(p_periods, '[]'::jsonb)) > 0 then
    if not public.is_household_admin(p_household_id) then
      raise exception '只有家庭所有者/管理员可以导入预算' using errcode = '42501';
    end if;
  end if;

  -- Validate every plan before any write.
  for v_plan in
    select value from jsonb_array_elements(coalesce(p_plans, '[]'::jsonb))
  loop
    if nullif(v_plan->>'id', '') is null then
      raise exception '导入预算计划缺少 ID';
    end if;
    if exists (
      select 1 from public.budget_plans p
      where p.id = (v_plan->>'id')::uuid
        and p.household_id <> p_household_id
    ) then
      raise exception '导入预算计划 ID 属于其他家庭';
    end if;
    v_scope := v_plan->>'scope';
    if v_scope is null or v_scope not in ('monthly_total', 'monthly_category', 'annual_total') then
      raise exception '导入预算范围无效';
    end if;
    v_category_id := nullif(v_plan->>'category_id', '')::uuid;
    if v_scope = 'monthly_category' then
      if v_category_id is null or not exists (
        select 1 from public.categories c
        where c.id = v_category_id and c.household_id = p_household_id
      ) then
        raise exception '导入预算分类无效';
      end if;
    elsif v_category_id is not null then
      raise exception '总预算不能绑定分类';
    end if;
    v_amount := (v_plan->>'amount_cents')::bigint;
    if v_amount is null or v_amount < 0 or v_amount > 999999999 then
      raise exception '导入预算金额无效';
    end if;
    if nullif(v_plan->>'effective_from', '') is null then
      raise exception '导入预算缺少生效日期';
    end if;
  end loop;

  -- Validate every period + budget before any write.
  for v_period in
    select value from jsonb_array_elements(coalesce(p_periods, '[]'::jsonb))
  loop
    v_kind := v_period->>'kind';
    if v_kind is null or v_kind not in ('monthly', 'annual') then
      raise exception '导入预算周期类型无效';
    end if;
    v_start := nullif(v_period->>'start_date', '')::date;
    v_end := nullif(v_period->>'end_date', '')::date;
    if v_start is null or v_end is null or v_end <= v_start then
      raise exception '导入预算周期日期无效';
    end if;
    if jsonb_typeof(coalesce(v_period->'budgets', '[]'::jsonb)) <> 'array' then
      raise exception '导入预算快照格式无效';
    end if;
    for v_budget in
      select value from jsonb_array_elements(coalesce(v_period->'budgets', '[]'::jsonb))
    loop
      v_scope := v_budget->>'scope';
      if v_scope is null or v_scope not in ('monthly_total', 'monthly_category', 'annual_total') then
        raise exception '导入预算快照范围无效';
      end if;
      v_category_id := nullif(v_budget->>'category_id', '')::uuid;
      if v_scope = 'monthly_category' then
        if v_category_id is null or not exists (
          select 1 from public.categories c
          where c.id = v_category_id and c.household_id = p_household_id
        ) then
          raise exception '导入预算快照分类无效';
        end if;
      elsif v_category_id is not null then
        raise exception '总预算快照不能绑定分类';
      end if;
      v_amount := (v_budget->>'amount_cents')::bigint;
      if v_amount is null or v_amount < 0 or v_amount > 999999999 then
        raise exception '导入预算快照金额无效';
      end if;
      v_source_plan_id := nullif(v_budget->>'source_plan_id', '')::uuid;
      if v_source_plan_id is not null and not exists (
        select 1 from public.budget_plans p
        where p.id = v_source_plan_id and p.household_id = p_household_id
      ) and not exists (
        select 1 from jsonb_array_elements(coalesce(p_plans, '[]'::jsonb)) x
        where x->>'id' = v_source_plan_id::text
      ) then
        raise exception '导入预算快照引用了不存在的预算计划';
      end if;
    end loop;
  end loop;

  -- Plans: deactivate existing active plans, then upsert atomically.
  if jsonb_array_length(coalesce(p_plans, '[]'::jsonb)) > 0 then
    update public.budget_plans
    set active = false
    where household_id = p_household_id and active = true;

    for v_plan in
      select value from jsonb_array_elements(coalesce(p_plans, '[]'::jsonb))
    loop
      v_id := null;
      insert into public.budget_plans
        (id, household_id, scope, category_id, amount_cents, effective_from, active, created_by)
      values
        ((v_plan->>'id')::uuid, p_household_id, v_plan->>'scope',
         nullif(v_plan->>'category_id', '')::uuid,
         (v_plan->>'amount_cents')::bigint,
         (v_plan->>'effective_from')::date,
         coalesce((v_plan->>'active')::boolean, true),
         auth.uid())
      on conflict (id) do update
        set scope = excluded.scope,
            category_id = excluded.category_id,
            amount_cents = excluded.amount_cents,
            effective_from = excluded.effective_from,
            active = excluded.active
        where public.budget_plans.household_id = p_household_id
      returning id into v_id;
      if v_id is null then
        raise exception '导入预算计划失败';
      end if;
      v_plan_ids := array_append(v_plan_ids, v_id);
      v_plans := v_plans + 1;
    end loop;
  end if;

  -- Periods + snapshots.
  for v_period in
    select value from jsonb_array_elements(coalesce(p_periods, '[]'::jsonb))
  loop
    v_kind := v_period->>'kind';
    v_start := (v_period->>'start_date')::date;
    v_end := (v_period->>'end_date')::date;

    v_period_id := null;
    select id into v_period_id
    from public.budget_periods
    where household_id = p_household_id
      and kind = v_kind
      and start_date = v_start
    for update;

    if v_period_id is not null then
      delete from public.budget_instances where period_id = v_period_id;
    else
      insert into public.budget_periods (household_id, kind, start_date, end_date)
      values (p_household_id, v_kind, v_start, v_end)
      returning id into v_period_id;
    end if;

    for v_budget in
      select value from jsonb_array_elements(coalesce(v_period->'budgets', '[]'::jsonb))
    loop
      insert into public.budget_instances
        (period_id, scope, category_id, amount_cents, source_plan_id)
      values
        (v_period_id, v_budget->>'scope',
         nullif(v_budget->>'category_id', '')::uuid,
         (v_budget->>'amount_cents')::bigint,
         nullif(v_budget->>'source_plan_id', '')::uuid);
      v_budgets := v_budgets + 1;
    end loop;

    v_periods := v_periods + 1;
  end loop;

  return jsonb_build_object(
    'plans', v_plans,
    'periods', v_periods,
    'budgets', v_budgets
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Privileges: authenticated callers only
-- ---------------------------------------------------------------------------

revoke all on function public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[]) from public, anon;
revoke all on function public.update_transaction_with_tags(uuid, bigint, text, bigint, uuid, timestamptz, date, text, uuid[]) from public, anon;
revoke all on function public.soft_delete_transaction(uuid) from public, anon;
revoke all on function public.restore_transaction(uuid) from public, anon;
revoke all on function public.import_transactions_atomic(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.import_budget_atomic(uuid, jsonb, jsonb) from public, anon;

grant execute on function public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[]) to authenticated;
grant execute on function public.update_transaction_with_tags(uuid, bigint, text, bigint, uuid, timestamptz, date, text, uuid[]) to authenticated;
grant execute on function public.soft_delete_transaction(uuid) to authenticated;
grant execute on function public.restore_transaction(uuid) to authenticated;
grant execute on function public.import_transactions_atomic(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.import_budget_atomic(uuid, jsonb, jsonb) to authenticated;

grant all on function public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[]) to service_role;
grant all on function public.update_transaction_with_tags(uuid, bigint, text, bigint, uuid, timestamptz, date, text, uuid[]) to service_role;
grant all on function public.soft_delete_transaction(uuid) to service_role;
grant all on function public.restore_transaction(uuid) to service_role;
grant all on function public.import_transactions_atomic(uuid, jsonb, jsonb) to service_role;
grant all on function public.import_budget_atomic(uuid, jsonb, jsonb) to service_role;

commit;
