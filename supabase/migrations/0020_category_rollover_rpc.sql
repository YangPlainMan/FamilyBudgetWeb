-- 0020_category_rollover_rpc.sql
-- Move per-category rollover calculation to Postgres so the client only fetches
-- the selected month's transactions instead of the whole budget year.
--
-- Mirrors computeRollovers() in src/lib/data.ts:
--   * monthly/annual cycle settings with clamped start days
--   * mid-cycle budget_plans.effective_from starts at the next cycle boundary
--   * refunds count as negative spending; income/transfer are ignored
--   * soft-deleted transactions are ignored
--   * expense/refund rows matched to an independent activity tag + date range
--     are excluded from daily category budgets
--   * households.category_rollover_enabled toggle (0019)
--
-- PRECONDITIONS: 0001–0019 applied.
-- Idempotent; single transaction.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.households') is null then
    missing := array_append(missing, 'public.households');
  end if;
  if to_regclass('public.budget_plans') is null then
    missing := array_append(missing, 'public.budget_plans');
  end if;
  if to_regclass('public.budget_periods') is null then
    missing := array_append(missing, 'public.budget_periods');
  end if;
  if to_regclass('public.budget_instances') is null then
    missing := array_append(missing, 'public.budget_instances');
  end if;
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'public.transactions');
  end if;
  if to_regclass('public.transaction_tags') is null then
    missing := array_append(missing, 'public.transaction_tags');
  end if;
  if to_regclass('public.activities') is null then
    missing := array_append(missing, 'public.activities');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'households'
      and column_name = 'category_rollover_enabled'
  ) then
    missing := array_append(missing, 'households.category_rollover_enabled (0019)');
  end if;
  if to_regprocedure('public.is_household_member(uuid)') is null then
    missing := array_append(missing, 'public.is_household_member(uuid)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0020 前置检查失败：缺少对象 %。请先执行 0001–0019。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public._rollover_days_in_month(p_year int, p_month int)
returns int
language sql
immutable
as $$
  select extract(
    day from (
      make_date(p_year, p_month, 1)
      + interval '1 month'
      - interval '1 day'
    )
  )::int;
$$;

create or replace function public._rollover_make_date(
  p_year int,
  p_month int,
  p_day int
)
returns date
language sql
immutable
as $$
  select make_date(
    p_year,
    p_month,
    least(greatest(p_day, 1), public._rollover_days_in_month(p_year, p_month))
  );
$$;

create or replace function public._rollover_monthly_period(
  p_date date,
  p_start_day int
)
returns table (period_start date, period_end date)
language plpgsql
immutable
as $$
declare
  v_year int := extract(year from p_date)::int;
  v_month int := extract(month from p_date)::int;
  v_effective_day int := least(
    p_start_day,
    public._rollover_days_in_month(v_year, v_month)
  );
  v_end_year int;
  v_end_month int;
  v_start date;
begin
  if extract(day from p_date)::int < v_effective_day then
    v_month := v_month - 1;
    if v_month = 0 then
      v_month := 12;
      v_year := v_year - 1;
    end if;
  end if;

  v_start := public._rollover_make_date(v_year, v_month, p_start_day);
  v_end_year := extract(year from v_start)::int;
  v_end_month := extract(month from v_start)::int + 1;
  if v_end_month = 13 then
    v_end_month := 1;
    v_end_year := v_end_year + 1;
  end if;

  return query
  select v_start, public._rollover_make_date(v_end_year, v_end_month, p_start_day);
end;
$$;

create or replace function public._rollover_annual_period(
  p_date date,
  p_start_month int,
  p_start_day int
)
returns table (period_start date, period_end date)
language plpgsql
immutable
as $$
declare
  v_year int := extract(year from p_date)::int;
  v_candidate date := public._rollover_make_date(
    v_year,
    p_start_month,
    p_start_day
  );
  v_start date;
begin
  if p_date < v_candidate then
    v_start := public._rollover_make_date(v_year - 1, p_start_month, p_start_day);
  else
    v_start := v_candidate;
  end if;

  return query
  select
    v_start,
    public._rollover_make_date(
      extract(year from v_start)::int + 1,
      p_start_month,
      p_start_day
    );
end;
$$;

create or replace function public.get_category_rollovers(
  p_household_id uuid,
  p_anchor date
)
returns table (
  category_id uuid,
  carryover_cents bigint,
  monthly_available_cents bigint,
  annual_budget_cents bigint,
  annual_spent_cents bigint,
  annual_remaining_cents bigint,
  months_elapsed int,
  last_month_balance_cents bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cycle_day int;
  v_annual_start_month int;
  v_annual_start_day int;
  v_rollover_enabled boolean;
  v_month_start date;
  v_month_end date;
  v_year_start date;
  v_year_end date;
  v_prev_start date;
begin
  if auth.uid() is null or not public.is_household_member(p_household_id) then
    raise exception '无权查看该家庭的分类结转' using errcode = '42501';
  end if;

  select
    h.cycle_start_day,
    h.annual_start_month,
    h.annual_start_day,
    coalesce(h.category_rollover_enabled, true)
  into
    v_cycle_day,
    v_annual_start_month,
    v_annual_start_day,
    v_rollover_enabled
  from public.households h
  where h.id = p_household_id;

  if not found then
    return;
  end if;

  select mp.period_start, mp.period_end
  into v_month_start, v_month_end
  from public._rollover_monthly_period(p_anchor, v_cycle_day) mp;

  select ap.period_start, ap.period_end
  into v_year_start, v_year_end
  from public._rollover_annual_period(
    p_anchor,
    v_annual_start_month,
    v_annual_start_day
  ) ap;

  select pp.period_start
  into v_prev_start
  from public._rollover_monthly_period(
    (v_month_start - interval '1 month')::date,
    v_cycle_day
  ) pp;

  return query
  with snapshot as (
    select bp.id as period_id
    from public.budget_periods bp
    where bp.household_id = p_household_id
      and bp.kind = 'monthly'
      and bp.start_date = v_month_start
  ),
  budgets as (
    select bi.category_id, bi.amount_cents
    from public.budget_instances bi
    join snapshot s on s.period_id = bi.period_id
    where bi.scope = 'monthly_category'
      and bi.category_id is not null
  ),
  plan_starts as (
    select bp.category_id, min(bp.effective_from) as plan_start
    from public.budget_plans bp
    where bp.household_id = p_household_id
      and bp.scope = 'monthly_category'
      and bp.category_id is not null
      and bp.amount_cents > 0
    group by bp.category_id
  ),
  per_budget as (
    select
      b.category_id,
      b.amount_cents,
      ps.plan_start,
      case
        when ps.plan_start is not null and ps.plan_start > v_year_start
          then ps.plan_start
        else v_year_start
      end as start_date
    from budgets b
    left join plan_starts ps on ps.category_id = b.category_id
  ),
  initial_periods as (
    select
      pb.*,
      sp.period_start as initial_start,
      sp.period_end as initial_end
    from per_budget pb
    cross join lateral public._rollover_monthly_period(
      pb.start_date,
      v_cycle_day
    ) sp
  ),
  rounded_periods as (
    select
      ip.*,
      case
        when ip.plan_start is not null and ip.initial_start < ip.plan_start
          then (
            select np.period_start
            from public._rollover_monthly_period(ip.initial_end, v_cycle_day) np
          )
        else ip.initial_start
      end as start_period_start
    from initial_periods ip
  ),
  calc as (
    select
      rp.*,
      greatest(
        0,
        (extract(year from v_month_start)::int
          - extract(year from rp.start_period_start)::int) * 12
          + (extract(month from v_month_start)::int
            - extract(month from rp.start_period_start)::int)
      ) as months_elapsed,
      greatest(
        0,
        (extract(year from rp.start_period_start)::int
          - extract(year from v_year_start)::int) * 12
          + (extract(month from rp.start_period_start)::int
            - extract(month from v_year_start)::int)
      ) as start_offset
    from rounded_periods rp
    where rp.start_period_start < v_month_end
  ),
  calc2 as (
    select
      c.*,
      greatest(0, 12 - c.start_offset) as months_in_year,
      (c.months_elapsed > 0 and c.start_period_start <= v_prev_start)
        as has_previous_month
    from calc c
  ),
  sums as (
    select
      c.category_id,
      coalesce(
        sum(
          case
            when t.occurred_on < v_month_start then
              case
                when t.type = 'refund' then -t.amount_cents
                else t.amount_cents
              end
            else 0
          end
        ),
        0
      )::bigint as spent_before,
      coalesce(
        sum(
          case
            when c.has_previous_month
              and t.occurred_on >= v_prev_start
              and t.occurred_on < v_month_start then
              case
                when t.type = 'refund' then -t.amount_cents
                else t.amount_cents
              end
            else 0
          end
        ),
        0
      )::bigint as last_month_spent,
      coalesce(
        sum(
          case
            when t.occurred_on < v_month_end then
              case
                when t.type = 'refund' then -t.amount_cents
                else t.amount_cents
              end
            else 0
          end
        ),
        0
      )::bigint as annual_spent
    from calc2 c
    left join public.transactions t
      on t.household_id = p_household_id
      and t.category_id = c.category_id
      and t.deleted_at is null
      and t.type in ('expense', 'refund')
      and t.occurred_on >= c.start_period_start
      and not exists (
        select 1
        from public.activities a
        join public.transaction_tags tt
          on tt.tag_id = a.tag_id
          and tt.transaction_id = t.id
        where a.household_id = p_household_id
          and a.include_in_daily_budget = false
          and t.occurred_on between a.start_date and a.end_date
      )
    group by c.category_id
  ),
  results as (
    select
      c.category_id,
      c.amount_cents,
      c.months_elapsed,
      c.months_in_year,
      c.has_previous_month,
      s.spent_before,
      s.last_month_spent,
      s.annual_spent
    from calc2 c
    join sums s on s.category_id = c.category_id
  )
  select
    r.category_id,
    (
      case
        when v_rollover_enabled then
          r.months_elapsed::bigint * r.amount_cents - r.spent_before
        else 0::bigint
      end
    )::bigint as carryover_cents,
    (
      r.amount_cents
      + case
          when v_rollover_enabled then
            r.months_elapsed::bigint * r.amount_cents - r.spent_before
          else 0::bigint
        end
    )::bigint as monthly_available_cents,
    (r.amount_cents * r.months_in_year)::bigint as annual_budget_cents,
    r.annual_spent::bigint as annual_spent_cents,
    (r.amount_cents * r.months_in_year - r.annual_spent)::bigint
      as annual_remaining_cents,
    r.months_elapsed::int as months_elapsed,
    case
      when v_rollover_enabled and r.has_previous_month then
        (r.amount_cents - r.last_month_spent)::bigint
      else null::bigint
    end as last_month_balance_cents
  from results r;
end;
$$;

revoke all on function public._rollover_days_in_month(int, int) from public, anon, authenticated;
revoke all on function public._rollover_make_date(int, int, int) from public, anon, authenticated;
revoke all on function public._rollover_monthly_period(date, int) from public, anon, authenticated;
revoke all on function public._rollover_annual_period(date, int, int) from public, anon, authenticated;
revoke all on function public.get_category_rollovers(uuid, date) from public, anon;
grant execute on function public.get_category_rollovers(uuid, date) to authenticated, service_role;

commit;
