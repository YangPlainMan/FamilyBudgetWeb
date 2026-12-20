-- 0014_offline_recurring_push.sql
-- Offline outbox idempotency, recurring transactions, and Web Push subscriptions.
--
-- PRECONDITIONS
--   * 0001–0013 applied (transactions with version/deleted_at, categories,
--     tags, household membership helpers, create_transaction_with_tags).
--
-- WHAT THIS SCRIPT DOES (additive, single transaction, idempotent)
--   1. Replaces create_transaction_with_tags with an optional p_id uuid so an
--      offline-created transaction can be retried idempotently.
--   2. Creates recurring_rules + recurring_occurrences and the security-definer
--      RPCs materialize_recurring_occurrence / skip_recurring_occurrence.
--   3. Creates push_subscriptions for Web Push budget reminders.
--
-- ROLLBACK (only before clients depend on it):
--   drop table if exists public.push_subscriptions;
--   drop function if exists public.skip_recurring_occurrence(uuid, date);
--   drop function if exists public.materialize_recurring_occurrence(uuid, date);
--   drop table if exists public.recurring_occurrences;
--   drop table if exists public.recurring_rules;
--   drop function if exists public.recurring_rules_guard();
--   drop function if exists public.push_subscriptions_guard();
--   -- restore the 0012 create_transaction_with_tags signature from 0012 file.

begin;

-- ---------------------------------------------------------------------------
-- 0. Preflight
-- ---------------------------------------------------------------------------

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'public.transactions');
  end if;
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if to_regclass('public.tags') is null then
    missing := array_append(missing, 'public.tags');
  end if;
  if to_regclass('public.transaction_tags') is null then
    missing := array_append(missing, 'public.transaction_tags');
  end if;
  if to_regprocedure('public.is_household_member(uuid)') is null then
    missing := array_append(missing, 'public.is_household_member(uuid)');
  end if;
  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'public.is_household_admin(uuid)');
  end if;
  if to_regprocedure('public._assert_valid_transaction_fields(uuid,text,bigint,uuid,timestamptz,date,text)') is null then
    missing := array_append(missing, 'public._assert_valid_transaction_fields(...)');
  end if;
  if to_regprocedure('public._normalize_transaction_tags(uuid,uuid[],uuid)') is null then
    missing := array_append(missing, 'public._normalize_transaction_tags(...)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0014 前置检查失败：缺少对象 %。请先完整执行 0001–0013 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Idempotent create_transaction_with_tags (optional p_id)
-- ---------------------------------------------------------------------------

drop function if exists public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[]);

create or replace function public.create_transaction_with_tags(
  p_household_id uuid,
  p_type text,
  p_amount_cents bigint,
  p_category_id uuid,
  p_occurred_at timestamptz,
  p_occurred_on date,
  p_note text,
  p_tag_ids uuid[] default '{}',
  p_id uuid default null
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

  -- Idempotent offline retry: same client id already stored for this user.
  if p_id is not null then
    select * into v_tx from public.transactions where id = p_id;
    if found then
      if v_tx.household_id = p_household_id and v_tx.created_by = auth.uid() then
        return v_tx;
      end if;
      raise exception '流水 ID 已被占用' using errcode = '23505';
    end if;
  end if;

  insert into public.transactions
    (id, household_id, created_by, type, amount_cents, category_id,
     occurred_at, occurred_on, note, visibility)
  values
    (coalesce(p_id, gen_random_uuid()), p_household_id, auth.uid(), p_type,
     p_amount_cents, p_category_id, p_occurred_at, p_occurred_on, v_note,
     'household')
  returning * into v_tx;

  foreach v_tag in array v_tags loop
    insert into public.transaction_tags (transaction_id, tag_id)
    values (v_tx.id, v_tag);
  end loop;

  return v_tx;
end;
$$;

revoke all on function public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[], uuid) from public, anon;
grant execute on function public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[], uuid) to authenticated;
grant all on function public.create_transaction_with_tags(uuid, text, bigint, uuid, timestamptz, date, text, uuid[], uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Recurring transactions
-- ---------------------------------------------------------------------------

create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  name text not null,
  kind text not null check (kind in ('expense', 'income')),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 999999999),
  category_id uuid not null references public.categories(id) on delete restrict,
  note text not null default '',
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  day_of_month integer check (day_of_month between 1 and 31),
  weekday integer check (weekday between 0 and 6),
  month integer check (month between 1 and 12),
  start_date date not null,
  end_date date,
  auto_generate boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_rules_name_length check (char_length(btrim(name)) between 1 and 40),
  constraint recurring_rules_note_length check (char_length(note) <= 2000),
  constraint recurring_rules_frequency_fields check (
    (frequency = 'daily' and day_of_month is null and weekday is null and month is null) or
    (frequency = 'weekly' and weekday is not null and day_of_month is null and month is null) or
    (frequency = 'monthly' and day_of_month is not null and weekday is null and month is null) or
    (frequency = 'yearly' and month is not null and day_of_month is not null and weekday is null)
  ),
  constraint recurring_rules_dates check (end_date is null or end_date >= start_date)
);

create index if not exists recurring_rules_household_idx
  on public.recurring_rules (household_id, active);

create table if not exists public.recurring_occurrences (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.recurring_rules(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  occurrence_date date not null,
  status text not null check (status in ('generated', 'skipped')),
  transaction_id uuid references public.transactions(id) on delete set null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (rule_id, occurrence_date)
);

create index if not exists recurring_occurrences_household_date_idx
  on public.recurring_occurrences (household_id, occurrence_date desc);

create or replace function public.recurring_rules_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.name := btrim(coalesce(new.name, ''));
  new.note := coalesce(new.note, '');

  if char_length(new.name) < 1 or char_length(new.name) > 40 then
    raise exception '周期规则名称长度必须在 1-40 个字符之间';
  end if;
  if not exists (
    select 1 from public.categories c
    where c.id = new.category_id
      and c.household_id = new.household_id
      and c.kind::text = new.kind
  ) then
    raise exception '分类不存在、不属于当前家庭或收支类型不一致';
  end if;

  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id then
      raise exception '周期规则所属家庭不可修改';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception '周期规则创建人不可修改';
    end if;
    new.updated_at := now();
  end if;

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
    end if;
    if not public.is_household_member(new.household_id) then
      raise exception '只有家庭成员可以管理周期规则' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists recurring_rules_guard on public.recurring_rules;
create trigger recurring_rules_guard
  before insert or update on public.recurring_rules
  for each row execute function public.recurring_rules_guard();

alter table public.recurring_rules enable row level security;

drop policy if exists "recurring rules read household" on public.recurring_rules;
create policy "recurring rules read household" on public.recurring_rules
  for select using (public.is_household_member(household_id));

drop policy if exists "recurring rules insert member" on public.recurring_rules;
create policy "recurring rules insert member" on public.recurring_rules
  for insert with check (
    public.is_household_member(household_id)
    and created_by = auth.uid()
  );

drop policy if exists "recurring rules update editor" on public.recurring_rules;
create policy "recurring rules update editor" on public.recurring_rules
  for update using (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  );

drop policy if exists "recurring rules delete editor" on public.recurring_rules;
create policy "recurring rules delete editor" on public.recurring_rules
  for delete using (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  );

alter table public.recurring_occurrences enable row level security;

drop policy if exists "recurring occurrences read household" on public.recurring_occurrences;
create policy "recurring occurrences read household" on public.recurring_occurrences
  for select using (public.is_household_member(household_id));

-- No INSERT/UPDATE/DELETE policies on recurring_occurrences: only the RPCs
-- below (security definer) write occurrences, which keeps occurrence
-- generation idempotent.

grant select on public.recurring_rules to anon, authenticated;
grant select, insert, update, delete on public.recurring_rules to authenticated;
revoke insert, update, delete on public.recurring_rules from anon;
grant select on public.recurring_occurrences to anon, authenticated;
revoke insert, update, delete on public.recurring_occurrences from anon, authenticated;

create or replace function public.materialize_recurring_occurrence(
  p_rule_id uuid,
  p_occurrence_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rule public.recurring_rules%rowtype;
  v_existing public.recurring_occurrences%rowtype;
  v_tx public.transactions%rowtype;
  v_occ public.recurring_occurrences%rowtype;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_rule
  from public.recurring_rules
  where id = p_rule_id
  for update;

  if not found then
    raise exception '周期规则不存在' using errcode = 'P0002';
  end if;
  if not public.is_household_member(v_rule.household_id) then
    raise exception '没有权限操作此周期规则' using errcode = '42501';
  end if;
  if not v_rule.active then
    raise exception '周期规则已暂停';
  end if;
  if p_occurrence_date is null
     or p_occurrence_date < v_rule.start_date
     or (v_rule.end_date is not null and p_occurrence_date > v_rule.end_date) then
    raise exception '日期不在周期规则范围内';
  end if;

  select * into v_existing
  from public.recurring_occurrences
  where rule_id = p_rule_id and occurrence_date = p_occurrence_date;

  if found then
    return jsonb_build_object(
      'occurrenceId', v_existing.id,
      'status', v_existing.status,
      'transactionId', v_existing.transaction_id,
      'created', false
    );
  end if;

  insert into public.transactions
    (household_id, created_by, type, amount_cents, category_id,
     occurred_at, occurred_on, note, visibility)
  values
    (v_rule.household_id, v_rule.created_by, v_rule.kind, v_rule.amount_cents,
     v_rule.category_id,
     (p_occurrence_date::timestamp + time '12:00') at time zone 'UTC',
     p_occurrence_date, v_rule.note, 'household')
  returning * into v_tx;

  insert into public.recurring_occurrences
    (rule_id, household_id, occurrence_date, status, transaction_id, created_by)
  values
    (v_rule.id, v_rule.household_id, p_occurrence_date, 'generated', v_tx.id, auth.uid())
  returning * into v_occ;

  return jsonb_build_object(
    'occurrenceId', v_occ.id,
    'status', v_occ.status,
    'transactionId', v_occ.transaction_id,
    'created', true
  );
end;
$$;

create or replace function public.skip_recurring_occurrence(
  p_rule_id uuid,
  p_occurrence_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rule public.recurring_rules%rowtype;
  v_existing public.recurring_occurrences%rowtype;
  v_occ public.recurring_occurrences%rowtype;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_rule
  from public.recurring_rules
  where id = p_rule_id
  for update;

  if not found then
    raise exception '周期规则不存在' using errcode = 'P0002';
  end if;
  if not public.is_household_member(v_rule.household_id) then
    raise exception '没有权限操作此周期规则' using errcode = '42501';
  end if;
  if p_occurrence_date is null or p_occurrence_date < v_rule.start_date then
    raise exception '日期不在周期规则范围内';
  end if;

  select * into v_existing
  from public.recurring_occurrences
  where rule_id = p_rule_id and occurrence_date = p_occurrence_date;

  if found then
    return jsonb_build_object(
      'occurrenceId', v_existing.id,
      'status', v_existing.status,
      'transactionId', v_existing.transaction_id,
      'created', false
    );
  end if;

  insert into public.recurring_occurrences
    (rule_id, household_id, occurrence_date, status, created_by)
  values
    (v_rule.id, v_rule.household_id, p_occurrence_date, 'skipped', auth.uid())
  returning * into v_occ;

  return jsonb_build_object(
    'occurrenceId', v_occ.id,
    'status', v_occ.status,
    'transactionId', null,
    'created', true
  );
end;
$$;

revoke all on function public.materialize_recurring_occurrence(uuid, date) from public, anon;
revoke all on function public.skip_recurring_occurrence(uuid, date) from public, anon;
grant execute on function public.materialize_recurring_occurrence(uuid, date) to authenticated;
grant execute on function public.skip_recurring_occurrence(uuid, date) to authenticated;
grant all on function public.materialize_recurring_occurrence(uuid, date) to service_role;
grant all on function public.skip_recurring_occurrence(uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Web Push subscriptions
-- ---------------------------------------------------------------------------

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_len check (char_length(endpoint) between 10 and 2000),
  constraint push_subscriptions_keys_len check (
    char_length(p256dh) between 10 and 200 and char_length(auth) between 4 and 200
  )
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

create or replace function public.push_subscriptions_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception '订阅所属用户不可修改';
    end if;
    new.updated_at := now();
  end if;
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.user_id := auth.uid();
    end if;
    if not public.is_household_member(new.household_id) then
      raise exception '只有家庭成员可以订阅提醒' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists push_subscriptions_guard on public.push_subscriptions;
create trigger push_subscriptions_guard
  before insert or update on public.push_subscriptions
  for each row execute function public.push_subscriptions_guard();

alter table public.push_subscriptions enable row level security;

drop policy if exists "push subscriptions own rows" on public.push_subscriptions;
create policy "push subscriptions own rows" on public.push_subscriptions
  for select using (user_id = auth.uid());

drop policy if exists "push subscriptions insert own" on public.push_subscriptions;
create policy "push subscriptions insert own" on public.push_subscriptions
  for insert with check (
    user_id = auth.uid()
    and public.is_household_member(household_id)
  );

drop policy if exists "push subscriptions update own" on public.push_subscriptions;
create policy "push subscriptions update own" on public.push_subscriptions
  for update using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_household_member(household_id));

drop policy if exists "push subscriptions delete own" on public.push_subscriptions;
create policy "push subscriptions delete own" on public.push_subscriptions
  for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;
revoke all on public.push_subscriptions from anon;

commit;
