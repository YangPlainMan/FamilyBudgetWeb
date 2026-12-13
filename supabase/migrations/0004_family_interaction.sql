-- Family interaction for the web client.
--
-- 1. Let active members of the same household read each other's profile
--    display names (profiles previously only allowed reading your own row).
-- 2. Enable Realtime on the shared ledger tables so a member's write reaches
--    the other devices without a manual refresh.

drop policy if exists "profiles read household members" on public.profiles;
create policy "profiles read household members" on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1
      from public.household_members me
      join public.household_members other
        on other.household_id = me.household_id
      where me.user_id = auth.uid()
        and me.status = 'active'
        and other.user_id = profiles.id
        and other.status = 'active'
    )
  );

alter table public.transactions replica identity full;
alter table public.budget_instances replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'transactions'
  ) then
    execute 'alter publication supabase_realtime add table public.transactions';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'budget_instances'
  ) then
    execute 'alter publication supabase_realtime add table public.budget_instances';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'budget_periods'
  ) then
    execute 'alter publication supabase_realtime add table public.budget_periods';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'household_members'
  ) then
    execute 'alter publication supabase_realtime add table public.household_members';
  end if;
end $$;
