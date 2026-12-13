-- Startup/indexes used by the PWA.
--
-- loadMemberships() filters by user_id, which the (household_id, user_id)
-- primary key cannot serve. Budget plans are loaded per household and ordered
-- by effective date.

create index if not exists household_members_user_idx
  on public.household_members (user_id, status);

create index if not exists budget_plans_household_idx
  on public.budget_plans (household_id, effective_from);
