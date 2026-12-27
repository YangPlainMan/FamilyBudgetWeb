-- 0021_membership_insert_hardening.sql
-- Close the self-service membership escalation in 0001.
--
-- 0001's "members insert self invitation" policy allowed ANY authenticated
-- user to insert themselves into ANY household with role = 'owner' or
-- 'admin' and status = 'active' (user_id = auth.uid()), bypassing the invite
-- flow entirely. Joining through an invite uses accept_household_invite
-- (SECURITY DEFINER) and does not depend on this policy.
--
-- New policy:
--   * a user may only self-insert a pending invited member row
--     (role = 'member', status = 'invited'); it grants no access because
--     is_household_member()/is_household_admin() require status = 'active';
--   * household admins may insert admin/member rows for their own household,
--     but never an owner row (the owner row is created by the households
--     trigger).
--
-- PRECONDITIONS: 0001–0020 applied.
-- Idempotent; single transaction.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.household_members') is null then
    missing := array_append(missing, 'public.household_members');
  end if;
  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'public.is_household_admin(uuid)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0021 前置检查失败：缺少对象 %。请先执行 0001–0020。',
      array_to_string(missing, ', ');
  end if;
end $$;

drop policy if exists "members insert self invitation" on public.household_members;
drop policy if exists "members insert invited self or admin" on public.household_members;

create policy "members insert invited self or admin" on public.household_members
  for insert with check (
    (
      user_id = auth.uid()
      and role = 'member'
      and status = 'invited'
    )
    or (
      public.is_household_admin(household_id)
      and role in ('admin', 'member')
      and status in ('invited', 'active')
    )
  );

commit;
