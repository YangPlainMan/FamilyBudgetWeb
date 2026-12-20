-- FamilyBudget-style household budget schema.
-- Run this migration in a Supabase project with Auth enabled.
-- This is intentionally a scaffold: deploy and RLS tests require project credentials.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id),
  currency text not null default 'CNY',
  cycle_start_day int not null default 1 check (cycle_start_day between 1 and 31),
  annual_start_month int not null default 1 check (annual_start_month between 1 and 12),
  annual_start_day int not null default 1 check (annual_start_day between 1 and 31),
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('invited', 'active', 'removed')),
  joined_at timestamptz,
  primary key (household_id, user_id)
);

create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  token text not null unique,
  role text not null default 'member' check (role in ('admin', 'member')),
  email text,
  created_by uuid not null references auth.users(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  parent_id uuid references public.categories(id) on delete set null,
  name text not null,
  kind text not null default 'expense' check (kind in ('expense', 'income')),
  icon text,
  created_at timestamptz not null default now(),
  unique (household_id, name)
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  currency text not null default 'CNY',
  created_at timestamptz not null default now(),
  unique (household_id, name)
);

create table if not exists public.budget_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope text not null check (scope in ('monthly_total', 'monthly_category', 'annual_total')),
  category_id uuid references public.categories(id) on delete cascade,
  amount_cents bigint not null check (amount_cents >= 0),
  effective_from date not null,
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (
    (scope = 'monthly_category' and category_id is not null) or
    (scope in ('monthly_total', 'annual_total') and category_id is null)
  )
);

create table if not exists public.budget_periods (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  kind text not null check (kind in ('monthly', 'annual')),
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now(),
  unique (household_id, kind, start_date),
  check (end_date > start_date)
);

create table if not exists public.budget_instances (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.budget_periods(id) on delete cascade,
  scope text not null check (scope in ('monthly_total', 'monthly_category', 'annual_total')),
  category_id uuid references public.categories(id) on delete cascade,
  amount_cents bigint not null check (amount_cents >= 0),
  source_plan_id uuid references public.budget_plans(id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (scope = 'monthly_category' and category_id is not null) or
    (scope in ('monthly_total', 'annual_total') and category_id is null)
  )
);

create unique index if not exists budget_instances_unique_scope
  on public.budget_instances (period_id, scope, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  paid_by uuid references auth.users(id),
  type text not null check (type in ('expense', 'income', 'transfer', 'refund')),
  amount_cents bigint not null check (amount_cents >= 0),
  category_id uuid references public.categories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  occurred_at timestamptz not null,
  occurred_on date not null,
  note text not null default '',
  visibility text not null default 'household' check (visibility in ('household', 'private')),
  version bigint not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists transactions_household_date
  on public.transactions (household_id, occurred_on);

create table if not exists public.budget_alerts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  budget_id uuid not null references public.budget_instances(id) on delete cascade,
  period_id uuid not null references public.budget_periods(id) on delete cascade,
  threshold text not null default 'exhausted' check (threshold in ('warning', 'exhausted')),
  fired_at timestamptz not null default now(),
  trigger_transaction_id uuid references public.transactions(id) on delete set null,
  unique (budget_id, period_id, threshold)
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  actor_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Membership helpers. SECURITY DEFINER avoids recursive RLS evaluation.
create or replace function public.is_household_member(target_household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where household_id = target_household
      and user_id = auth.uid()
      and status = 'active'
  );
$$;

create or replace function public.is_household_admin(target_household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where household_id = target_household
      and user_id = auth.uid()
      and status = 'active'
      and role in ('owner', 'admin')
  );
$$;

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.categories enable row level security;
alter table public.accounts enable row level security;
alter table public.budget_plans enable row level security;
alter table public.budget_periods enable row level security;
alter table public.budget_instances enable row level security;
alter table public.transactions enable row level security;
alter table public.budget_alerts enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles read own" on public.profiles
  for select using (id = auth.uid());
create policy "profiles update own" on public.profiles
  for update using (id = auth.uid());

create policy "households read members" on public.households
  for select using (public.is_household_member(id));
create policy "households insert owner" on public.households
  for insert with check (owner_id = auth.uid());
create policy "households update admin" on public.households
  for update using (public.is_household_admin(id));
create policy "households delete owner" on public.households
  for delete using (owner_id = auth.uid());

create policy "members read household" on public.household_members
  for select using (public.is_household_member(household_id));
create policy "members insert self invitation" on public.household_members
  for insert with check (user_id = auth.uid() or public.is_household_admin(household_id));
create policy "members update admin" on public.household_members
  for update using (public.is_household_admin(household_id));
create policy "members delete admin" on public.household_members
  for delete using (public.is_household_admin(household_id));

create policy "invites read admin" on public.household_invites
  for select using (public.is_household_admin(household_id));
create policy "invites insert admin" on public.household_invites
  for insert with check (public.is_household_admin(household_id) and created_by = auth.uid());
create policy "invites update admin" on public.household_invites
  for update using (public.is_household_admin(household_id));

create policy "categories read members" on public.categories
  for select using (public.is_household_member(household_id));
create policy "categories write admin" on public.categories
  for all using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy "accounts read members" on public.accounts
  for select using (public.is_household_member(household_id));
create policy "accounts write admin" on public.accounts
  for all using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy "budget plans read members" on public.budget_plans
  for select using (public.is_household_member(household_id));
create policy "budget plans write admin" on public.budget_plans
  for all using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy "budget periods read members" on public.budget_periods
  for select using (public.is_household_member(household_id));
create policy "budget periods write admin" on public.budget_periods
  for all using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy "budget instances read members" on public.budget_instances
  for select using (
    exists (
      select 1 from public.budget_periods p
      where p.id = period_id and public.is_household_member(p.household_id)
    )
  );
create policy "budget instances write admin" on public.budget_instances
  for all using (
    exists (
      select 1 from public.budget_periods p
      where p.id = period_id and public.is_household_admin(p.household_id)
    )
  )
  with check (
    exists (
      select 1 from public.budget_periods p
      where p.id = period_id and public.is_household_admin(p.household_id)
    )
  );

create policy "transactions read household or own private" on public.transactions
  for select using (
    public.is_household_member(household_id)
    and (visibility = 'household' or created_by = auth.uid() or paid_by = auth.uid())
  );
create policy "transactions insert member" on public.transactions
  for insert with check (
    public.is_household_member(household_id)
    and created_by = auth.uid()
  );
create policy "transactions update creator or admin" on public.transactions
  for update using (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  );
create policy "transactions delete creator or admin" on public.transactions
  for delete using (
    public.is_household_member(household_id)
    and (created_by = auth.uid() or public.is_household_admin(household_id))
  );

create policy "alerts read members" on public.budget_alerts
  for select using (public.is_household_member(household_id));
create policy "alerts write admin" on public.budget_alerts
  for all using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy "audit read admin" on public.audit_logs
  for select using (public.is_household_admin(household_id));

-- Invite acceptance should be implemented as a SECURITY DEFINER RPC in a later
-- migration, after deciding email verification and invite expiry policy.
