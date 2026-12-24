-- 0019: household-level category rollover switch.
-- Default true keeps the existing monthly category rollover behavior.
-- Turning it off means each month starts from the category's baseline budget;
-- annual budget/remaining statistics are still calculated.

alter table public.households
  add column if not exists category_rollover_enabled boolean not null default true;
