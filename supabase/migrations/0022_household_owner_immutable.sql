-- 0022_household_owner_immutable.sql
-- Prevent privilege escalation through households.owner_id.
--
-- 0001's "households update admin" policy only had USING, so any household
-- admin could run UPDATE households SET owner_id = auth.uid() and seize
-- ownership (and delete rights via "households delete owner").
--
-- The app has no owner-transfer feature (renameHousehold / saveBudget only
-- update name and cycle settings), so owner_id is immutable for every writer.
-- The policy also gets an explicit WITH CHECK, and a BEFORE UPDATE trigger
-- rejects any owner_id change with SQLSTATE 42501.
--
-- PRECONDITIONS: 0001–0021 applied.
-- Idempotent; single transaction.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.households') is null then
    missing := array_append(missing, 'public.households');
  end if;
  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'public.is_household_admin(uuid)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0022 前置检查失败：缺少对象 %。请先执行 0001–0021。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public.households_owner_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception '家庭所有者不可变更' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists households_owner_guard on public.households;
create trigger households_owner_guard
  before update on public.households
  for each row execute function public.households_owner_guard();

drop policy if exists "households update admin" on public.households;
create policy "households update admin" on public.households
  for update using (public.is_household_admin(id))
  with check (public.is_household_admin(id));

commit;
