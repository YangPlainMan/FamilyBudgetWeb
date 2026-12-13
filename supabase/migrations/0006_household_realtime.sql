-- Household name changes should reach the other members' open pages.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'households'
  ) then
    execute 'alter publication supabase_realtime add table public.households';
  end if;
end $$;
