-- Invite RPC regression test.
--
-- Run with: ./supabase/query.sh supabase/tests/invite_rpc_test.sql
-- Simulates an owner and an invitee through role + JWT claim switching.

-- MARK: - Cleanup from a previous run

delete from public.households where id = '56565656-5656-4565-8565-565656565656';
delete from auth.users where id in (
  '12121212-1212-4121-8121-121212121212',
  '34343434-3434-4343-8343-343434343434'
);

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('12121212-1212-4121-8121-121212121212', 'authenticated', 'authenticated', 'invite-owner@example.invalid', now(), now(), now()),
  ('34343434-3434-4343-8343-343434343434', 'authenticated', 'authenticated', 'invite-guest@example.invalid', now(), now(), now());

create temp table rls_invites(label text, token text);
grant all on rls_invites to authenticated;

-- MARK: - Owner creates a household and an invite

set role authenticated;
set request.jwt.claims = '{"sub":"12121212-1212-4121-8121-121212121212","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('56565656-5656-4565-8565-565656565656', 'Invite Test',
        '12121212-1212-4121-8121-121212121212');

insert into rls_invites (label, token)
select 'first', token
from public.create_household_invite(
  '56565656-5656-4565-8565-565656565656', 'member', null, 7
);

do $$
declare
  n int;
begin
  select length(token) into n from rls_invites where label = 'first';
  if n <> 32 then
    raise exception 'FAIL: invite token should be 32 characters, got %', n;
  end if;
end;
$$;

-- MARK: - Invitee joins with the token

set request.jwt.claims = '{"sub":"34343434-3434-4343-8343-343434343434","role":"authenticated"}';

do $$
declare
  joined uuid;
  n int;
begin
  select public.accept_household_invite(token)
  into joined
  from rls_invites where label = 'first';

  if joined <> '56565656-5656-4565-8565-565656565656' then
    raise exception 'FAIL: accept returned wrong household %', joined;
  end if;

  select count(*) into n from public.households;
  if n <> 1 then
    raise exception 'FAIL: invitee cannot read the household after joining';
  end if;

  select count(*) into n from public.household_members
  where household_id = joined
    and user_id = '34343434-3434-4343-8343-343434343434'
    and role = 'member' and status = 'active';
  if n <> 1 then
    raise exception 'FAIL: invitee membership row missing or wrong';
  end if;
end;
$$;

do $$
declare
  rejected boolean := false;
begin
  begin
    perform public.accept_household_invite(token)
    from rls_invites where label = 'first';
  exception
    when sqlstate '22023' then rejected := true;
  end;
  if not rejected then
    raise exception 'FAIL: invite was accepted twice';
  end if;
end;
$$;

-- MARK: - Expired invite is rejected

set request.jwt.claims = '{"sub":"12121212-1212-4121-8121-121212121212","role":"authenticated"}';

insert into rls_invites (label, token)
select 'expired', token
from public.create_household_invite(
  '56565656-5656-4565-8565-565656565656', 'member', null, 1
);

reset role;
update public.household_invites
set expires_at = now() - interval '1 day'
where token = (select token from rls_invites where label = 'expired');

set role authenticated;
set request.jwt.claims = '{"sub":"34343434-3434-4343-8343-343434343434","role":"authenticated"}';

do $$
declare
  rejected boolean := false;
begin
  begin
    perform public.accept_household_invite(token)
    from rls_invites where label = 'expired';
  exception
    when sqlstate '22023' then rejected := true;
  end;
  if not rejected then
    raise exception 'FAIL: expired invite was accepted';
  end if;
end;
$$;

-- MARK: - Members cannot create invites

do $$
declare
  rejected boolean := false;
begin
  begin
    perform public.create_household_invite(
      '56565656-5656-4565-8565-565656565656', 'member', null, 7
    );
  exception
    when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'FAIL: member created an invite';
  end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);
drop table rls_invites;

delete from public.households where id = '56565656-5656-4565-8565-565656565656';
delete from auth.users where id in (
  '12121212-1212-4121-8121-121212121212',
  '34343434-3434-4343-8343-343434343434'
);

select 'INVITE RPC TESTS PASSED' as result;
