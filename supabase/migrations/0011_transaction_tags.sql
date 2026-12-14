-- 0011_transaction_tags.sql
-- Household-shared transaction tags (a cross-cutting dimension independent of
-- the category tree).
--
-- PRECONDITIONS
--   * 0009_category_tree.sql and 0010_category_v2.sql have been applied:
--     public.categories exists with parent_id/display_name/color/sort_order/
--     archived_at/default_collapsed, public.is_household_admin(uuid) exists,
--     and public.seed_default_categories(uuid) exists.
--   * public.households / household_members / transactions / budget_plans /
--     budget_instances / budget_periods exist.
--   * This script fails before any DDL when a prerequisite is missing.
--
-- WHAT THIS SCRIPT DOES (additive, single transaction, idempotent)
--   1. Creates public.tags and public.transaction_tags.
--   2. Adds case-insensitive per-household tag name uniqueness (including
--      archived rows), tag sort/archive index, and transaction_tags(tag_id).
--   3. Enables RLS and creates policies:
--        tags: SELECT active household members; INSERT/UPDATE owner/admin;
--              no DELETE policy (archive instead).
--        transaction_tags: SELECT active household members of the transaction's
--              household; INSERT/DELETE only when the caller can edit the
--              transaction (owner/admin OR transactions.created_by = auth.uid()).
--   4. Installs security-definer guard triggers (search_path = public) that
--      enforce shape/permissions/immutability, tag archive state, same-household
--      attachment, and the 5-tags-per-transaction limit under a transaction row
--      lock.
--   5. Adds tags and transaction_tags to supabase_realtime (0004 pattern) and
--      sets replica identity full for both tables.
--
-- THIS SCRIPT DOES NOT WRITE transactions / budget_plans / budget_instances /
-- budget_periods. It only reads existing schema metadata in the preflight; all
-- financial tables are untouched (fingerprints below must be identical before
-- and after).
--
-- PREFLIGHT REFERENCE QUERIES (read-only; run before applying)
--   select to_regclass('public.categories') as categories,
--          to_regclass('public.transactions') as transactions,
--          to_regclass('public.household_members') as household_members,
--          to_regprocedure('public.is_household_admin(uuid)') as is_admin_fn,
--          to_regprocedure('public.seed_default_categories(uuid)') as seed_fn;
--
--   select column_name, data_type, is_nullable
--   from information_schema.columns
--   where table_schema = 'public'
--     and table_name = 'categories'
--     and column_name in ('parent_id', 'display_name', 'color', 'sort_order',
--                         'archived_at', 'default_collapsed')
--   order by column_name;
--
-- PRE/POST FINGERPRINTS (run before and after; values must be identical)
--   select count(*) as rows,
--          coalesce(sum(amount_cents), 0) as amount_sum,
--          count(category_id) as with_category,
--          md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
--                         ',' order by id)) as fingerprint
--   from public.transactions
--   where household_id = '<HOUSEHOLD_ID>';
--
--   select count(*) as rows,
--          coalesce(sum(amount_cents), 0) as amount_sum,
--          count(category_id) as with_category,
--          md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
--                         ',' order by id)) as fingerprint
--   from public.budget_plans
--   where household_id = '<HOUSEHOLD_ID>';
--
--   select count(*) as rows,
--          coalesce(sum(amount_cents), 0) as amount_sum,
--          count(category_id) as with_category,
--          md5(string_agg(bi.id::text || ':' || coalesce(bi.category_id::text, '-'),
--                         ',' order by bi.id)) as fingerprint
--   from public.budget_instances bi
--   join public.budget_periods bp on bp.id = bi.period_id
--   where bp.household_id = '<HOUSEHOLD_ID>';
--
-- EXPECTED STATE AFTER APPLY
--   * public.tags columns:
--       id uuid pk default gen_random_uuid(),
--       household_id uuid not null -> households(id) on delete cascade,
--       name text not null (1..20 chars trimmed, no control chars / ';'),
--       emoji text not null default '🏷️' (1..16 chars trimmed),
--       color text not null default '#D9D9CC' matching '^#[0-9A-Fa-f]{6}$',
--       sort_order integer not null default 0,
--       archived_at timestamptz, created_by uuid,
--       created_at/updated_at timestamptz not null default now().
--     Indexes: tags_household_name_ci_idx on
--       (household_id, lower(btrim(name))) UNIQUE (archived included),
--       tags_household_archive_sort_idx on (household_id, archived_at, sort_order).
--   * public.transaction_tags columns:
--       transaction_id uuid not null -> transactions(id) on delete cascade,
--       tag_id uuid not null -> tags(id) on delete restrict,
--       created_at timestamptz not null default now(),
--       primary key (transaction_id, tag_id),
--       index transaction_tags_tag_idx on (tag_id).
--   * RLS enabled on both tables, policies listed above, no tag DELETE policy.
--   * Triggers tags_guard and transaction_tags_guard installed.
--   * Both tables in supabase_realtime with replica identity full.
--   * New tables are empty on first apply; re-running changes no rows.
--
-- RECOVERY
--   This migration is additive and never touches financial rows. To revert,
--   drop transaction_tags, tags, the two guard functions and triggers after
--   confirming no dependent client is deployed; restoring the pre-apply backup
--   is the safest full rollback. If a preflight or constraint fails, the
--   transaction rolls back and no partial objects remain.

begin;

-- ---------------------------------------------------------------------------
-- 1. Preflight: verify 0009/0010 schema and dependencies before any DDL.
-- ---------------------------------------------------------------------------

do $$
declare
  missing text[] := array[]::text[];
begin
  if to_regclass('public.households') is null then
    missing := array_append(missing, 'public.households');
  end if;
  if to_regclass('public.household_members') is null then
    missing := array_append(missing, 'public.household_members');
  end if;
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'public.transactions');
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

  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories (0009)');
  else
    if not exists (
      select 1 from pg_attribute
      where attrelid = 'public.categories'::regclass
        and attname = 'parent_id' and not attisdropped
    ) then
      missing := array_append(missing, 'categories.parent_id (0009)');
    end if;
    if not exists (
      select 1 from pg_attribute
      where attrelid = 'public.categories'::regclass
        and attname = 'display_name' and not attisdropped
    ) then
      missing := array_append(missing, 'categories.display_name (0009)');
    end if;
    if not exists (
      select 1 from pg_attribute
      where attrelid = 'public.categories'::regclass
        and attname = 'color' and not attisdropped
    ) then
      missing := array_append(missing, 'categories.color (0009)');
    end if;
    if not exists (
      select 1 from pg_attribute
      where attrelid = 'public.categories'::regclass
        and attname = 'sort_order' and not attisdropped
    ) then
      missing := array_append(missing, 'categories.sort_order (0009)');
    end if;
    if not exists (
      select 1 from pg_attribute
      where attrelid = 'public.categories'::regclass
        and attname = 'default_collapsed' and not attisdropped
    ) then
      missing := array_append(missing, 'categories.default_collapsed (0010)');
    end if;
    if not exists (
      select 1 from pg_attribute
      where attrelid = 'public.categories'::regclass
        and attname = 'archived_at' and not attisdropped
    ) then
      missing := array_append(missing, 'categories.archived_at (0009)');
    end if;
  end if;

  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'public.is_household_admin(uuid)');
  end if;
  if to_regprocedure('public.seed_default_categories(uuid)') is null then
    missing := array_append(missing, 'public.seed_default_categories(uuid)');
  end if;

  if array_length(missing, 1) is not null then
    raise exception '0011 前置检查失败：缺少 0009/0010 结构或依赖 %。请先完整执行 0009/0010 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  emoji text not null default '🏷️',
  color text not null default '#D9D9CC',
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tags_color_format check (color ~ '^#[0-9A-Fa-f]{6}$'),
  constraint tags_name_length check (char_length(btrim(name)) between 1 and 20),
  constraint tags_name_chars check (
    name !~ '[[:cntrl:]]' and position(';' in name) = 0
  ),
  constraint tags_emoji_shape check (
    char_length(btrim(emoji)) between 1 and 16
    and emoji !~ '[[:cntrl:]]'
  )
);

-- Idempotent constraint backfill for partially-created tables.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tags'::regclass and conname = 'tags_color_format'
  ) then
    alter table public.tags add constraint tags_color_format
      check (color ~ '^#[0-9A-Fa-f]{6}$');
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tags'::regclass and conname = 'tags_name_length'
  ) then
    alter table public.tags add constraint tags_name_length
      check (char_length(btrim(name)) between 1 and 20);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tags'::regclass and conname = 'tags_name_chars'
  ) then
    alter table public.tags add constraint tags_name_chars
      check (name !~ '[[:cntrl:]]' and position(';' in name) = 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tags'::regclass and conname = 'tags_emoji_shape'
  ) then
    alter table public.tags add constraint tags_emoji_shape
      check (
        char_length(btrim(emoji)) between 1 and 16
        and emoji !~ '[[:cntrl:]]'
      );
  end if;
end $$;

create table if not exists public.transaction_tags (
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (transaction_id, tag_id)
);

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------

create unique index if not exists tags_household_name_ci_idx
  on public.tags (household_id, lower(btrim(name)));

create index if not exists tags_household_archive_sort_idx
  on public.tags (household_id, archived_at, sort_order);

create index if not exists transaction_tags_tag_idx
  on public.transaction_tags (tag_id);

-- ---------------------------------------------------------------------------
-- 4. RLS policies (tags + transaction_tags only)
-- ---------------------------------------------------------------------------

alter table public.tags enable row level security;
alter table public.transaction_tags enable row level security;

drop policy if exists "tags read household" on public.tags;
create policy "tags read household" on public.tags
  for select using (
    exists (
      select 1
      from public.household_members hm
      where hm.household_id = tags.household_id
        and hm.user_id = auth.uid()
        and hm.status = 'active'
    )
  );

drop policy if exists "tags insert admin" on public.tags;
create policy "tags insert admin" on public.tags
  for insert with check (public.is_household_admin(household_id));

drop policy if exists "tags update admin" on public.tags;
create policy "tags update admin" on public.tags
  for update using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

-- No DELETE policy on tags: clients archive instead. The guard trigger below
-- also rejects client deletes.

drop policy if exists "transaction_tags read household" on public.transaction_tags;
create policy "transaction_tags read household" on public.transaction_tags
  for select using (
    exists (
      select 1
      from public.transactions t
      join public.household_members hm
        on hm.household_id = t.household_id
      where t.id = transaction_tags.transaction_id
        and hm.user_id = auth.uid()
        and hm.status = 'active'
    )
  );

drop policy if exists "transaction_tags insert editor" on public.transaction_tags;
create policy "transaction_tags insert editor" on public.transaction_tags
  for insert with check (
    exists (
      select 1
      from public.transactions t
      where t.id = transaction_tags.transaction_id
        and (
          public.is_household_admin(t.household_id)
          or t.created_by = auth.uid()
        )
    )
  );

drop policy if exists "transaction_tags delete editor" on public.transaction_tags;
create policy "transaction_tags delete editor" on public.transaction_tags
  for delete using (
    exists (
      select 1
      from public.transactions t
      where t.id = transaction_tags.transaction_id
        and (
          public.is_household_admin(t.household_id)
          or t.created_by = auth.uid()
        )
    )
  );

-- Table privileges for the Supabase API roles. RLS still gates every row.
grant select, insert, update on public.tags to authenticated;
grant select, insert, delete on public.transaction_tags to authenticated;
grant all on public.tags to service_role;
grant all on public.transaction_tags to service_role;

-- ---------------------------------------------------------------------------
-- 5. Guard triggers
-- ---------------------------------------------------------------------------

create or replace function public.tags_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      raise exception '标签不能删除，请使用归档';
    end if;
    return old;
  end if;

  -- Normalize and enforce shape for every writer (client and service).
  new.name := btrim(new.name);
  new.emoji := btrim(new.emoji);

  if new.name is null
     or char_length(new.name) < 1
     or char_length(new.name) > 20
  then
    raise exception '标签名称长度必须在 1-20 个字符之间';
  end if;
  if new.name ~ '[[:cntrl:]]' or position(';' in new.name) > 0 then
    raise exception '标签名称不能包含控制字符或分号';
  end if;
  if new.emoji is null
     or char_length(new.emoji) < 1
     or char_length(new.emoji) > 16
     or new.emoji ~ '[[:cntrl:]]'
  then
    raise exception '标签图标格式无效';
  end if;
  if new.color is null or new.color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception '标签颜色必须是 #RRGGBB 格式';
  end if;

  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id then
      raise exception '标签所属家庭不可修改';
    end if;
    new.updated_at := now();
  end if;

  -- Migration/service writes have no end-user JWT.
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_household_admin(new.household_id) then
    raise exception '只有家庭所有者/管理员可以管理标签';
  end if;

  -- Client writes must not spoof creator metadata. On insert the creator is
  -- always the authenticated caller; on update the original creator is kept.
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  elsif tg_op = 'UPDATE' then
    new.created_by := old.created_by;
  end if;

  return new;
end;
$$;

drop trigger if exists tags_guard on public.tags;
create trigger tags_guard
  before insert or update or delete on public.tags
  for each row execute function public.tags_guard();

create or replace function public.transaction_tags_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  tx public.transactions%rowtype;
  tag public.tags%rowtype;
  existing_count integer;
begin
  if tg_op = 'UPDATE' then
    raise exception '流水标签关联不能直接更新，请删除后重新添加';
  end if;

  if tg_op = 'DELETE' then
    if auth.uid() is null then
      return old;
    end if;

    select * into tx
    from public.transactions
    where id = old.transaction_id;
    if not found then
      -- The parent transaction is already gone: this DELETE is the FK
      -- ON DELETE CASCADE from deleting the transaction itself. Allow it,
      -- otherwise every tagged transaction delete would abort.
      return old;
    end if;
    if not (
      public.is_household_admin(tx.household_id)
      or tx.created_by = auth.uid()
    ) then
      raise exception '没有权限修改这笔流水的标签';
    end if;
    return old;
  end if;

  -- INSERT: lock the transaction row so concurrent tag inserts serialize on
  -- the 5-tag limit. This also validates that the transaction exists.
  select * into tx
  from public.transactions
  where id = new.transaction_id
  for update;
  if not found then
    raise exception '流水不存在';
  end if;

  if auth.uid() is not null and not (
    public.is_household_admin(tx.household_id)
    or tx.created_by = auth.uid()
  ) then
    raise exception '没有权限修改这笔流水的标签';
  end if;

  select * into tag
  from public.tags
  where id = new.tag_id;
  if not found then
    raise exception '标签不存在';
  end if;

  if tag.household_id <> tx.household_id then
    raise exception '标签属于其他家庭';
  end if;
  if tag.archived_at is not null then
    raise exception '该标签已归档，不能用于新记录';
  end if;

  if exists (
    select 1 from public.transaction_tags
    where transaction_id = new.transaction_id
      and tag_id = new.tag_id
  ) then
    raise exception '该流水已添加此标签';
  end if;

  select count(*) into existing_count
  from public.transaction_tags
  where transaction_id = new.transaction_id;

  if existing_count >= 5 then
    raise exception '每笔流水最多添加 5 个标签';
  end if;

  return new;
end;
$$;

drop trigger if exists transaction_tags_guard on public.transaction_tags;
create trigger transaction_tags_guard
  before insert or update or delete on public.transaction_tags
  for each row execute function public.transaction_tags_guard();

-- ---------------------------------------------------------------------------
-- 6. Realtime (follows the 0004 pattern)
-- ---------------------------------------------------------------------------

alter table public.tags replica identity full;
alter table public.transaction_tags replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tags'
  ) then
    execute 'alter publication supabase_realtime add table public.tags';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'transaction_tags'
  ) then
    execute 'alter publication supabase_realtime add table public.transaction_tags';
  end if;
end $$;

commit;
