-- 0012 integrity / atomicity regression test.
--
-- Run after 0001..0012 against a Supabase database or the CI PostgreSQL
-- bootstrap (see supabase/tests/ci_bootstrap.sql). Exercises:
--   * atomic create + tags and validation
--   * optimistic lock (stale version rejected with SQLSTATE 40001)
--   * atomic update replaces tags and bumps version
--   * amount bounds (0 rejected)
--   * soft delete hides the row, restore brings it back
--   * atomic import: duplicate ids ignored, links only for inserted rows
--   * budget import is atomic and admin-only

-- MARK: - Cleanup from a previous run

delete from public.transactions where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.budget_plans where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.budget_periods where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.categories where household_id = 'c3333333-3333-4333-8333-333333333333' and parent_id is not null;
delete from public.categories where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.households where id = 'c3333333-3333-4333-8333-333333333333';
delete from auth.users where id in (
  'a1111111-1111-4111-8111-111111111111',
  'b2222222-2222-4222-8222-222222222222'
);

-- MARK: - Fixtures (as superuser)

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a1111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'integrity-a@example.invalid', now(), now(), now()),
  ('b2222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'integrity-b@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a1111111-1111-4111-8111-111111111111","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('c3333333-3333-4333-8333-333333333333', 'Integrity Test',
        'a1111111-1111-4111-8111-111111111111');

insert into public.categories (id, household_id, name, kind, display_name, icon, color, sort_order)
values ('d4444444-4444-4444-8444-444444444440', 'c3333333-3333-4333-8333-333333333333',
        '测试分类组', 'expense', '测试分类组', '📦', '#DDDDDD', 0);

insert into public.categories (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values ('d4444444-4444-4444-8444-444444444444', 'c3333333-3333-4333-8333-333333333333',
        'd4444444-4444-4444-8444-444444444440',
        '测试分类', 'expense', '测试分类', '📦', '#DDDDDD', 0);

insert into public.tags (id, household_id, name, emoji, color, created_by)
values ('e5555555-5555-4555-8555-555555555555', 'c3333333-3333-4333-8333-333333333333',
        '测试标签', '🏷️', '#D9D9CC', 'a1111111-1111-4111-8111-111111111111');

-- MARK: - Transaction RPCs

do $$
declare
  v_tx public.transactions%rowtype;
  v_after public.transactions%rowtype;
  v_res jsonb;
  v_count int;
begin
  -- 1. atomic create + tags, trimmed note, version 1
  v_tx := public.create_transaction_with_tags(
    'c3333333-3333-4333-8333-333333333333'::uuid, 'expense', 1234,
    'd4444444-4444-4444-8444-444444444444'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, '  lunch  ',
    array['e5555555-5555-4555-8555-555555555555'::uuid]
  );
  if v_tx.version <> 1 or v_tx.note <> 'lunch' then
    raise exception 'FAIL create defaults (version=%, note=%)', v_tx.version, v_tx.note;
  end if;
  select count(*) into v_count from public.transaction_tags where transaction_id = v_tx.id;
  if v_count <> 1 then raise exception 'FAIL create tags count=%', v_count; end if;

  -- 2. stale version must be rejected with 40001
  begin
    perform public.update_transaction_with_tags(
      v_tx.id, 99, 'expense', 2000, 'd4444444-4444-4444-8444-444444444444'::uuid,
      '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'nope', null);
    raise exception 'FAIL stale update accepted' using errcode = 'P0002';
  exception when sqlstate '40001' then null;
  end;

  -- 3. correct version bumps version and replaces tags (empty array clears)
  v_after := public.update_transaction_with_tags(
    v_tx.id, 1, 'expense', 2000, 'd4444444-4444-4444-8444-444444444444'::uuid,
    '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, 'edited', '{}');
  if v_after.version <> 2 or v_after.amount_cents <> 2000 then
    raise exception 'FAIL update version=% amount=%', v_after.version, v_after.amount_cents;
  end if;
  select count(*) into v_count from public.transaction_tags where transaction_id = v_tx.id;
  if v_count <> 0 then raise exception 'FAIL clear tags count=%', v_count; end if;

  -- 4. amount bounds: 0 rejected
  begin
    perform public.create_transaction_with_tags(
      'c3333333-3333-4333-8333-333333333333'::uuid, 'expense', 0,
      'd4444444-4444-4444-8444-444444444444'::uuid,
      '2026-12-01T12:00:00Z'::timestamptz, '2026-12-01'::date, '', '{}');
    raise exception 'FAIL zero amount accepted' using errcode = 'P0002';
  exception when sqlstate 'P0001' then null;
  end;

  -- 5. soft delete hides the row; restore brings it back
  perform public.soft_delete_transaction(v_tx.id);
  select count(*) into v_count from public.transactions
  where id = v_tx.id and deleted_at is null;
  if v_count <> 0 then raise exception 'FAIL soft delete still live'; end if;

  perform public.restore_transaction(v_tx.id);
  select count(*) into v_count from public.transactions
  where id = v_tx.id and deleted_at is null;
  if v_count <> 1 then raise exception 'FAIL restore failed'; end if;

  -- 6. atomic import: duplicate id inserted once, link only for inserted row
  v_res := public.import_transactions_atomic(
    'c3333333-3333-4333-8333-333333333333'::uuid,
    jsonb_build_array(
      jsonb_build_object(
        'id', 'f6666666-6666-4666-8666-666666666666',
        'household_id', 'c3333333-3333-4333-8333-333333333333',
        'type', 'expense', 'amount_cents', 300,
        'category_id', 'd4444444-4444-4444-8444-444444444444',
        'occurred_at', '2026-12-02T12:00:00Z', 'occurred_on', '2026-12-02',
        'note', 'imp', 'created_at', '2026-12-02T12:00:00Z'
      ),
      jsonb_build_object(
        'id', 'f6666666-6666-4666-8666-666666666666',
        'household_id', 'c3333333-3333-4333-8333-333333333333',
        'type', 'expense', 'amount_cents', 300,
        'category_id', 'd4444444-4444-4444-8444-444444444444',
        'occurred_at', '2026-12-02T12:00:00Z', 'occurred_on', '2026-12-02',
        'note', 'dup', 'created_at', '2026-12-02T12:00:00Z'
      )
    ),
    jsonb_build_array(
      jsonb_build_object(
        'transaction_id', 'f6666666-6666-4666-8666-666666666666',
        'tag_id', 'e5555555-5555-4555-8555-555555555555'
      )
    )
  );
  if (v_res->>'inserted')::int <> 1 then
    raise exception 'FAIL import inserted=%', v_res;
  end if;
  if (v_res->>'tagLinks')::int <> 1 then
    raise exception 'FAIL import links=%', v_res;
  end if;

  -- 7. budget import is atomic and returns counts
  v_res := public.import_budget_atomic(
    'c3333333-3333-4333-8333-333333333333'::uuid,
    jsonb_build_array(jsonb_build_object(
      'id', '11111111-1111-4111-8111-111111111111',
      'scope', 'monthly_total', 'category_id', null,
      'amount_cents', 5000, 'effective_from', '2026-12-01', 'active', true
    )),
    jsonb_build_array(jsonb_build_object(
      'kind', 'monthly', 'start_date', '2026-12-01', 'end_date', '2027-01-01',
      'budgets', jsonb_build_array(jsonb_build_object(
        'scope', 'monthly_total', 'category_id', null,
        'amount_cents', 5000,
        'source_plan_id', '11111111-1111-4111-8111-111111111111'
      ))
    ))
  );
  if (v_res->>'plans')::int <> 1 or (v_res->>'periods')::int <> 1 then
    raise exception 'FAIL budget import=%', v_res;
  end if;
end;
$$;

-- MARK: - Member cannot import budgets

-- 0021 tightened self-service membership inserts: non-admins may only
-- self-insert an invited member row, so seed active membership as superuser.
reset role;
insert into public.household_members (household_id, user_id, role, status)
values ('c3333333-3333-4333-8333-333333333333',
        'b2222222-2222-4222-8222-222222222222', 'member', 'active');
set role authenticated;
set request.jwt.claims = '{"sub":"b2222222-2222-4222-8222-222222222222","role":"authenticated"}';

do $$
begin
  begin
    perform public.import_budget_atomic(
      'c3333333-3333-4333-8333-333333333333'::uuid,
      jsonb_build_array(jsonb_build_object(
        'id', '22222222-2222-4222-8222-222222222222',
        'scope', 'monthly_total', 'category_id', null,
        'amount_cents', 5000, 'effective_from', '2026-12-01', 'active', true
      )),
      '[]'::jsonb);
    raise exception 'FAIL member imported budget' using errcode = 'P0002';
  exception when sqlstate '42501' then null;
  end;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.transactions where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.budget_plans where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.budget_periods where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.categories where household_id = 'c3333333-3333-4333-8333-333333333333' and parent_id is not null;
delete from public.categories where household_id = 'c3333333-3333-4333-8333-333333333333';
delete from public.households where id = 'c3333333-3333-4333-8333-333333333333';
delete from auth.users where id in (
  'a1111111-1111-4111-8111-111111111111',
  'b2222222-2222-4222-8222-222222222222'
);

select 'INTEGRITY 0012 TESTS PASSED' as result;
