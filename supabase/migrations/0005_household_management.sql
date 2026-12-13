-- Household management guardrails.
--
-- Admins may change member roles and remove members, but nobody can change
-- the owner row or delete it. The owner row keeps role = 'owner'.
--
-- NOTE: this policy still allowed an admin to update the owner row's role.
-- 0007_owner_protection.sql closes that gap; keep both migrations in order.

drop policy if exists "members update admin" on public.household_members;
create policy "members update admin" on public.household_members
  for update using (public.is_household_admin(household_id))
  with check (
    public.is_household_admin(household_id)
    and role in ('admin', 'member')
  );

drop policy if exists "members delete admin" on public.household_members;
create policy "members delete admin" on public.household_members
  for delete using (
    public.is_household_admin(household_id)
    and role <> 'owner'
  );
