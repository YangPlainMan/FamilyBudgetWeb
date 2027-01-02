-- 0026 transaction category validation regression test.
-- Run after 0001..0027 against a Supabase database or the CI PostgreSQL
-- bootstrap (supabase/tests/ci_bootstrap.sql). Exercises:
--   * expense/refund/transfer must use expense leaf; income must use income leaf
--   * parent (non-leaf), archived and cross-household categories are rejected
--   * valid create/update/import still work
--   * legacy leaf edits stay compatible

-- MARK: - Cleanup from a previous run

delete from public.transactions where household_id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
);
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
);
delete from public.households where id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
);
delete from auth.users where id = 'a9900000-0000-4000-8000-000000000001';

-- MARK: - Fixtures

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
  ('a9900000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'r26@example.invalid', now(), now(), now());
insert into public.profiles (id, display_name)
values ('a9900000-0000-4000-8000-000000000001', 'R26 Owner');

set role authenticated;
set request.jwt.claims = '{"sub":"a9900000-0000-4000-8000-000000000001","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values
  ('c9900000-0000-4000-8000-000000000001', 'R26 Main',
   'a9900000-0000-4000-8000-000000000001'),
  ('c9900000-0000-4000-8000-000000000002', 'R26 Other',
   'a9900000-0000-4000-8000-000000000001');

insert into public.categories
  (id, household_id, name, kind, display_name, icon, color, sort_order)
values
  ('d9900000-0000-4000-8000-000000000001', 'c9900000-0000-4000-8000-000000000001',
   'r26-exp-parent', 'expense', '支出父类', '📦', '#DDDDDD', 0),
  ('d9900000-0000-4000-8000-000000000002', 'c9900000-0000-4000-8000-000000000001',
   'r26-inc-parent', 'income', '收入父类', '💰', '#DDDDDD', 1),
  ('d9900000-0000-4000-8000-000000000003', 'c9900000-0000-4000-8000-000000000002',
   'r26-other-parent', 'expense', '外部父类', '📦', '#DDDDDD', 0);

insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d9900000-0000-4000-8000-000000000011', 'c9900000-0000-4000-8000-000000000001',
   'd9900000-0000-4000-8000-000000000001', 'r26-exp-leaf', 'expense', '支出叶子', '📦', '#DDDDDD', 0),
  ('d9900000-0000-4000-8000-000000000012', 'c9900000-0000-4000-8000-000000000001',
   'd9900000-0000-4000-8000-000000000001', 'r26-archived-leaf', 'expense', '归档叶子', '📦', '#DDDDDD', 1),
  ('d9900000-0000-4000-8000-000000000013', 'c9900000-0000-4000-8000-000000000001',
   'd9900000-0000-4000-8000-000000000002', 'r26-inc-leaf', 'income', '收入叶子', '💰', '#DDDDDD', 0),
  ('d9900000-0000-4000-8000-000000000014', 'c9900000-0000-4000-8000-000000000002',
   'd9900000-0000-4000-8000-000000000003', 'r26-other-leaf', 'expense', '外部叶子', '📦', '#DDDDDD', 0);

update public.categories
set archived_at = now()
where id = 'd9900000-0000-4000-8000-000000000012';

-- Legacy parent/leaf are seeded as superuser (clients cannot create __system.*).
-- Clear the JWT claim too so auth.uid() is null in the categories trigger.
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.categories
  (id, household_id, parent_id, name, kind, display_name, icon, color, sort_order)
values
  ('d9900000-0000-4000-8000-000000000021', 'c9900000-0000-4000-8000-000000000001',
   null, '__system.legacy.expense', 'expense', '未细分', '📦', '#DDDDDD', 9),
  ('d9900000-0000-4000-8000-000000000022', 'c9900000-0000-4000-8000-000000000001',
   'd9900000-0000-4000-8000-000000000021', 'r26-legacy-leaf', 'expense', '旧分类', '📦', '#DDDDDD', 0);
insert into public.transactions
  (id, household_id, created_by, type, amount_cents, category_id,
   occurred_at, occurred_on, note)
values
  ('e9900000-0000-4000-8000-000000000001', 'c9900000-0000-4000-8000-000000000001',
   'a9900000-0000-4000-8000-000000000001', 'expense', 1500,
   'd9900000-0000-4000-8000-000000000022',
   '2026-12-01T12:00:00Z', '2026-12-01', 'legacy');
set role authenticated;
set request.jwt.claims = '{"sub":"a9900000-0000-4000-8000-000000000001","role":"authenticated"}';

-- MARK: - Valid writes

do $$
declare
  h uuid := 'c9900000-0000-4000-8000-000000000001';
  leaf uuid := 'd9900000-0000-4000-8000-000000000011';
  inc uuid := 'd9900000-0000-4000-8000-000000000013';
  v_tx public.transactions%rowtype;
  v_res jsonb;
  n int;
begin
  v_tx := public.create_transaction_with_tags(
    h, 'expense', 1000, leaf,
    '2026-12-01T12:00:00Z', '2026-12-01', 'expense', '{}');
  perform public.create_transaction_with_tags(
    h, 'refund', 200, leaf,
    '2026-12-02T12:00:00Z', '2026-12-02', 'refund', '{}');
  perform public.create_transaction_with_tags(
    h, 'transfer', 300, leaf,
    '2026-12-03T12:00:00Z', '2026-12-03', 'transfer', '{}');
  perform public.create_transaction_with_tags(
    h, 'income', 500, inc,
    '2026-12-04T12:00:00Z', '2026-12-04', 'income', '{}');

  -- Update with a valid leaf keeps working.
  v_tx := public.update_transaction_with_tags(
    v_tx.id, 1, 'expense', 1200, leaf,
    '2026-12-01T12:00:00Z', '2026-12-01', 'edited', null);
  if v_tx.amount_cents <> 1200 then raise exception 'FAIL valid update'; end if;

  -- Valid import with a leaf passes.
  v_res := public.import_transactions_atomic(
    h,
    jsonb_build_array(jsonb_build_object(
      'id', 'f9900000-0000-4000-8000-000000000001',
      'household_id', h, 'type', 'expense', 'amount_cents', 700,
      'category_id', leaf, 'occurred_at', '2026-12-05T12:00:00Z',
      'occurred_on', '2026-12-05', 'note', 'imported'
    )), '[]'::jsonb);
  if (v_res->>'inserted')::int <> 1 then raise exception 'FAIL valid import %', v_res; end if;

  -- Legacy leaf historical row can still be edited (compatibility).
  v_tx := public.update_transaction_with_tags(
    'e9900000-0000-4000-8000-000000000001', 1, 'expense', 1600,
    'd9900000-0000-4000-8000-000000000022',
    '2026-12-01T12:00:00Z', '2026-12-01', 'legacy edit', null);
  if v_tx.amount_cents <> 1600 then raise exception 'FAIL legacy edit'; end if;
end;
$$;

-- MARK: - Invalid writes are rejected

do $$
declare
  h uuid := 'c9900000-0000-4000-8000-000000000001';
  exp_parent uuid := 'd9900000-0000-4000-8000-000000000001';
  inc_parent uuid := 'd9900000-0000-4000-8000-000000000002';
  leaf uuid := 'd9900000-0000-4000-8000-000000000011';
  archived uuid := 'd9900000-0000-4000-8000-000000000012';
  inc_leaf uuid := 'd9900000-0000-4000-8000-000000000013';
  other_leaf uuid := 'd9900000-0000-4000-8000-000000000014';
  valid_tx uuid := 'f9900000-0000-4000-8000-000000000002';
  n int;
  denied boolean;
begin
  -- Expense with income category -> rejected (kind mismatch).
  denied := false;
  begin
    perform public.create_transaction_with_tags(
      h, 'expense', 100, inc_leaf,
      '2026-12-01T12:00:00Z', '2026-12-01', 'wrong kind', '{}');
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL expense accepted income category'; end if;

  -- Income with expense category -> rejected.
  denied := false;
  begin
    perform public.create_transaction_with_tags(
      h, 'income', 100, leaf,
      '2026-12-01T12:00:00Z', '2026-12-01', 'wrong kind', '{}');
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL income accepted expense category'; end if;

  -- Parent category -> rejected (not a leaf).
  denied := false;
  begin
    perform public.create_transaction_with_tags(
      h, 'expense', 100, exp_parent,
      '2026-12-01T12:00:00Z', '2026-12-01', 'parent', '{}');
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL parent category accepted'; end if;

  denied := false;
  begin
    perform public.create_transaction_with_tags(
      h, 'income', 100, inc_parent,
      '2026-12-01T12:00:00Z', '2026-12-01', 'parent', '{}');
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL income parent category accepted'; end if;

  -- Archived category -> rejected.
  denied := false;
  begin
    perform public.create_transaction_with_tags(
      h, 'expense', 100, archived,
      '2026-12-01T12:00:00Z', '2026-12-01', 'archived', '{}');
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL archived category accepted'; end if;

  -- Cross-household category -> rejected.
  denied := false;
  begin
    perform public.create_transaction_with_tags(
      h, 'expense', 100, other_leaf,
      '2026-12-01T12:00:00Z', '2026-12-01', 'cross household', '{}');
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL cross-household category accepted'; end if;

  -- Update also validates the new category.
  perform public.create_transaction_with_tags(
    h, 'expense', 100, leaf,
    '2026-12-01T12:00:00Z', '2026-12-01', 'update fixture', '{}', valid_tx);
  denied := false;
  begin
    perform public.update_transaction_with_tags(
      valid_tx, 1, 'expense', 100, archived,
      '2026-12-01T12:00:00Z', '2026-12-01', 'archived update', null);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL update accepted archived category'; end if;

  denied := false;
  begin
    perform public.update_transaction_with_tags(
      valid_tx, 1, 'income', 100, leaf,
      '2026-12-01T12:00:00Z', '2026-12-01', 'wrong kind update', null);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL update accepted wrong kind'; end if;

  -- Invalid import aborts atomically: the valid row in the same batch is rolled back.
  denied := false;
  begin
    perform public.import_transactions_atomic(
      h,
      jsonb_build_array(
        jsonb_build_object(
          'id', 'f9900000-0000-4000-8000-000000000003',
          'household_id', h, 'type', 'expense', 'amount_cents', 100,
          'category_id', leaf, 'occurred_at', '2026-12-06T12:00:00Z',
          'occurred_on', '2026-12-06', 'note', 'ok row'
        ),
        jsonb_build_object(
          'id', 'f9900000-0000-4000-8000-000000000004',
          'household_id', h, 'type', 'expense', 'amount_cents', 100,
          'category_id', archived, 'occurred_at', '2026-12-06T12:00:00Z',
          'occurred_on', '2026-12-06', 'note', 'bad row'
        )
      ), '[]'::jsonb);
  exception when sqlstate 'P0001' then denied := true;
  end;
  if not denied then raise exception 'FAIL invalid import accepted'; end if;
  select count(*) into n from public.transactions
  where id in (
    'f9900000-0000-4000-8000-000000000003',
    'f9900000-0000-4000-8000-000000000004'
  );
  if n <> 0 then raise exception 'FAIL invalid import left partial rows (%)', n; end if;
end;
$$;

-- MARK: - Cleanup

reset role;
select set_config('request.jwt.claims', '', false);

delete from public.transactions where household_id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
);
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
) and parent_id is not null;
delete from public.categories where household_id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
);
delete from public.households where id in (
  'c9900000-0000-4000-8000-000000000001',
  'c9900000-0000-4000-8000-000000000002'
);
delete from auth.users where id = 'a9900000-0000-4000-8000-000000000001';
delete from public.profiles where id = 'a9900000-0000-4000-8000-000000000001';

select 'INTEGRITY 0026 TESTS PASSED' as result;
