-- Grants and initial membership fixes for 0001_init.sql.
--
-- 0001 created tables but did not grant privileges to PostgREST roles, so the
-- API returned 42501 "permission denied". It also lacked a profiles insert
-- policy and a trigger that makes the household creator an owner member.
--
-- RLS still decides row visibility; these grants only allow the API roles to
-- reach the tables at all.

grant usage on schema public to anon, authenticated;

-- Unauthenticated clients may read public tables; RLS returns no rows for them
-- because every policy depends on auth.uid().
grant select on all tables in schema public to anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to anon, authenticated;

alter default privileges in schema public grant select on tables to anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- Users can create their own profile row after sign-up.
drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles
  for insert with check (id = auth.uid());

-- Creating a household automatically adds the creator as an active owner.
create or replace function public.add_household_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.household_members (household_id, user_id, role, status, joined_at)
  values (new.id, new.owner_id, 'owner', 'active', now())
  on conflict (household_id, user_id)
  do update set role = 'owner', status = 'active', joined_at = coalesce(household_members.joined_at, now());
  return new;
end;
$$;

drop trigger if exists households_add_owner on public.households;
create trigger households_add_owner
  after insert on public.households
  for each row execute function public.add_household_owner();

grant execute on function public.add_household_owner() to authenticated;
grant execute on function public.is_household_member(uuid) to authenticated;
grant execute on function public.is_household_admin(uuid) to authenticated;
