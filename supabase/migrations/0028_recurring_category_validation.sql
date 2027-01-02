-- 0028_recurring_category_validation.sql
-- 周期规则到期自动生成流水时也走 0026 的分类校验。
--
-- 0026 收紧了 create/update/import 三个流水 RPC 的分类校验，但
-- materialize_recurring_occurrence（0014）直接 insert into transactions，
-- 绕过了 _assert_valid_transaction_fields：规则指向的分类后来被归档、变成
-- 父分类或 kind 变化后，到期仍会生成挂到非法分类下的流水。本迁移用同样的
-- 函数体替换该 RPC，并在 insert 前调用 _assert_valid_transaction_fields。
--
-- PRECONDITIONS: 0001–0027 applied（含 0014 materialize_recurring_occurrence、
-- 0026 _assert_valid_transaction_fields）。幂等、单事务。

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regprocedure('public.materialize_recurring_occurrence(uuid, date)') is null then
    missing := array_append(missing, 'public.materialize_recurring_occurrence(uuid, date) (0014)');
  end if;
  if to_regprocedure('public._assert_valid_transaction_fields(uuid, text, bigint, uuid, timestamptz, date, text)') is null then
    missing := array_append(missing, 'public._assert_valid_transaction_fields(...) (0026)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0028 前置检查失败：缺少对象 %。请先执行 0001–0027 迁移。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public.materialize_recurring_occurrence(
  p_rule_id uuid,
  p_occurrence_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rule public.recurring_rules%rowtype;
  v_existing public.recurring_occurrences%rowtype;
  v_tx public.transactions%rowtype;
  v_occ public.recurring_occurrences%rowtype;
  v_occurred_at timestamptz;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;

  select * into v_rule
  from public.recurring_rules
  where id = p_rule_id
  for update;

  if not found then
    raise exception '周期规则不存在' using errcode = 'P0002';
  end if;
  if not public.is_household_member(v_rule.household_id) then
    raise exception '没有权限操作此周期规则' using errcode = '42501';
  end if;
  if not v_rule.active then
    raise exception '周期规则已暂停';
  end if;
  if p_occurrence_date is null
     or p_occurrence_date < v_rule.start_date
     or (v_rule.end_date is not null and p_occurrence_date > v_rule.end_date) then
    raise exception '日期不在周期规则范围内';
  end if;

  select * into v_existing
  from public.recurring_occurrences
  where rule_id = p_rule_id and occurrence_date = p_occurrence_date;

  if found then
    return jsonb_build_object(
      'occurrenceId', v_existing.id,
      'status', v_existing.status,
      'transactionId', v_existing.transaction_id,
      'created', false
    );
  end if;

  v_occurred_at := (p_occurrence_date::timestamp + time '12:00') at time zone 'UTC';
  -- 0026 的分类校验：kind 一致、二级叶子、未归档、父级合法。
  perform public._assert_valid_transaction_fields(
    v_rule.household_id, v_rule.kind, v_rule.amount_cents,
    v_rule.category_id, v_occurred_at, p_occurrence_date, v_rule.note
  );

  insert into public.transactions
    (household_id, created_by, type, amount_cents, category_id,
     occurred_at, occurred_on, note, visibility)
  values
    (v_rule.household_id, v_rule.created_by, v_rule.kind, v_rule.amount_cents,
     v_rule.category_id, v_occurred_at,
     p_occurrence_date, v_rule.note, 'household')
  returning * into v_tx;

  insert into public.recurring_occurrences
    (rule_id, household_id, occurrence_date, status, transaction_id, created_by)
  values
    (v_rule.id, v_rule.household_id, p_occurrence_date, 'generated', v_tx.id, auth.uid())
  returning * into v_occ;

  return jsonb_build_object(
    'occurrenceId', v_occ.id,
    'status', v_occ.status,
    'transactionId', v_occ.transaction_id,
    'created', true
  );
end;
$$;

revoke all on function public.materialize_recurring_occurrence(uuid, date) from public, anon, authenticated;
grant execute on function public.materialize_recurring_occurrence(uuid, date) to authenticated;

commit;
