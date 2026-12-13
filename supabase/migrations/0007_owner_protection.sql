-- Close the owner-protection gap in 0005.
--
-- 0005 constrained the NEW role but still allowed an admin to update the
-- owner row (for example owner -> member), after which the owner row could be
-- deleted. The USING clause now excludes the existing owner row as well.
-- Changing a row into the owner role remains impossible.

drop policy if exists "members update admin" on public.household_members;
create policy "members update admin" on public.household_members
  for update using (
    public.is_household_admin(household_id)
    and role <> 'owner'
  )
  with check (
    public.is_household_admin(household_id)
    and role in ('admin', 'member')
  );
