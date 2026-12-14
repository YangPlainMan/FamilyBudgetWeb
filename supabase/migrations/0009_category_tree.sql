-- 0009_category_tree.sql
-- Household-shared two-level category taxonomy.
--
-- PRECONDITIONS
--   * 0004..0008 have been applied and public.categories already exists with
--     id / household_id / name / kind / icon (and its existing unique
--     constraint on (household_id, name)).
--   * public.is_household_admin(uuid) exists and is usable from RLS.
--   * categories.kind is text-with-CHECK or an enum. The script detects an
--     enum and casts text literals accordingly.
--
-- WHAT THIS SCRIPT DOES
--   1. Adds parent_id / display_name / color / sort_order / archived_at.
--   2. Backfills display_name/color/sort_order and makes display_name NOT NULL.
--   3. Adds FK/CHECK constraints and the two tree indexes.
--   4. For each household that is not yet migrated (no `__tpl.*` or
--      `__system.*` row and no legacy bucket), creates one read-only 未细分
--      legacy parent per kind and reparents pre-existing roots under it.
--      `__system.*`, `__tpl.*` and `__custom.*` roots are never reparented.
--      It never changes category UUIDs, names, or transaction/budget FKs.
--   5. Inserts the approved template for every existing household. Existing
--      rows are never overwritten (idempotent by household_id + name).
--   6. Creates public.seed_default_categories(uuid) for new households and the
--      "应用推荐分类" action.
--   7. Resets RLS policies on public.categories only.
--   8. Installs the categories_tree_guard trigger.
--   9. Adds categories to the supabase_realtime publication.
--
-- THIS SCRIPT DOES NOT WRITE transactions / budget_plans / budget_instances /
-- budget_periods. It only reads them in the delete guard and verification
-- fingerprints.
--
-- MANUAL APPLICATION (the app must not be deployed before this succeeds)
--   Supabase Dashboard -> SQL Editor -> paste this whole file -> Run.
--   Or: supabase db push (after reviewing the diff).
--   Re-running is safe: the legacy reparent step skips households that
--   already have `__tpl.*`/`__system.*` rows, never reparents `__custom.*`
--   roots, and the template insert only adds missing household_id+name rows
--   without overwriting renames/archive state.
--
-- VERIFICATION / INTROSPECTION (read-only; run after applying)
--   -- columns
--   select column_name, data_type, is_nullable, column_default
--   from information_schema.columns
--   where table_schema = 'public' and table_name = 'categories'
--   order by ordinal_position;
--
--   -- constraints (FK / checks / existing unique)
--   select conname, contype, pg_get_constraintdef(oid) as definition
--   from pg_constraint
--   where conrelid = 'public.categories'::regclass
--   order by conname;
--
--   -- indexes
--   select indexname, indexdef from pg_indexes
--   where schemaname = 'public' and tablename = 'categories'
--   order by indexname;
--
--   -- policies
--   select polname, polcmd,
--          pg_get_expr(polqual, polrelid) as using_expression,
--          pg_get_expr(polwithcheck, polrelid) as check_expression
--   from pg_policy
--   where polrelid = 'public.categories'::regclass
--   order by polname;
--
--   -- is_household_admin signature used by policies/trigger
--   select n.nspname, p.proname,
--          pg_get_function_identity_arguments(p.oid) as arguments
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where p.proname = 'is_household_admin';
--
--   -- null / shape counts
--   select
--     count(*) as total,
--     count(*) filter (where parent_id is null) as roots,
--     count(*) filter (where parent_id is not null) as leaves,
--     count(*) filter (where archived_at is not null) as archived,
--     count(*) filter (where display_name is null) as null_display_name,
--     count(*) filter (where color is null) as null_color
--   from public.categories;
--
--   -- per-household template/legacy counts
--   select household_id, kind,
--     count(*) filter (where name like '__tpl.parent.%') as template_parents,
--     count(*) filter (where name like '__tpl.leaf.%') as template_leaves,
--     count(*) filter (where name like '__system.legacy.%') as legacy_parents
--   from public.categories
--   group by household_id, kind
--   order by household_id, kind;
--
-- PRE/POST FINGERPRINTS (run before and after; values must be identical)
--   select count(*) as rows,
--          coalesce(sum(amount_cents), 0) as amount_sum,
--          count(category_id) as with_category,
--          md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
--                         ',' order by id)) as fingerprint
--   from public.transactions
--   where household_id = '<HOUSEHOLD_ID>';
--
--   select count(*) as rows,
--          coalesce(sum(amount_cents), 0) as amount_sum,
--          count(category_id) as with_category,
--          md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
--                         ',' order by id)) as fingerprint
--   from public.budget_plans
--   where household_id = '<HOUSEHOLD_ID>';
--
--   select count(*) as rows,
--          coalesce(sum(amount_cents), 0) as amount_sum,
--          count(category_id) as with_category,
--          md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
--                         ',' order by id)) as fingerprint
--   from public.budget_instances bi
--   join public.budget_periods bp on bp.id = bi.period_id
--   where bp.household_id = '<HOUSEHOLD_ID>';

begin;

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------

alter table public.categories enable row level security;

alter table public.categories
  add column if not exists parent_id uuid,
  add column if not exists display_name text,
  add column if not exists color text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists archived_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Backfill existing rows
-- ---------------------------------------------------------------------------

update public.categories
set display_name = case name
  when 'Dining' then '吃饭'
  when 'Beverage' then '饮料'
  when 'Fruit' then '水果'
  when 'Snack' then '零食'
  when 'Daily Use' then '日常用品'
  when 'Traffic' then '交通'
  when 'Recreation' then '娱乐'
  when 'Clothing' then '服饰'
  when 'Housing' then '居住'
  when 'Digital' then '数码'
  when 'Learn' then '学习'
  when 'Medicine' then '医疗'
  when 'Beauty' then '美容'
  when 'Shopping' then '购物'
  when 'Gift' then '礼物'
  when 'Others' then '其他'
  when 'Salary' then '工资'
  when 'Bonus' then '奖金'
  when 'Red Packet' then '红包'
  when 'Investment' then '理财收益'
  when 'Refund' then '退款'
  when 'Other Income' then '其他收入'
  else name
end
where display_name is null or btrim(display_name) = '';

alter table public.categories alter column display_name set not null;

update public.categories
set color = case name
  when 'Dining' then '#F3C6C2'
  when 'Beverage' then '#C9D8F0'
  when 'Fruit' then '#F6D7A7'
  when 'Snack' then '#F7C6C7'
  when 'Daily Use' then '#F3D3CF'
  when 'Traffic' then '#BFD2F0'
  when 'Recreation' then '#F6E2A6'
  when 'Clothing' then '#C9D6EF'
  when 'Housing' then '#BFE0C6'
  when 'Digital' then '#C8E2EA'
  when 'Learn' then '#C9D8F0'
  when 'Medicine' then '#F4C3C3'
  when 'Beauty' then '#F2C9D8'
  when 'Shopping' then '#BFE0C6'
  when 'Gift' then '#F3C6C2'
  when 'Others' then '#D9D9CC'
  when 'Salary' then '#BFE0C6'
  when 'Bonus' then '#F6E2A6'
  when 'Red Packet' then '#F3C6C2'
  when 'Investment' then '#BFD2F0'
  when 'Refund' then '#C9E2EA'
  when 'Other Income' then '#D9D9CC'
  else '#E8E8D8'
end
where color is null or color = '';

-- Keep the CHECK constraint satisfiable even if color already existed.
update public.categories
set color = '#E8E8D8'
where color is not null and color !~ '^#[0-9A-Fa-f]{6}$';

update public.categories
set sort_order = case name
  when 'Dining' then 0
  when 'Beverage' then 1
  when 'Fruit' then 2
  when 'Snack' then 3
  when 'Daily Use' then 4
  when 'Traffic' then 5
  when 'Recreation' then 6
  when 'Clothing' then 7
  when 'Housing' then 8
  when 'Digital' then 9
  when 'Learn' then 10
  when 'Medicine' then 11
  when 'Beauty' then 12
  when 'Shopping' then 13
  when 'Gift' then 14
  when 'Others' then 15
  when 'Salary' then 0
  when 'Bonus' then 1
  when 'Red Packet' then 2
  when 'Investment' then 3
  when 'Refund' then 4
  when 'Other Income' then 5
  else sort_order
end
where sort_order = 0;

update public.categories set sort_order = 0 where sort_order is null;
alter table public.categories alter column sort_order set default 0;
alter table public.categories alter column sort_order set not null;

-- ---------------------------------------------------------------------------
-- 3. Constraints and indexes
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.categories'::regclass
      and conname = 'categories_parent_id_fkey'
  ) then
    alter table public.categories
      add constraint categories_parent_id_fkey
      foreign key (parent_id) references public.categories(id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.categories'::regclass
      and conname = 'categories_color_format_check'
  ) then
    alter table public.categories
      add constraint categories_color_format_check
      check (color is null or color ~ '^#[0-9A-Fa-f]{6}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.categories'::regclass
      and conname = 'categories_sort_order_check'
  ) then
    alter table public.categories
      add constraint categories_sort_order_check
      check (sort_order >= 0);
  end if;
end $$;

create index if not exists categories_household_parent_sort_idx
  on public.categories (household_id, parent_id, sort_order);

create index if not exists categories_active_kind_sort_idx
  on public.categories (household_id, kind, sort_order)
  where archived_at is null;

-- NOTE: the existing (household_id, name) uniqueness is kept. Sibling
-- display_name uniqueness is enforced by the UI, not a DB index, because the
-- legacy backfill may legitimately contain duplicate labels.

-- ---------------------------------------------------------------------------
-- 4. Legacy 未细分 parents + reparent pre-existing roots
-- ---------------------------------------------------------------------------

do $$
declare
  household_row record;
  kind_value text;
  legacy_name text;
  legacy_id uuid;
  kind_type text;
  kind_expr text;
begin
  select format('%I.%I', n.nspname, t.typname)
  into kind_type
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  join pg_namespace n on n.oid = t.typnamespace
  where a.attrelid = 'public.categories'::regclass
    and a.attname = 'kind'
    and not a.attisdropped
    and t.typtype = 'e';

  kind_expr := case
    when kind_type is null then '$3::text'
    else '$3::' || kind_type
  end;

  for household_row in select id from public.households loop
    -- "Not yet migrated" gate. Step 5 inserts the template after this block,
    -- so on the first run no household has `__tpl.*` rows. On a re-run this
    -- skips every already-migrated household (including households created
    -- after the first run) and therefore never touches `__custom.<uuid>`
    -- parents added in CategorySettings. An existing legacy bucket also
    -- marks the household as already handled.
    if exists (
      select 1 from public.categories c
      where c.household_id = household_row.id
        and (
          left(c.name, 6) = '__tpl.'
          or left(c.name, 9) = '__system.'
        )
    ) then
      continue;
    end if;

    foreach kind_value in array array['expense', 'income'] loop
      legacy_name := '__system.legacy.' || kind_value;

      execute format(
        'insert into public.categories
           (household_id, name, kind, icon, display_name, color, sort_order)
         select $1, $2, %s, $4, $5, $6, $7
         where not exists (
           select 1 from public.categories c
           where c.household_id = $1 and c.name = $2
         )',
        kind_expr
      )
      using household_row.id, legacy_name, kind_value, '🗂️', '未细分',
            '#D9D9CC', 100000;

      select c.id into legacy_id
      from public.categories c
      where c.household_id = household_row.id and c.name = legacy_name;

      if legacy_id is not null then
        update public.categories c
        set parent_id = legacy_id
        where c.household_id = household_row.id
          and c.kind::text = kind_value
          and c.parent_id is null
          and c.id <> legacy_id
          and left(c.name, 9) <> '__system.'
          and left(c.name, 6) <> '__tpl.'
          and left(c.name, 9) <> '__custom.';
      end if;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Approved template for every existing household
--    (after legacy reparenting so template rows are not absorbed)
-- ---------------------------------------------------------------------------

do $$
declare
  kind_type text;
  kind_expr text;
begin
  select format('%I.%I', n.nspname, t.typname)
  into kind_type
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  join pg_namespace n on n.oid = t.typnamespace
  where a.attrelid = 'public.categories'::regclass
    and a.attname = 'kind'
    and not a.attisdropped
    and t.typtype = 'e';

  kind_expr := case
    when kind_type is null then 'v.kind::text'
    else 'v.kind::' || kind_type
  end;

  execute format($sql$
    insert into public.categories
      (household_id, name, kind, icon, display_name, color, sort_order, parent_id)
    select h.id, v.name, %s, v.icon, v.display_name, v.color, v.sort_order, null
    from public.households h
    cross join (values
      ('__tpl.parent.dining', 'expense', '🍚', '餐饮', '#F3C6C2', 0),
      ('__tpl.parent.social', 'expense', '🎉', '人情社交', '#F6D7A7', 1),
      ('__tpl.parent.daily', 'expense', '🧻', '生活日用', '#F3D3CF', 2),
      ('__tpl.parent.shopping', 'expense', '🛍️', '购物', '#BFE0C6', 3),
      ('__tpl.parent.transport', 'expense', '🚗', '交通', '#BFD2F0', 4),
      ('__tpl.parent.housing', 'expense', '🏠', '居住', '#BFE0C6', 5),
      ('__tpl.parent.telecom', 'expense', '📶', '通讯订阅', '#C8E2EA', 6),
      ('__tpl.parent.health', 'expense', '💊', '医疗健康', '#F4C3C3', 7),
      ('__tpl.parent.education', 'expense', '📚', '学习教育', '#C9D8F0', 8),
      ('__tpl.parent.travel', 'expense', '🧳', '旅行住宿', '#F6E2A6', 9),
      ('__tpl.parent.beauty', 'expense', '✨', '美容个护', '#F2C9D8', 10),
      ('__tpl.parent.fitness', 'expense', '🏃', '运动健身', '#BFD2F0', 11),
      ('__tpl.parent.pets', 'expense', '🐾', '宠物', '#F6D7A7', 12),
      ('__tpl.parent.parenting', 'expense', '🍼', '育儿母婴', '#F3C6C2', 13),
      ('__tpl.parent.finance', 'expense', '💳', '金融费用', '#D9D9CC', 14),
      ('__tpl.parent.donation', 'expense', '🤝', '捐赠', '#F3D3CF', 15),
      ('__tpl.parent.other', 'expense', '⋯', '其他', '#D9D9CC', 16),
      ('__tpl.parent.work', 'income', '💰', '工作收入', '#BFE0C6', 0),
      ('__tpl.parent.investment', 'income', '📈', '理财收入', '#BFD2F0', 1),
      ('__tpl.parent.gift-income', 'income', '🧧', '人情收入', '#F7C6C7', 2),
      ('__tpl.parent.other-income', 'income', '➕', '其他收入', '#D9D9CC', 3)
    ) as v(name, kind, icon, display_name, color, sort_order)
    where not exists (
      select 1 from public.categories c
      where c.household_id = h.id and c.name = v.name
    )
  $sql$, kind_expr);

  -- Leaves inherit kind from their parent row, so no enum/text cast is needed.
  insert into public.categories
    (household_id, name, kind, icon, display_name, color, sort_order, parent_id)
  select h.id, v.name, p.kind, v.icon, v.display_name, v.color, v.sort_order, p.id
  from public.households h
  cross join (values
    ('__tpl.leaf.home-cooking', '__tpl.parent.dining', '🍳', '在家做饭', '#F3C6C2', 0),
    ('__tpl.leaf.eating-out', '__tpl.parent.dining', '🍽️', '外出吃饭', '#F7C6C7', 1),
    ('__tpl.leaf.drinks', '__tpl.parent.dining', '🧋', '饮品', '#C9D8F0', 2),
    ('__tpl.leaf.alcohol', '__tpl.parent.dining', '🍷', '酒类', '#F2C9D8', 3),
    ('__tpl.leaf.hosting', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0),
    ('__tpl.leaf.holiday-gifts', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1),
    ('__tpl.leaf.cash-gifts', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2),
    ('__tpl.leaf.consumables', '__tpl.parent.daily', '🧴', '日用消耗', '#F3D3CF', 0),
    ('__tpl.leaf.home-goods', '__tpl.parent.daily', '🛋️', '家居用品', '#BFE0C6', 1),
    ('__tpl.leaf.apparel', '__tpl.parent.shopping', '👗', '服饰鞋包', '#C9D6EF', 0),
    ('__tpl.leaf.electronics', '__tpl.parent.shopping', '📱', '数码家电', '#C8E2EA', 1),
    ('__tpl.leaf.other-shopping', '__tpl.parent.shopping', '🛒', '其他购物', '#BFE0C6', 2),
    ('__tpl.leaf.commute', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0),
    ('__tpl.leaf.long-distance', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1),
    ('__tpl.leaf.travel-fun', '__tpl.parent.transport', '🎡', '出行娱乐', '#F6E2A6', 2),
    ('__tpl.leaf.rent-mortgage', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0),
    ('__tpl.leaf.utilities', '__tpl.parent.housing', '💡', '水电燃气', '#F6E2A6', 1),
    ('__tpl.leaf.maintenance', '__tpl.parent.housing', '🔧', '物业维修', '#D9D9CC', 2),
    ('__tpl.leaf.phone-broadband', '__tpl.parent.telecom', '☎️', '话费宽带', '#C8E2EA', 0),
    ('__tpl.leaf.subscriptions', '__tpl.parent.telecom', '🔁', '会员订阅', '#C9D8F0', 1),
    ('__tpl.leaf.outpatient', '__tpl.parent.health', '🏥', '门诊药品', '#F4C3C3', 0),
    ('__tpl.leaf.insurance', '__tpl.parent.health', '🩺', '体检保险', '#C9E2EA', 1),
    ('__tpl.leaf.books-courses', '__tpl.parent.education', '📖', '书籍课程', '#C9D8F0', 0),
    ('__tpl.leaf.tuition', '__tpl.parent.education', '🎓', '学费培训', '#C9D6EF', 1),
    ('__tpl.leaf.hotel', '__tpl.parent.travel', '🏨', '酒店住宿', '#F6E2A6', 0),
    ('__tpl.leaf.tickets', '__tpl.parent.travel', '🎫', '景点门票', '#F3D3CF', 1),
    ('__tpl.leaf.skincare', '__tpl.parent.beauty', '💄', '美容护肤', '#F2C9D8', 0),
    ('__tpl.leaf.haircut', '__tpl.parent.beauty', '💇', '理发美发', '#F7C6C7', 1),
    ('__tpl.leaf.gym', '__tpl.parent.fitness', '🏋️', '健身会员', '#BFD2F0', 0),
    ('__tpl.leaf.gear', '__tpl.parent.fitness', '👟', '运动装备', '#C9D8F0', 1),
    ('__tpl.leaf.pet-food', '__tpl.parent.pets', '🦴', '宠物食品', '#F6D7A7', 0),
    ('__tpl.leaf.pet-medical', '__tpl.parent.pets', '🐕‍🦺', '宠物医疗', '#F4C3C3', 1),
    ('__tpl.leaf.baby-supplies', '__tpl.parent.parenting', '🧸', '母婴用品', '#F3C6C2', 0),
    ('__tpl.leaf.parenting-edu', '__tpl.parent.parenting', '👶', '育儿教育', '#C9D8F0', 1),
    ('__tpl.leaf.fees', '__tpl.parent.finance', '🧾', '手续费', '#D9D9CC', 0),
    ('__tpl.leaf.interest-tax', '__tpl.parent.finance', '🏦', '利息税费', '#C9D6EF', 1),
    ('__tpl.leaf.donation', '__tpl.parent.donation', '❤️', '捐赠', '#F3D3CF', 0),
    ('__tpl.leaf.other-expense', '__tpl.parent.other', '🏷️', '其他支出', '#D9D9CC', 0),
    ('__tpl.leaf.salary', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0),
    ('__tpl.leaf.bonus', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1),
    ('__tpl.leaf.investment-return', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0),
    ('__tpl.leaf.red-packet', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0),
    ('__tpl.leaf.gift-money', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1),
    ('__tpl.leaf.refund', '__tpl.parent.other-income', '↩️', '退款', '#C9E2EA', 0),
    ('__tpl.leaf.other-income-leaf', '__tpl.parent.other-income', '➕', '其他收入', '#D9D9CC', 1)
  ) as v(name, parent_name, icon, display_name, color, sort_order)
  join public.categories p
    on p.household_id = h.id
   and p.name = v.parent_name
   and p.parent_id is null
   and p.archived_at is null
  where not exists (
    select 1 from public.categories c
    where c.household_id = h.id and c.name = v.name
  );
end $$;

-- ---------------------------------------------------------------------------
-- 6. Guarded RPC for new households and "应用推荐分类"
-- ---------------------------------------------------------------------------

create or replace function public.seed_default_categories(p_household uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  kind_type text;
  kind_expr text;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.household_members hm
    where hm.household_id = p_household
      and hm.user_id = auth.uid()
      and hm.status = 'active'
      and hm.role in ('owner', 'admin')
  ) then
    raise exception '只有家庭所有者/管理员可以应用推荐分类';
  end if;

  -- The trigger allows reserved `__tpl.*` names only inside this server-side
  -- seeding transaction.
  perform set_config('familybudget.template_seed', 'on', true);

  select format('%I.%I', n.nspname, t.typname)
  into kind_type
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  join pg_namespace n on n.oid = t.typnamespace
  where a.attrelid = 'public.categories'::regclass
    and a.attname = 'kind'
    and not a.attisdropped
    and t.typtype = 'e';

  kind_expr := case
    when kind_type is null then 'v.kind::text'
    else 'v.kind::' || kind_type
  end;

  execute format($sql$
    insert into public.categories
      (household_id, name, kind, icon, display_name, color, sort_order, parent_id)
    select $1, v.name, %s, v.icon, v.display_name, v.color, v.sort_order, null
    from (values
      ('__tpl.parent.dining', 'expense', '🍚', '餐饮', '#F3C6C2', 0),
      ('__tpl.parent.social', 'expense', '🎉', '人情社交', '#F6D7A7', 1),
      ('__tpl.parent.daily', 'expense', '🧻', '生活日用', '#F3D3CF', 2),
      ('__tpl.parent.shopping', 'expense', '🛍️', '购物', '#BFE0C6', 3),
      ('__tpl.parent.transport', 'expense', '🚗', '交通', '#BFD2F0', 4),
      ('__tpl.parent.housing', 'expense', '🏠', '居住', '#BFE0C6', 5),
      ('__tpl.parent.telecom', 'expense', '📶', '通讯订阅', '#C8E2EA', 6),
      ('__tpl.parent.health', 'expense', '💊', '医疗健康', '#F4C3C3', 7),
      ('__tpl.parent.education', 'expense', '📚', '学习教育', '#C9D8F0', 8),
      ('__tpl.parent.travel', 'expense', '🧳', '旅行住宿', '#F6E2A6', 9),
      ('__tpl.parent.beauty', 'expense', '✨', '美容个护', '#F2C9D8', 10),
      ('__tpl.parent.fitness', 'expense', '🏃', '运动健身', '#BFD2F0', 11),
      ('__tpl.parent.pets', 'expense', '🐾', '宠物', '#F6D7A7', 12),
      ('__tpl.parent.parenting', 'expense', '🍼', '育儿母婴', '#F3C6C2', 13),
      ('__tpl.parent.finance', 'expense', '💳', '金融费用', '#D9D9CC', 14),
      ('__tpl.parent.donation', 'expense', '🤝', '捐赠', '#F3D3CF', 15),
      ('__tpl.parent.other', 'expense', '⋯', '其他', '#D9D9CC', 16),
      ('__tpl.parent.work', 'income', '💰', '工作收入', '#BFE0C6', 0),
      ('__tpl.parent.investment', 'income', '📈', '理财收入', '#BFD2F0', 1),
      ('__tpl.parent.gift-income', 'income', '🧧', '人情收入', '#F7C6C7', 2),
      ('__tpl.parent.other-income', 'income', '➕', '其他收入', '#D9D9CC', 3)
    ) as v(name, kind, icon, display_name, color, sort_order)
    where not exists (
      select 1 from public.categories c
      where c.household_id = $1 and c.name = v.name
    )
  $sql$, kind_expr) using p_household;

  insert into public.categories
    (household_id, name, kind, icon, display_name, color, sort_order, parent_id)
  select p_household, v.name, p.kind, v.icon, v.display_name, v.color, v.sort_order, p.id
  from public.categories p
  cross join (values
    ('__tpl.leaf.home-cooking', '__tpl.parent.dining', '🍳', '在家做饭', '#F3C6C2', 0),
    ('__tpl.leaf.eating-out', '__tpl.parent.dining', '🍽️', '外出吃饭', '#F7C6C7', 1),
    ('__tpl.leaf.drinks', '__tpl.parent.dining', '🧋', '饮品', '#C9D8F0', 2),
    ('__tpl.leaf.alcohol', '__tpl.parent.dining', '🍷', '酒类', '#F2C9D8', 3),
    ('__tpl.leaf.hosting', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0),
    ('__tpl.leaf.holiday-gifts', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1),
    ('__tpl.leaf.cash-gifts', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2),
    ('__tpl.leaf.consumables', '__tpl.parent.daily', '🧴', '日用消耗', '#F3D3CF', 0),
    ('__tpl.leaf.home-goods', '__tpl.parent.daily', '🛋️', '家居用品', '#BFE0C6', 1),
    ('__tpl.leaf.apparel', '__tpl.parent.shopping', '👗', '服饰鞋包', '#C9D6EF', 0),
    ('__tpl.leaf.electronics', '__tpl.parent.shopping', '📱', '数码家电', '#C8E2EA', 1),
    ('__tpl.leaf.other-shopping', '__tpl.parent.shopping', '🛒', '其他购物', '#BFE0C6', 2),
    ('__tpl.leaf.commute', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0),
    ('__tpl.leaf.long-distance', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1),
    ('__tpl.leaf.travel-fun', '__tpl.parent.transport', '🎡', '出行娱乐', '#F6E2A6', 2),
    ('__tpl.leaf.rent-mortgage', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0),
    ('__tpl.leaf.utilities', '__tpl.parent.housing', '💡', '水电燃气', '#F6E2A6', 1),
    ('__tpl.leaf.maintenance', '__tpl.parent.housing', '🔧', '物业维修', '#D9D9CC', 2),
    ('__tpl.leaf.phone-broadband', '__tpl.parent.telecom', '☎️', '话费宽带', '#C8E2EA', 0),
    ('__tpl.leaf.subscriptions', '__tpl.parent.telecom', '🔁', '会员订阅', '#C9D8F0', 1),
    ('__tpl.leaf.outpatient', '__tpl.parent.health', '🏥', '门诊药品', '#F4C3C3', 0),
    ('__tpl.leaf.insurance', '__tpl.parent.health', '🩺', '体检保险', '#C9E2EA', 1),
    ('__tpl.leaf.books-courses', '__tpl.parent.education', '📖', '书籍课程', '#C9D8F0', 0),
    ('__tpl.leaf.tuition', '__tpl.parent.education', '🎓', '学费培训', '#C9D6EF', 1),
    ('__tpl.leaf.hotel', '__tpl.parent.travel', '🏨', '酒店住宿', '#F6E2A6', 0),
    ('__tpl.leaf.tickets', '__tpl.parent.travel', '🎫', '景点门票', '#F3D3CF', 1),
    ('__tpl.leaf.skincare', '__tpl.parent.beauty', '💄', '美容护肤', '#F2C9D8', 0),
    ('__tpl.leaf.haircut', '__tpl.parent.beauty', '💇', '理发美发', '#F7C6C7', 1),
    ('__tpl.leaf.gym', '__tpl.parent.fitness', '🏋️', '健身会员', '#BFD2F0', 0),
    ('__tpl.leaf.gear', '__tpl.parent.fitness', '👟', '运动装备', '#C9D8F0', 1),
    ('__tpl.leaf.pet-food', '__tpl.parent.pets', '🦴', '宠物食品', '#F6D7A7', 0),
    ('__tpl.leaf.pet-medical', '__tpl.parent.pets', '🐕‍🦺', '宠物医疗', '#F4C3C3', 1),
    ('__tpl.leaf.baby-supplies', '__tpl.parent.parenting', '🧸', '母婴用品', '#F3C6C2', 0),
    ('__tpl.leaf.parenting-edu', '__tpl.parent.parenting', '👶', '育儿教育', '#C9D8F0', 1),
    ('__tpl.leaf.fees', '__tpl.parent.finance', '🧾', '手续费', '#D9D9CC', 0),
    ('__tpl.leaf.interest-tax', '__tpl.parent.finance', '🏦', '利息税费', '#C9D6EF', 1),
    ('__tpl.leaf.donation', '__tpl.parent.donation', '❤️', '捐赠', '#F3D3CF', 0),
    ('__tpl.leaf.other-expense', '__tpl.parent.other', '🏷️', '其他支出', '#D9D9CC', 0),
    ('__tpl.leaf.salary', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0),
    ('__tpl.leaf.bonus', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1),
    ('__tpl.leaf.investment-return', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0),
    ('__tpl.leaf.red-packet', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0),
    ('__tpl.leaf.gift-money', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1),
    ('__tpl.leaf.refund', '__tpl.parent.other-income', '↩️', '退款', '#C9E2EA', 0),
    ('__tpl.leaf.other-income-leaf', '__tpl.parent.other-income', '➕', '其他收入', '#D9D9CC', 1)
  ) as v(name, parent_name, icon, display_name, color, sort_order)
  where p.household_id = p_household
    and p.name = v.parent_name
    and p.parent_id is null
    and p.archived_at is null
    and not exists (
      select 1 from public.categories c
      where c.household_id = p_household and c.name = v.name
    );
end;
$function$;

revoke all on function public.seed_default_categories(uuid) from public;
grant execute on function public.seed_default_categories(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. RLS policies on public.categories only
-- ---------------------------------------------------------------------------

do $$
declare
  policy_record record;
begin
  for policy_record in
    select polname
    from pg_policy
    where polrelid = 'public.categories'::regclass
  loop
    execute format(
      'drop policy if exists %I on public.categories',
      policy_record.polname
    );
  end loop;
end $$;

create policy "categories read household" on public.categories
  for select using (
    exists (
      select 1
      from public.household_members hm
      where hm.household_id = categories.household_id
        and hm.user_id = auth.uid()
        and hm.status = 'active'
    )
  );

create policy "categories insert admin" on public.categories
  for insert with check (public.is_household_admin(household_id));

create policy "categories update admin" on public.categories
  for update using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

-- No DELETE policy: clients archive instead. Service/migration writes bypass
-- RLS and are still constrained by the trigger below.

-- ---------------------------------------------------------------------------
-- 8. Tree guard trigger
-- ---------------------------------------------------------------------------

create or replace function public.categories_tree_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_row public.categories%rowtype;
begin
  if tg_op = 'DELETE' then
    -- Referenced deletes are rejected even for service/migration writes.
    if exists (select 1 from public.transactions where category_id = old.id)
       or exists (select 1 from public.budget_plans where category_id = old.id)
       or exists (select 1 from public.budget_instances where category_id = old.id)
       or exists (select 1 from public.categories where parent_id = old.id)
    then
      raise exception '分类仍被流水、预算或子分类引用，不能删除';
    end if;

    if auth.uid() is not null then
      raise exception '分类不能删除，请使用归档';
    end if;

    return old;
  end if;

  -- Migration/service writes have no end-user JWT.
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_household_admin(new.household_id) then
    raise exception '只有家庭所有者/管理员可以修改分类';
  end if;

  -- Both reserved prefixes are server-owned. seed_default_categories marks its
  -- transaction-local context so its inserts are allowed; direct admin API
  -- inserts of `__system.*` / `__tpl.*` are rejected.
  if tg_op = 'INSERT'
     and (
       left(new.name, 9) = '__system.'
       or left(new.name, 6) = '__tpl.'
     )
     and coalesce(
       current_setting('familybudget.template_seed', true),
       ''
     ) <> 'on'
  then
    raise exception '系统/模板分类只能由迁移或推荐分类创建';
  end if;

  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id
       or new.name is distinct from old.name
       or new.kind is distinct from old.kind
    then
      raise exception '分类的家庭、稳定名称和收支类型不可修改';
    end if;

    -- System parents and legacy leaves are immutable for clients.
    if left(old.name, 9) = '__system.' then
      raise exception '系统分类不可修改';
    end if;
    if old.parent_id is not null then
      select * into parent_row
      from public.categories
      where id = old.parent_id;
      if found and left(parent_row.name, 16) = '__system.legacy.' then
        raise exception '历史分类不可修改';
      end if;
    end if;

    if old.archived_at is null and new.archived_at is not null then
      if exists (
        select 1 from public.categories c
        where c.parent_id = old.id and c.archived_at is null
      ) then
        raise exception '请先归档子分类';
      end if;
    end if;

    if old.archived_at is not null and new.archived_at is null
       and new.parent_id is not null
    then
      select * into parent_row
      from public.categories
      where id = new.parent_id;
      if found and parent_row.archived_at is not null then
        raise exception '父分类已归档，不能恢复该子分类';
      end if;
    end if;

    if new.parent_id is distinct from old.parent_id
       and exists (
         select 1 from public.categories c where c.parent_id = old.id
       )
    then
      raise exception '含子分类的父分类不能移动';
    end if;
  end if;

  if new.parent_id is not null then
    select * into parent_row
    from public.categories
    where id = new.parent_id;

    if not found then
      raise exception '父分类不存在';
    end if;
    if parent_row.household_id <> new.household_id then
      raise exception '父分类属于其他家庭';
    end if;
    if parent_row.kind <> new.kind then
      raise exception '父分类收支类型不一致';
    end if;
    if parent_row.parent_id is not null then
      raise exception '分类最多支持两级';
    end if;
    if parent_row.archived_at is not null then
      raise exception '父分类已归档，不能新增或移动到其下';
    end if;
    if left(parent_row.name, 9) = '__system.' then
      raise exception '系统/历史分类组不可新增或移动到其下';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists categories_tree_guard on public.categories;
create trigger categories_tree_guard
  before insert or update or delete on public.categories
  for each row execute function public.categories_tree_guard();

-- ---------------------------------------------------------------------------
-- 9. Realtime (follows the 0004 pattern)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'categories'
  ) then
    execute 'alter publication supabase_realtime add table public.categories';
  end if;
end $$;

commit;
