-- Household invite RPCs and owner visibility fix.
--
-- Problem fixed here: inserting a household with `Prefer: return=representation`
-- failed RLS. The AFTER trigger adds the owner membership, but the SELECT
-- policy calls a STABLE function that cannot see rows written by the same
-- statement, so RETURNING was denied. Owners can now read their household
-- directly.

drop policy if exists "households read members" on public.households;
create policy "households read members" on public.households
  for select using (owner_id = auth.uid() or public.is_household_member(id));

-- Admins create an invite; the client receives a one-time token.
create or replace function public.create_household_invite(
  target_household uuid,
  invite_role text default 'member',
  invite_email text default null,
  valid_days int default 7
)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  new_token text;
  new_expiry timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.is_household_admin(target_household) then
    raise exception 'not a household admin' using errcode = '42501';
  end if;
  if invite_role not in ('admin', 'member') then
    raise exception 'invalid invite role' using errcode = '22023';
  end if;

  new_token := replace(gen_random_uuid()::text, '-', '');
  new_expiry := now() + make_interval(days => greatest(valid_days, 1));

  insert into public.household_invites
    (household_id, token, role, email, created_by, expires_at)
  values
    (target_household, new_token, invite_role, invite_email, auth.uid(), new_expiry);

  return query select new_token, new_expiry;
end;
$$;

-- Anyone with a valid token can join. The token is the secret; the invite row
-- itself stays admin-only for SELECT.
create or replace function public.accept_household_invite(invite_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.household_invites%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into inv
  from public.household_invites
  where token = invite_token
  for update;

  if not found then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  if inv.accepted_at is not null then
    raise exception 'invite already accepted' using errcode = '22023';
  end if;
  if inv.expires_at <= now() then
    raise exception 'invite expired' using errcode = '22023';
  end if;

  insert into public.household_members
    (household_id, user_id, role, status, joined_at)
  values
    (inv.household_id, auth.uid(), inv.role, 'active', now())
  on conflict (household_id, user_id) do update
    set status = 'active',
        role = case
          when household_members.role = 'owner' then 'owner'
          else excluded.role
        end,
        joined_at = coalesce(household_members.joined_at, now());

  update public.household_invites
    set accepted_at = now(), accepted_by = auth.uid()
  where id = inv.id;

  return inv.household_id;
end;
$$;

grant execute on function public.create_household_invite(uuid, text, text, int) to authenticated;
grant execute on function public.accept_household_invite(text) to authenticated;
