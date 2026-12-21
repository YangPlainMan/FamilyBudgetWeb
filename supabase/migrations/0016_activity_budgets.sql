-- 0016_activity_budgets.sql
-- Activity / event envelopes (independent budget mode, linked to a tag).
--
-- Activities model one-off events such as 2027 春节回家 or a trip. An activity
-- binds a tag (existing tags table) to a date range and budget. Spending linked
-- to the activity is summed by get_activity_summaries(); clients exclude
-- independent activity transactions from daily monthly/category budgets while
-- keeping them in actual spending stats/list.
--
-- PRECONDITIONS: 0001–0015 applied (tags, transactions, is_household_member).
-- Single transaction, idempotent.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.households') is null then
    missing := array_append(missing, 'public.households');
  end if;
  if to_regclass('public.tags') is null then
    missing := array_append(missing, 'public.tags');
  end if;
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'public.transactions');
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
  if array_length(missing, 1) is not null then
    raise exception '0016 前置检查失败：缺少对象 %。请先执行 0001–0015。',
      array_to_string(missing, ', ');
  end if;
end $$;

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  budget_cents bigint not null check (budget_cents > 0 and budget_cents <= 999999999),
  tag_id uuid not null references public.tags(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  include_in_daily_budget boolean not null default false,
  archived_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activities_name_length check (char_length(btrim(name)) between 1 and 40),
  constraint activities_dates check (end_date >= start_date)
);

create unique index if not exists activities_active_tag_idx
  on public.activities (household_id, tag_id)
  where archived_at is null;

create index if not exists activities_household_idx
  on public.activities (household_id, archived_at);

create or replace function public.activities_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.name := btrim(coalesce(new.name, ''));
  if char_length(new.name) < 1 or char_length(new.name) > 40 then
    raise exception '活动名称长度必须在 1-40 个字符之间';
  end if;
  if new.budget_cents is null or new.budget_cents < 1 or new.budget_cents > 999999999 then
    raise exception '活动预算必须在 0.01 到 9,999,999.99 之间';
  end if;
  if new.start_date is null or new.end_date is null or new.end_date < new.start_date then
    raise exception '活动结束日期不能早于开始日期';
  end if;
  if not exists (
    select 1 from public.tags t
    where t.id = new.tag_id and t.household_id = new.household_id
  ) then
    raise exception '关联标签不存在或不属于当前家庭';
  end if;

  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id then
      raise exception '活动所属家庭不可修改';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception '活动创建人不可修改';
    end if;
    new.updated_at := now();
  end if;

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
    end if;
    if not public.is_household_member(new.household_id) then
      raise exception '只有家庭成员可以管理活动预算' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists activities_guard on public.activities;
create trigger activities_guard
  before insert or update on public.activities
  for each row execute function public.activities_guard();

alter table public.activities enable row level security;

drop policy if exists "activities read household" on public.activities;
create policy "activities read household" on public.activities
  for select using (public.is_household_member(household_id));

drop policy if exists "activities insert member" on public.activities;
create policy "activities insert member" on public.activities
  for insert with check (
    public.is_household_member(household_id)
    and created_by = auth.uid()
  );

drop policy if exists "activities update editor" on public.activities;
create policy "activities update editor" on public.activities
  for update using (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  )
  with check (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  );

drop policy if exists "activities delete editor" on public.activities;
create policy "activities delete editor" on public.activities
  for delete using (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  );

grant select on public.activities to anon, authenticated;
grant select, insert, update, delete on public.activities to authenticated;
revoke insert, update, delete on public.activities from anon;

create or replace function public.get_activity_summaries(p_household uuid)
returns table (activity_id uuid, spent_cents bigint)
language sql
stable
security definer
set search_path = public
as $$
  select a.id as activity_id,
         coalesce(
           sum(
             case
               when t.type = 'expense' then t.amount_cents
               when t.type = 'refund' then -t.amount_cents
               else 0
             end
           ),
           0
         )::bigint as spent_cents
  from public.activities a
  left join public.transaction_tags tt on tt.tag_id = a.tag_id
  left join public.transactions t
    on t.id = tt.transaction_id
   and t.household_id = a.household_id
   and t.deleted_at is null
   and t.occurred_on >= a.start_date
   and t.occurred_on <= a.end_date
   and t.type in ('expense', 'refund')
  where a.household_id = p_household
    and public.is_household_member(p_household)
  group by a.id
$$;

revoke all on function public.get_activity_summaries(uuid) from public, anon;
grant execute on function public.get_activity_summaries(uuid) to authenticated;
grant all on function public.get_activity_summaries(uuid) to service_role;

alter table public.activities replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'activities'
  ) then
    execute 'alter publication supabase_realtime add table public.activities';
  end if;
end $$;

commit;
