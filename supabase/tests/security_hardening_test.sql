-- Security hardening regression test (migrations 0021–0024).
--
-- Run after 0001..0024 against a Supabase database or the CI PostgreSQL
-- bootstrap (see supabase/tests/ci_bootstrap.sql). Exercises:
--   * 0021: non-members cannot self-insert owner/admin/active memberships;
--           self-insert is limited to a pending invited member row
--   * 0022: households.owner_id is immutable (admin/owner cannot hijack it)
--   * 0023: authenticated clients cannot INSERT/UPDATE/DELETE transactions or
--           transaction_tags directly; RPC writes still work
--   * 0024: swap_category_sort_order swaps atomically and rejects
--           non-admin / cross-household callers

-- MARK: - Cleanup from a previous run

delete from public.transactions where household_id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
);
delete from public.categories where household_id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
) and parent_id is not null;
delete from public.categories where household_id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
);
delete from public.households where id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
);
delete from auth.users where id in (
  'a8888888-0000-4000-8000-000000000001',
  'b8888888-0000-4000-8000-000000000001',
  'c8888888-0000-4000-8000-000000000001'
);

-- MARK: - Fixtures (owner A)

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a8888888-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hardening-owner@example.invalid', now(), now(), now()),
  ('b8888888-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hardening-outsider@example.invalid', now(), now(), now()),
  ('c8888888-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hardening-admin@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a8888888-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('d8888888-0000-4000-8000-000000000001', 'Hardening Main',
        'a8888888-0000-4000-8000-000000000001');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('e8888888-0000-4000-8000-000000000009', 'd8888888-0000-4000-8000-000000000001',
   'hardening-cat-parent', 'expense', '分类组', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('e8888888-0000-4000-8000-000000000001', 'd8888888-0000-4000-8000-000000000001',
   'e8888888-0000-4000-8000-000000000009',
   'hardening-cat-1', 'expense', '分类一', '📦', '#DDDDDD', 0),
  ('e8888888-0000-4000-8000-000000000002', 'd8888888-0000-4000-8000-000000000001',
   'e8888888-0000-4000-8000-000000000009',
   'hardening-cat-2', 'expense', '分类二', '📦', '#DDDDDD', 1);

insert into public.tags (id, household_id, name, emoji, color)
values
  ('f8888888-0000-4000-8000-000000000001', 'd8888888-0000-4000-8000-000000000001',
   '强化测试标签', '🏷️', '#D9D9CC');

-- MARK: - 0021: non-member cannot self-insert owner/admin/active membership

set request.jwt.claims = '{"sub":"b8888888-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  denied boolean;
  n int;
begin
  -- Self-insert as owner is rejected.
  denied := false;
  begin
    insert into public.household_members (household_id, user_id, role, status)
    values ('d8888888-0000-4000-8000-000000000001',
            'b8888888-0000-4000-8000-000000000001', 'owner', 'active');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then
    raise exception 'FAIL: non-member self-inserted as owner';
  end if;

  -- Self-insert as admin is rejected.
  denied := false;
  begin
    insert into public.household_members (household_id, user_id, role, status)
    values ('d8888888-0000-4000-8000-000000000001',
            'b8888888-0000-4000-8000-000000000001', 'admin', 'invited');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then
    raise exception 'FAIL: non-member self-inserted as admin';
  end if;

  -- Self-insert as active member (skipping the invite flow) is rejected.
  denied := false;
  begin
    insert into public.household_members (household_id, user_id, role, status)
    values ('d8888888-0000-4000-8000-000000000001',
            'b8888888-0000-4000-8000-000000000001', 'member', 'active');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then
    raise exception 'FAIL: non-member self-inserted as active member';
  end if;

  -- Only a pending invited member row may be self-inserted; it grants no
  -- access until an admin/invite accepts it.
  insert into public.household_members (household_id, user_id, role, status)
  values ('d8888888-0000-4000-8000-000000000001',
          'b8888888-0000-4000-8000-000000000001', 'member', 'invited');

  select count(*) into n from public.households
  where id = 'd8888888-0000-4000-8000-000000000001';
  if n <> 0 then
    raise exception 'FAIL: invited self row granted household read access';
  end if;

  -- The invitee cannot promote themselves to active/admin.
  update public.household_members
  set status = 'active', role = 'admin'
  where household_id = 'd8888888-0000-4000-8000-000000000001'
    and user_id = 'b8888888-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL: invitee promoted own membership row';
  end if;
end;
$$;

-- MARK: - 0022: owner_id cannot be changed (owner or admin)

set request.jwt.claims = '{"sub":"a8888888-0000-4000-8000-000000000001","role":"authenticated"}';

-- Owner adds C as an active admin (admin branch of 0021 policy).
insert into public.household_members (household_id, user_id, role, status)
values ('d8888888-0000-4000-8000-000000000001',
        'c8888888-0000-4000-8000-000000000001', 'admin', 'active');

do $$
declare
  denied boolean := false;
begin
  begin
    update public.households
    set owner_id = 'c8888888-0000-4000-8000-000000000001'
    where id = 'd8888888-0000-4000-8000-000000000001';
    raise exception 'FAIL: owner changed owner_id' using errcode = 'P0002';
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then
    raise exception 'FAIL: owner_id update was accepted';
  end if;
end;
$$;

set request.jwt.claims = '{"sub":"c8888888-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  denied boolean := false;
  v_name text;
begin
  begin
    update public.households
    set owner_id = 'c8888888-0000-4000-8000-000000000001'
    where id = 'd8888888-0000-4000-8000-000000000001';
    raise exception 'FAIL: admin hijacked owner_id' using errcode = 'P0002';
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then
    raise exception 'FAIL: admin owner_id hijack was accepted';
  end if;

  -- Legitimate admin edits still work.
  update public.households
  set name = 'Hardening Main Renamed'
  where id = 'd8888888-0000-4000-8000-000000000001';
  select name into v_name from public.households
  where id = 'd8888888-0000-4000-8000-000000000001';
  if v_name <> 'Hardening Main Renamed' then
    raise exception 'FAIL: admin rename blocked (name=%)', v_name;
  end if;
end;
$$;

-- MARK: - 0023: direct transaction writes are revoked; RPC still works

set request.jwt.claims = '{"sub":"a8888888-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  denied boolean;
  v_tx public.transactions%rowtype;
  v_tx_id uuid := '11118888-0000-4000-8000-000000000001';
begin
  v_tx := public.create_transaction_with_tags(
    'd8888888-0000-4000-8000-000000000001'::uuid, 'expense', 1200,
    'e8888888-0000-4000-8000-000000000001'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'rpc create',
    array['f8888888-0000-4000-8000-000000000001'::uuid], v_tx_id);
  if v_tx.id <> v_tx_id then
    raise exception 'FAIL: RPC create returned wrong id %', v_tx.id;
  end if;

  denied := false;
  begin
    insert into public.transactions
      (household_id, created_by, type, amount_cents, category_id,
       occurred_at, occurred_on, note)
    values
      ('d8888888-0000-4000-8000-000000000001',
       'a8888888-0000-4000-8000-000000000001',
       'expense', 100, 'e8888888-0000-4000-8000-000000000001',
       '2026-12-01T12:00:00Z', '2026-12-01', 'direct insert');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'FAIL: direct transaction INSERT allowed'; end if;

  denied := false;
  begin
    update public.transactions set note = 'direct update' where id = v_tx_id;
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'FAIL: direct transaction UPDATE allowed'; end if;

  denied := false;
  begin
    delete from public.transactions where id = v_tx_id;
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'FAIL: direct transaction DELETE allowed'; end if;

  denied := false;
  begin
    insert into public.transaction_tags (transaction_id, tag_id)
    values (v_tx_id, 'f8888888-0000-4000-8000-000000000001');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'FAIL: direct transaction_tags INSERT allowed'; end if;

  -- RPC update / soft delete / restore remain available.
  v_tx := public.update_transaction_with_tags(
    v_tx_id, 1, 'expense', 1300,
    'e8888888-0000-4000-8000-000000000001'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'rpc edit', null);
  if v_tx.version <> 2 or v_tx.amount_cents <> 1300 then
    raise exception 'FAIL: RPC update after revoke (version=%, amount=%)',
      v_tx.version, v_tx.amount_cents;
  end if;

  v_tx := public.soft_delete_transaction(v_tx_id);
  if v_tx.deleted_at is null then raise exception 'FAIL: RPC soft delete failed'; end if;
  v_tx := public.restore_transaction(v_tx_id);
  if v_tx.deleted_at is not null then raise exception 'FAIL: RPC restore failed'; end if;
end;
$$;

-- MARK: - 0024: swap_category_sort_order

do $$
begin
  perform public.swap_category_sort_order(
    'e8888888-0000-4000-8000-000000000001'::uuid,
    'e8888888-0000-4000-8000-000000000002'::uuid);
  if (select sort_order from public.categories
      where id = 'e8888888-0000-4000-8000-000000000001') <> 1
     or (select sort_order from public.categories
      where id = 'e8888888-0000-4000-8000-000000000002') <> 0 then
    raise exception 'FAIL: swap did not exchange sort_order';
  end if;
end;
$$;

-- Outsider B creates their own household + category for cross-household test,
-- and is then added as a plain member of the main household.
set request.jwt.claims = '{"sub":"b8888888-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('d8888888-0000-4000-8000-000000000002', 'Hardening Outsider',
        'b8888888-0000-4000-8000-000000000001');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('e8888888-0000-4000-8000-000000000008', 'd8888888-0000-4000-8000-000000000002',
   'hardening-cat-outsider-parent', 'expense', '外部家庭分类组', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('e8888888-0000-4000-8000-000000000003', 'd8888888-0000-4000-8000-000000000002',
   'e8888888-0000-4000-8000-000000000008',
   'hardening-cat-outsider', 'expense', '外部家庭分类', '📦', '#DDDDDD', 0);

do $$
declare
  denied boolean := false;
begin
  -- Before being accepted into the main household, B is still not an admin.
  begin
    perform public.swap_category_sort_order(
      'e8888888-0000-4000-8000-000000000001'::uuid,
      'e8888888-0000-4000-8000-000000000002'::uuid);
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then raise exception 'FAIL: outsider swapped main categories'; end if;
end;
$$;

set request.jwt.claims = '{"sub":"a8888888-0000-4000-8000-000000000001","role":"authenticated"}';

-- Accept B's pending invited row as an active plain member.
update public.household_members
set status = 'active'
where household_id = 'd8888888-0000-4000-8000-000000000001'
  and user_id = 'b8888888-0000-4000-8000-000000000001';

set request.jwt.claims = '{"sub":"b8888888-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  denied boolean := false;
begin
  begin
    perform public.swap_category_sort_order(
      'e8888888-0000-4000-8000-000000000001'::uuid,
      'e8888888-0000-4000-8000-000000000002'::uuid);
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then raise exception 'FAIL: plain member swapped categories'; end if;
end;
$$;

set request.jwt.claims = '{"sub":"a8888888-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  denied boolean := false;
begin
  begin
    perform public.swap_category_sort_order(
      'e8888888-0000-4000-8000-000000000001'::uuid,
      'e8888888-0000-4000-8000-000000000003'::uuid);
  exception when sqlstate '22023' then denied := true;
  end;
  if not denied then raise exception 'FAIL: cross-household swap accepted'; end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.transactions where household_id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
);
delete from public.categories where household_id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
) and parent_id is not null;
delete from public.categories where household_id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
);
delete from public.households where id in (
  'd8888888-0000-4000-8000-000000000001',
  'd8888888-0000-4000-8000-000000000002'
);
delete from auth.users where id in (
  'a8888888-0000-4000-8000-000000000001',
  'b8888888-0000-4000-8000-000000000001',
  'c8888888-0000-4000-8000-000000000001'
);

select 'SECURITY HARDENING TESTS PASSED' as result;
