-- 0010_category_v2.sql
-- Final 11-parent / 34-leaf expense taxonomy plus the collapsed 其他生活 group.
--
-- PURPOSE
--   * Keep every object created by 0009_category_tree.sql.
--   * Add categories.default_collapsed.
--   * Replace the 0009 expense template with the v2 taxonomy for existing
--     households without touching transactions / budget_plans /
--     budget_instances / budget_periods.
--   * Preserve referenced `__tpl.*` rows only through an unambiguous in-place
--     metadata update. Never delete a referenced row.
--
-- PRECONDITIONS
--   * 0009_category_tree.sql has been applied successfully.
--   * public.categories has parent_id / display_name / color / sort_order /
--     archived_at, the categories_tree_guard trigger, RLS policies, and
--     public.seed_default_categories(uuid).
--   * This script is additive and single-transaction. It does not drop any
--     table/column/policy/trigger/function, does not disable RLS/triggers, and
--     never inserts/updates/deletes transactions, budget_plans,
--     budget_instances or budget_periods (select-only preflight).
--
-- PREFLIGHT REFERENCE QUERY (read-only; run before applying)
--   select c.household_id, c.name, c.parent_id,
--          (select count(*) from public.transactions t where t.category_id=c.id) as tx_refs,
--          (select count(*) from public.budget_plans p where p.category_id=c.id) as plan_refs,
--          (select count(*) from public.budget_instances bi where bi.category_id=c.id) as instance_refs,
--          (select count(*) from public.categories ch where ch.parent_id=c.id) as child_refs
--   from public.categories c
--   where left(c.name, 6) = '__tpl.'
--   order by c.household_id, c.name;
--
--   `protected_children` (computed inside the migration, not in the simple
--   query above): children whose name is not an obsolete 0009 template leaf,
--   e.g. `__custom.*` children or retained final-name children. A parent with
--   protected_children > 0 is treated as referenced: it must have a unique
--   in-place successor or the migration aborts before writing.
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
--          md5(string_agg(bi.id::text || ':' || coalesce(bi.category_id::text, '-'),
--                         ',' order by bi.id)) as fingerprint
--   from public.budget_instances bi
--   join public.budget_periods bp on bp.id = bi.period_id
--   where bp.household_id = '<HOUSEHOLD_ID>';
--
-- POST-APPLY SHAPE CHECK
--   -- expected for a household without archived template parents:
--   --   expense: 11 parents / 34 leaves; income: 4 parents / 7 leaves
--   -- expected parent sort_order:
--   --   expense: dining 0, daily-life 1, housing 2, transport 3,
--   --            leisure 4, social 5, wellness 6, learning 7,
--   --            subscriptions 8, other 9, other-life 10
--   --   income:  work 0, investment 1, gift-income 2, other-income 3
--   -- retained 0009 final-name parents (housing/transport/social/other) are
--   -- normalized from 5/4/1/16 to 2/3/5/9 unless the user reordered them.
--   select c.household_id, c.kind,
--          count(*) filter (where c.parent_id is null) as parents,
--          count(*) filter (where c.parent_id is not null) as leaves,
--          count(*) filter (where c.parent_id is null and c.default_collapsed) as collapsed_parents
--   from public.categories c
--   where left(c.name, 6) = '__tpl.'
--   group by c.household_id, c.kind
--   order by c.household_id, c.kind;
--
--   -- parent order check
--   select c.household_id, c.kind, c.name, c.sort_order, c.default_collapsed
--   from public.categories c
--   where left(c.name, 6) = '__tpl.' and c.parent_id is null
--   order by c.household_id, c.kind, c.sort_order;
--
-- OLD -> NEW MAPPING (referenced rows only)
--   Parents:
--     daily/shopping/beauty -> daily-life; telecom -> subscriptions;
--     health/fitness -> wellness; education -> learning; travel -> leisure;
--     pets/parenting/finance/donation -> other-life.
--   Leaves:
--     consumables/home-goods -> daily-home; apparel -> clothing;
--     electronics -> digital; travel-fun -> leisure-activities;
--     utilities/maintenance -> utilities-property;
--     phone-broadband -> communications; subscriptions -> other-subscription;
--     outpatient -> clinic; insurance -> medical-insurance;
--     books-courses -> books; tuition -> training; hotel -> lodging;
--     tickets -> attractions; skincare/haircut -> beauty-hair;
--     gym/gear -> fitness; pet-food/pet-medical -> pet;
--     baby-supplies/parenting-edu -> parenting;
--     fees/interest-tax -> finance-fees; donation -> charity.
--   `__tpl.leaf.other-shopping` has no successor. If it is referenced, the
--   whole migration aborts before any write. If two referenced old rows map to
--   the same new row (many-to-one), it also aborts before any write.
--   Retained final-name parents (dining/social/transport/housing/other and the
--   income parents) are normalized to v2 sort_order/icon/color/display_name
--   only when the current value still equals the 0009 default; user reorders
--   and renames are preserved.
--
-- ROLLBACK / RECOVERY
--   There is no destructive rollback. If a preflight aborts, nothing was
--   written (the transaction rolls back). To return to 0009 after a successful
--   apply, restore the pre-apply database backup. Do not manually delete
--   categories referenced by transactions/budgets.

begin;

-- ---------------------------------------------------------------------------
-- 1. Preflight: verify that 0009 objects exist before changing anything.
-- ---------------------------------------------------------------------------

do $$
declare
  categories_oid oid := to_regclass('public.categories');
  missing text[] := array[]::text[];
begin
  if categories_oid is null then
    raise exception '0010 前置检查失败：public.categories 不存在，请先完整执行 0009_category_tree.sql';
  end if;

  if not exists (
    select 1 from pg_attribute
    where attrelid = categories_oid and attname = 'parent_id' and not attisdropped
  ) then
    missing := array_append(missing, 'categories.parent_id');
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = categories_oid and attname = 'display_name' and not attisdropped
  ) then
    missing := array_append(missing, 'categories.display_name');
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = categories_oid and attname = 'color' and not attisdropped
  ) then
    missing := array_append(missing, 'categories.color');
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = categories_oid and attname = 'sort_order' and not attisdropped
  ) then
    missing := array_append(missing, 'categories.sort_order');
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = categories_oid and attname = 'archived_at' and not attisdropped
  ) then
    missing := array_append(missing, 'categories.archived_at');
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = categories_oid
      and tgname = 'categories_tree_guard'
      and not tgisinternal
  ) then
    missing := array_append(missing, 'trigger categories_tree_guard');
  end if;

  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'seed_default_categories'
  ) then
    missing := array_append(missing, 'function public.seed_default_categories(uuid)');
  end if;

  if not exists (
    select 1 from pg_class
    where oid = categories_oid and relrowsecurity
  ) then
    missing := array_append(missing, 'categories row level security');
  end if;

  if not exists (
    select 1 from pg_policy where polrelid = categories_oid
  ) then
    missing := array_append(missing, 'categories RLS policy');
  end if;

  if array_length(missing, 1) is not null then
    raise exception '0010 前置检查失败：缺少 0009 对象 %。请先完整执行 0009_category_tree.sql。',
      array_to_string(missing, ', ');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Additive column (idempotent).
-- ---------------------------------------------------------------------------

alter table public.categories
  add column if not exists default_collapsed boolean not null default false;

-- ---------------------------------------------------------------------------
-- 3. Static data: final v2 template, old 0009 names, and old -> new mapping.
--    These temp tables are dropped automatically on commit/rollback.
-- ---------------------------------------------------------------------------

create temporary table _category_v2_old_names (
  name text primary key
) on commit drop;

insert into _category_v2_old_names (name) values
  ('__tpl.parent.dining'),
  ('__tpl.parent.social'),
  ('__tpl.parent.daily'),
  ('__tpl.parent.shopping'),
  ('__tpl.parent.transport'),
  ('__tpl.parent.housing'),
  ('__tpl.parent.telecom'),
  ('__tpl.parent.health'),
  ('__tpl.parent.education'),
  ('__tpl.parent.travel'),
  ('__tpl.parent.beauty'),
  ('__tpl.parent.fitness'),
  ('__tpl.parent.pets'),
  ('__tpl.parent.parenting'),
  ('__tpl.parent.finance'),
  ('__tpl.parent.donation'),
  ('__tpl.parent.other'),
  ('__tpl.parent.work'),
  ('__tpl.parent.investment'),
  ('__tpl.parent.gift-income'),
  ('__tpl.parent.other-income'),
  ('__tpl.leaf.home-cooking'),
  ('__tpl.leaf.eating-out'),
  ('__tpl.leaf.drinks'),
  ('__tpl.leaf.alcohol'),
  ('__tpl.leaf.hosting'),
  ('__tpl.leaf.holiday-gifts'),
  ('__tpl.leaf.cash-gifts'),
  ('__tpl.leaf.consumables'),
  ('__tpl.leaf.home-goods'),
  ('__tpl.leaf.apparel'),
  ('__tpl.leaf.electronics'),
  ('__tpl.leaf.other-shopping'),
  ('__tpl.leaf.commute'),
  ('__tpl.leaf.long-distance'),
  ('__tpl.leaf.travel-fun'),
  ('__tpl.leaf.rent-mortgage'),
  ('__tpl.leaf.utilities'),
  ('__tpl.leaf.maintenance'),
  ('__tpl.leaf.phone-broadband'),
  ('__tpl.leaf.subscriptions'),
  ('__tpl.leaf.outpatient'),
  ('__tpl.leaf.insurance'),
  ('__tpl.leaf.books-courses'),
  ('__tpl.leaf.tuition'),
  ('__tpl.leaf.hotel'),
  ('__tpl.leaf.tickets'),
  ('__tpl.leaf.skincare'),
  ('__tpl.leaf.haircut'),
  ('__tpl.leaf.gym'),
  ('__tpl.leaf.gear'),
  ('__tpl.leaf.pet-food'),
  ('__tpl.leaf.pet-medical'),
  ('__tpl.leaf.baby-supplies'),
  ('__tpl.leaf.parenting-edu'),
  ('__tpl.leaf.fees'),
  ('__tpl.leaf.interest-tax'),
  ('__tpl.leaf.donation'),
  ('__tpl.leaf.other-expense'),
  ('__tpl.leaf.salary'),
  ('__tpl.leaf.bonus'),
  ('__tpl.leaf.investment-return'),
  ('__tpl.leaf.red-packet'),
  ('__tpl.leaf.gift-money'),
  ('__tpl.leaf.refund'),
  ('__tpl.leaf.other-income-leaf');

create temporary table _category_v2_final (
  name text primary key,
  kind text not null,
  parent_name text,
  icon text not null,
  display_name text not null,
  color text not null,
  sort_order integer not null,
  default_collapsed boolean not null default false
) on commit drop;

insert into _category_v2_final
  (name, kind, parent_name, icon, display_name, color, sort_order, default_collapsed)
values
  ('__tpl.parent.dining', 'expense', null, '🍚', '餐饮', '#F3C6C2', 0, false),
  ('__tpl.parent.daily-life', 'expense', null, '🧻', '日用生活', '#F3D3CF', 1, false),
  ('__tpl.parent.housing', 'expense', null, '🏠', '居住', '#BFE0C6', 2, false),
  ('__tpl.parent.transport', 'expense', null, '🚗', '交通', '#BFD2F0', 3, false),
  ('__tpl.parent.leisure', 'expense', null, '🎮', '休闲娱乐', '#F6E2A6', 4, false),
  ('__tpl.parent.social', 'expense', null, '🎉', '人情社交', '#F6D7A7', 5, false),
  ('__tpl.parent.wellness', 'expense', null, '💊', '健康', '#F4C3C3', 6, false),
  ('__tpl.parent.learning', 'expense', null, '📚', '学习', '#C9D8F0', 7, false),
  ('__tpl.parent.subscriptions', 'expense', null, '🔁', '订阅会员', '#C8E2EA', 8, false),
  ('__tpl.parent.other', 'expense', null, '⋯', '其他', '#D9D9CC', 9, false),
  ('__tpl.parent.other-life', 'expense', null, '🧩', '其他生活', '#F2C9D8', 10, true),
  ('__tpl.parent.work', 'income', null, '💰', '工作收入', '#BFE0C6', 0, false),
  ('__tpl.parent.investment', 'income', null, '📈', '理财收入', '#BFD2F0', 1, false),
  ('__tpl.parent.gift-income', 'income', null, '🧧', '人情收入', '#F7C6C7', 2, false),
  ('__tpl.parent.other-income', 'income', null, '➕', '其他收入', '#D9D9CC', 3, false),
  ('__tpl.leaf.home-cooking', 'expense', '__tpl.parent.dining', '🍳', '在家做饭', '#F3C6C2', 0, false),
  ('__tpl.leaf.eating-out', 'expense', '__tpl.parent.dining', '🍽️', '外出吃饭', '#F7C6C7', 1, false),
  ('__tpl.leaf.drinks', 'expense', '__tpl.parent.dining', '🧋', '饮品', '#C9D8F0', 2, false),
  ('__tpl.leaf.alcohol', 'expense', '__tpl.parent.dining', '🍷', '酒类', '#F2C9D8', 3, false),
  ('__tpl.leaf.daily-home', 'expense', '__tpl.parent.daily-life', '🧴', '日用家居', '#F3D3CF', 0, false),
  ('__tpl.leaf.clothing', 'expense', '__tpl.parent.daily-life', '👗', '服饰', '#C9D6EF', 1, false),
  ('__tpl.leaf.digital', 'expense', '__tpl.parent.daily-life', '📱', '数码', '#C8E2EA', 2, false),
  ('__tpl.leaf.beauty-hair', 'expense', '__tpl.parent.daily-life', '💇', '美容理发', '#F2C9D8', 3, false),
  ('__tpl.leaf.rent-mortgage', 'expense', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0, false),
  ('__tpl.leaf.utilities-property', 'expense', '__tpl.parent.housing', '💡', '水电物业', '#F6E2A6', 1, false),
  ('__tpl.leaf.communications', 'expense', '__tpl.parent.housing', '📶', '通讯', '#C8E2EA', 2, false),
  ('__tpl.leaf.commute', 'expense', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0, false),
  ('__tpl.leaf.long-distance', 'expense', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1, false),
  ('__tpl.leaf.games-media', 'expense', '__tpl.parent.leisure', '🎮', '游戏影音', '#F6E2A6', 0, false),
  ('__tpl.leaf.leisure-activities', 'expense', '__tpl.parent.leisure', '🎡', '休闲活动', '#F7C6C7', 1, false),
  ('__tpl.leaf.lodging', 'expense', '__tpl.parent.leisure', '🏨', '酒店住宿', '#F6E2A6', 2, false),
  ('__tpl.leaf.attractions', 'expense', '__tpl.parent.leisure', '🎫', '景点门票', '#F3D3CF', 3, false),
  ('__tpl.leaf.hosting', 'expense', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0, false),
  ('__tpl.leaf.holiday-gifts', 'expense', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1, false),
  ('__tpl.leaf.cash-gifts', 'expense', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2, false),
  ('__tpl.leaf.clinic', 'expense', '__tpl.parent.wellness', '🏥', '门诊体检', '#F4C3C3', 0, false),
  ('__tpl.leaf.medical-insurance', 'expense', '__tpl.parent.wellness', '🩺', '医疗保险', '#C9E2EA', 1, false),
  ('__tpl.leaf.hospital', 'expense', '__tpl.parent.wellness', '🛌', '住院', '#F4C3C3', 2, false),
  ('__tpl.leaf.fitness', 'expense', '__tpl.parent.wellness', '🏃', '运动健身', '#BFD2F0', 3, false),
  ('__tpl.leaf.books', 'expense', '__tpl.parent.learning', '📖', '书籍课程', '#C9D8F0', 0, false),
  ('__tpl.leaf.training', 'expense', '__tpl.parent.learning', '🎓', '学费培训', '#C9D6EF', 1, false),
  ('__tpl.leaf.video-music', 'expense', '__tpl.parent.subscriptions', '🎬', '视频音乐', '#C9D8F0', 0, false),
  ('__tpl.leaf.software', 'expense', '__tpl.parent.subscriptions', '💻', '软件工具', '#C8E2EA', 1, false),
  ('__tpl.leaf.other-subscription', 'expense', '__tpl.parent.subscriptions', '🔁', '其他订阅', '#D9D9CC', 2, false),
  ('__tpl.leaf.other-expense', 'expense', '__tpl.parent.other', '🏷️', '其他支出', '#D9D9CC', 0, false),
  ('__tpl.leaf.pet', 'expense', '__tpl.parent.other-life', '🐾', '宠物', '#F6D7A7', 0, false),
  ('__tpl.leaf.parenting', 'expense', '__tpl.parent.other-life', '🍼', '育儿', '#F3C6C2', 1, false),
  ('__tpl.leaf.finance-fees', 'expense', '__tpl.parent.other-life', '💳', '金融费用', '#D9D9CC', 2, false),
  ('__tpl.leaf.charity', 'expense', '__tpl.parent.other-life', '❤️', '捐赠', '#F3D3CF', 3, false),
  ('__tpl.leaf.salary', 'income', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0, false),
  ('__tpl.leaf.bonus', 'income', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1, false),
  ('__tpl.leaf.investment-return', 'income', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0, false),
  ('__tpl.leaf.red-packet', 'income', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0, false),
  ('__tpl.leaf.gift-money', 'income', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1, false),
  ('__tpl.leaf.refund', 'income', '__tpl.parent.other-income', '↩️', '退款', '#C9E2EA', 0, false),
  ('__tpl.leaf.other-income-leaf', 'income', '__tpl.parent.other-income', '➕', '其他收入', '#D9D9CC', 1, false);

create temporary table _category_v2_map (
  old_name text primary key,
  new_name text not null
) on commit drop;

insert into _category_v2_map (old_name, new_name) values
  ('__tpl.parent.daily', '__tpl.parent.daily-life'),
  ('__tpl.parent.shopping', '__tpl.parent.daily-life'),
  ('__tpl.parent.telecom', '__tpl.parent.subscriptions'),
  ('__tpl.parent.health', '__tpl.parent.wellness'),
  ('__tpl.parent.education', '__tpl.parent.learning'),
  ('__tpl.parent.travel', '__tpl.parent.leisure'),
  ('__tpl.parent.beauty', '__tpl.parent.daily-life'),
  ('__tpl.parent.fitness', '__tpl.parent.wellness'),
  ('__tpl.parent.pets', '__tpl.parent.other-life'),
  ('__tpl.parent.parenting', '__tpl.parent.other-life'),
  ('__tpl.parent.finance', '__tpl.parent.other-life'),
  ('__tpl.parent.donation', '__tpl.parent.other-life'),
  ('__tpl.leaf.consumables', '__tpl.leaf.daily-home'),
  ('__tpl.leaf.home-goods', '__tpl.leaf.daily-home'),
  ('__tpl.leaf.apparel', '__tpl.leaf.clothing'),
  ('__tpl.leaf.electronics', '__tpl.leaf.digital'),
  ('__tpl.leaf.travel-fun', '__tpl.leaf.leisure-activities'),
  ('__tpl.leaf.utilities', '__tpl.leaf.utilities-property'),
  ('__tpl.leaf.maintenance', '__tpl.leaf.utilities-property'),
  ('__tpl.leaf.phone-broadband', '__tpl.leaf.communications'),
  ('__tpl.leaf.subscriptions', '__tpl.leaf.other-subscription'),
  ('__tpl.leaf.outpatient', '__tpl.leaf.clinic'),
  ('__tpl.leaf.insurance', '__tpl.leaf.medical-insurance'),
  ('__tpl.leaf.books-courses', '__tpl.leaf.books'),
  ('__tpl.leaf.tuition', '__tpl.leaf.training'),
  ('__tpl.leaf.hotel', '__tpl.leaf.lodging'),
  ('__tpl.leaf.tickets', '__tpl.leaf.attractions'),
  ('__tpl.leaf.skincare', '__tpl.leaf.beauty-hair'),
  ('__tpl.leaf.haircut', '__tpl.leaf.beauty-hair'),
  ('__tpl.leaf.gym', '__tpl.leaf.fitness'),
  ('__tpl.leaf.gear', '__tpl.leaf.fitness'),
  ('__tpl.leaf.pet-food', '__tpl.leaf.pet'),
  ('__tpl.leaf.pet-medical', '__tpl.leaf.pet'),
  ('__tpl.leaf.baby-supplies', '__tpl.leaf.parenting'),
  ('__tpl.leaf.parenting-edu', '__tpl.leaf.parenting'),
  ('__tpl.leaf.fees', '__tpl.leaf.finance-fees'),
  ('__tpl.leaf.interest-tax', '__tpl.leaf.finance-fees'),
  ('__tpl.leaf.donation', '__tpl.leaf.charity');

-- 0009 defaults for parent rows. Used to decide whether a retained final-name
-- parent still has its untouched 0009 sort_order/display/icon/color before
-- normalizing it to the v2 metadata (user reorders/renames are preserved).
create temporary table _category_v2_old_parent_defaults (
  old_name text primary key,
  kind text not null,
  icon text not null,
  display_name text not null,
  color text not null,
  sort_order integer not null
) on commit drop;

insert into _category_v2_old_parent_defaults
  (old_name, kind, icon, display_name, color, sort_order)
values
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
  ('__tpl.parent.other-income', 'income', '➕', '其他收入', '#D9D9CC', 3);

-- ---------------------------------------------------------------------------
-- 4. Preflight counts and abort rules. Read-only: no write happens before this
--    block finishes successfully. Any exception rolls back the transaction.
--    `protected_children` = children that are not obsolete 0009 template
--    leaves (for example `__custom.*` children or retained final-name rows).
--    A parent with protected_children > 0 counts as referenced: it must have
--    a unique in-place successor or the migration aborts before writing.
-- ---------------------------------------------------------------------------

create temporary table _category_v2_obsolete (
  id uuid primary key,
  household_id uuid not null,
  name text not null,
  kind text not null,
  parent_id uuid,
  direct_refs bigint not null,
  protected_children bigint not null,
  child_refs bigint not null,
  new_name text,
  final_kind text,
  final_is_parent boolean,
  mapped boolean not null
) on commit drop;

insert into _category_v2_obsolete
  (id, household_id, name, kind, parent_id, direct_refs,
   protected_children, child_refs, new_name, final_kind,
   final_is_parent, mapped)
select
  c.id,
  c.household_id,
  c.name,
  c.kind::text,
  c.parent_id,
  (select count(*) from public.transactions t where t.category_id = c.id)
    + (select count(*) from public.budget_plans p where p.category_id = c.id)
    + (select count(*) from public.budget_instances bi where bi.category_id = c.id),
  (select count(*)
     from public.categories ch
    where ch.parent_id = c.id
      and not exists (
        select 1
        from _category_v2_old_names o
        where o.name = ch.name
          and not exists (
            select 1 from _category_v2_final f where f.name = o.name
          )
      )),
  (select count(*) from public.categories ch where ch.parent_id = c.id),
  m.new_name,
  f.kind,
  (f.parent_name is null),
  (m.new_name is not null and f.name is not null)
from public.categories c
join _category_v2_old_names o on o.name = c.name
left join _category_v2_map m on m.old_name = c.name
left join _category_v2_final f on f.name = m.new_name
where not exists (
  select 1 from _category_v2_final own where own.name = c.name
);

do $$
declare
  problem text;
begin
  -- Every `__tpl.*` row must be either an old 0009 name or a final v2 name.
  -- Unknown template rows are never deleted (we cannot know their owner).
  select string_agg(format('%s (%s)', c.name, c.household_id), '; '
                    order by c.household_id, c.name)
    into problem
  from public.categories c
  where left(c.name, 6) = '__tpl.'
    and not exists (
      select 1 from _category_v2_old_names o where o.name = c.name
    )
    and not exists (
      select 1 from _category_v2_final f where f.name = c.name
    );

  if problem is not null then
    raise exception '0010 中止：发现未知的 __tpl.* 分类，无法确定继任者：%', problem;
  end if;

  -- An old leaf with children is an unexpected shape: abort before writing.
  select string_agg(format('%s (%s)', o.name, o.household_id), '; '
                    order by o.household_id, o.name)
    into problem
  from _category_v2_obsolete o
  where o.parent_id is not null
    and o.child_refs > 0;

  if problem is not null then
    raise exception '0010 中止：以下旧模板二级分类仍被其他分类引用，无法安全处理：%', problem;
  end if;

  -- Referenced rows without any successor.
  select string_agg(
           format('%s (%s, direct_refs=%s, protected_children=%s)',
                  o.name, o.household_id, o.direct_refs, o.protected_children),
           '; ' order by o.household_id, o.name)
    into problem
  from _category_v2_obsolete o
  where (o.direct_refs > 0 or o.protected_children > 0)
    and not o.mapped;

  if problem is not null then
    raise exception '0010 中止：以下旧模板分类仍被流水/预算/自定义子分类引用，但不存在唯一的新分类继任者：%', problem;
  end if;

  -- A parent must map to a parent and a leaf to a leaf.
  select string_agg(
           format('%s -> %s (%s)', o.name, o.new_name, o.household_id),
           '; ' order by o.household_id, o.name)
    into problem
  from _category_v2_obsolete o
  where (o.direct_refs > 0 or o.protected_children > 0)
    and o.mapped
    and (
      (o.parent_id is null and not o.final_is_parent)
      or (o.parent_id is not null and o.final_is_parent)
    );

  if problem is not null then
    raise exception '0010 中止：以下旧模板分类的父子层级与新分类不一致：%', problem;
  end if;

  -- Kind must be preserved.
  select string_agg(
           format('%s (%s) -> %s (%s)', o.name, o.kind, o.new_name, o.final_kind),
           '; ' order by o.household_id, o.name)
    into problem
  from _category_v2_obsolete o
  where (o.direct_refs > 0 or o.protected_children > 0)
    and o.mapped
    and o.kind is distinct from o.final_kind;

  if problem is not null then
    raise exception '0010 中止：以下旧模板分类的收支类型与新分类不一致：%', problem;
  end if;

  -- A preserved old row must not collide with an existing final-name row.
  select string_agg(
           format('%s -> %s (%s)', o.name, o.new_name, o.household_id),
           '; ' order by o.household_id, o.name)
    into problem
  from _category_v2_obsolete o
  join _category_v2_final f on f.name = o.new_name
  where o.mapped
    and (o.direct_refs > 0 or o.protected_children > 0)
    and exists (
      select 1
      from public.categories c
      where c.household_id = o.household_id
        and c.name = f.name
        and c.id <> o.id
    );

  if problem is not null then
    raise exception '0010 中止：以下旧模板分类的目标名称已被占用，无法原地保留：%', problem;
  end if;

  -- Many referenced old rows mapping to the same successor would merge
  -- identities. Abort before any write and list every conflicting row.
  select string_agg(
           format('%s -> %s (%s)', o.name, o.new_name, o.household_id),
           '; ' order by o.household_id, o.new_name, o.name)
    into problem
  from _category_v2_obsolete o
  where o.mapped
    and (o.direct_refs > 0 or o.protected_children > 0)
    and exists (
      select 1
      from _category_v2_obsolete other
      where other.household_id = o.household_id
        and other.new_name = o.new_name
        and other.id <> o.id
        and (other.direct_refs > 0 or other.protected_children > 0)
    );

  if problem is not null then
    raise exception '0010 中止：以下多个被引用的旧模板分类会合并到同一个新分类，无法保持一对一：%', problem;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Preserve referenced old parents in place (rename / re-style only).
-- ---------------------------------------------------------------------------

update public.categories c
set name = f.name,
    display_name = f.display_name,
    icon = f.icon,
    color = f.color,
    sort_order = f.sort_order,
    parent_id = null,
    default_collapsed = f.default_collapsed
from _category_v2_obsolete o
join _category_v2_final f on f.name = o.new_name
where c.id = o.id
  and o.parent_id is null
  and o.mapped
  and (o.direct_refs > 0 or o.protected_children > 0);

-- ---------------------------------------------------------------------------
-- 6. Insert missing final parents for every existing household.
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
      (household_id, name, kind, icon, display_name, color, sort_order,
       parent_id, default_collapsed)
    select h.id, v.name, %s, v.icon, v.display_name, v.color, v.sort_order,
           null, v.default_collapsed
    from public.households h
    cross join _category_v2_final v
    where v.parent_name is null
      and not exists (
        select 1 from public.categories c
        where c.household_id = h.id and c.name = v.name
      )
  $sql$, kind_expr);
end $$;

-- ---------------------------------------------------------------------------
-- 6b. Normalize retained final-name parents (for example the 0009 rows
--     `__tpl.parent.social/transport/housing/other`) to the v2 metadata.
--     Each field is updated only while it still equals the 0009 default, so
--     user reordering or renaming is not clobbered. This makes the migrated
--     order identical to the RPC/new-household path.
-- ---------------------------------------------------------------------------

update public.categories c
set display_name = case
      when c.display_name is not distinct from o.display_name then f.display_name
      else c.display_name
    end,
    icon = case
      when c.icon is not distinct from o.icon then f.icon
      else c.icon
    end,
    color = case
      when c.color is not distinct from o.color then f.color
      else c.color
    end,
    sort_order = case
      when c.sort_order = o.sort_order then f.sort_order
      else c.sort_order
    end,
    default_collapsed = case
      when coalesce(c.default_collapsed, false) = false then f.default_collapsed
      else c.default_collapsed
    end
from _category_v2_old_parent_defaults o
join _category_v2_final f on f.name = o.old_name
where c.name = f.name
  and c.parent_id is null;

-- ---------------------------------------------------------------------------
-- 7. Preserve referenced old leaves in place (rename / move / re-style only).
--    The target parent row now exists (preserved or inserted above).
-- ---------------------------------------------------------------------------

update public.categories c
set name = f.name,
    display_name = f.display_name,
    icon = f.icon,
    color = f.color,
    sort_order = f.sort_order,
    parent_id = p.id,
    default_collapsed = f.default_collapsed
from _category_v2_obsolete o
join _category_v2_final f on f.name = o.new_name
join public.categories p
  on p.household_id = o.household_id
 and p.name = f.parent_name
 and p.parent_id is null
where c.id = o.id
  and o.parent_id is not null
  and o.mapped
  and (o.direct_refs > 0 or o.protected_children > 0);

-- ---------------------------------------------------------------------------
-- 8. Insert missing final leaves (parents before leaves, idempotent).
-- ---------------------------------------------------------------------------

insert into public.categories
  (household_id, name, kind, icon, display_name, color, sort_order,
   parent_id, default_collapsed)
select h.id, v.name, p.kind, v.icon, v.display_name, v.color, v.sort_order,
       p.id, v.default_collapsed
from public.households h
cross join _category_v2_final v
join public.categories p
  on p.household_id = h.id
 and p.parent_id is null
 and p.name = v.parent_name
 and p.archived_at is null
where v.parent_name is not null
  and not exists (
    select 1 from public.categories c
    where c.household_id = h.id and c.name = v.name
  );

-- ---------------------------------------------------------------------------
-- 9. Delete unreferenced obsolete old rows. Leaves first, never a parent with
--    children; never `__system.*` or `__custom.*` (this set only contains
--    old `__tpl.*` names).
-- ---------------------------------------------------------------------------

delete from public.categories c
using _category_v2_obsolete o
where c.id = o.id
  and o.parent_id is not null
  and not (o.direct_refs > 0 or o.protected_children > 0)
  and o.child_refs = 0
  and not exists (
    select 1 from public.transactions t where t.category_id = c.id
  )
  and not exists (
    select 1 from public.budget_plans p where p.category_id = c.id
  )
  and not exists (
    select 1 from public.budget_instances bi where bi.category_id = c.id
  )
  and not exists (
    select 1 from public.categories ch where ch.parent_id = c.id
  );

delete from public.categories c
using _category_v2_obsolete o
where c.id = o.id
  and o.parent_id is null
  and not (o.direct_refs > 0 or o.protected_children > 0)
  and not exists (
    select 1 from public.transactions t where t.category_id = c.id
  )
  and not exists (
    select 1 from public.budget_plans p where p.category_id = c.id
  )
  and not exists (
    select 1 from public.budget_instances bi where bi.category_id = c.id
  )
  and not exists (
    select 1 from public.categories ch where ch.parent_id = c.id
  );

-- ---------------------------------------------------------------------------
-- 10. Replace the guarded RPC with the v2 template and collapsed flag.
--     Security definer + fixed search_path + active owner/admin check +
--     revoke public / grant authenticated; idempotent on household_id+name.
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

  -- The tree guard allows reserved `__tpl.*` names inside this server-side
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
      (household_id, name, kind, icon, display_name, color, sort_order,
       parent_id, default_collapsed)
    select $1, v.name, %s, v.icon, v.display_name, v.color, v.sort_order,
           null, v.default_collapsed
    from (values
      ('__tpl.parent.dining', 'expense', null, '🍚', '餐饮', '#F3C6C2', 0, false),
      ('__tpl.parent.daily-life', 'expense', null, '🧻', '日用生活', '#F3D3CF', 1, false),
      ('__tpl.parent.housing', 'expense', null, '🏠', '居住', '#BFE0C6', 2, false),
      ('__tpl.parent.transport', 'expense', null, '🚗', '交通', '#BFD2F0', 3, false),
      ('__tpl.parent.leisure', 'expense', null, '🎮', '休闲娱乐', '#F6E2A6', 4, false),
      ('__tpl.parent.social', 'expense', null, '🎉', '人情社交', '#F6D7A7', 5, false),
      ('__tpl.parent.wellness', 'expense', null, '💊', '健康', '#F4C3C3', 6, false),
      ('__tpl.parent.learning', 'expense', null, '📚', '学习', '#C9D8F0', 7, false),
      ('__tpl.parent.subscriptions', 'expense', null, '🔁', '订阅会员', '#C8E2EA', 8, false),
      ('__tpl.parent.other', 'expense', null, '⋯', '其他', '#D9D9CC', 9, false),
      ('__tpl.parent.other-life', 'expense', null, '🧩', '其他生活', '#F2C9D8', 10, true),
      ('__tpl.parent.work', 'income', null, '💰', '工作收入', '#BFE0C6', 0, false),
      ('__tpl.parent.investment', 'income', null, '📈', '理财收入', '#BFD2F0', 1, false),
      ('__tpl.parent.gift-income', 'income', null, '🧧', '人情收入', '#F7C6C7', 2, false),
      ('__tpl.parent.other-income', 'income', null, '➕', '其他收入', '#D9D9CC', 3, false)
    ) as v(name, kind, parent_name, icon, display_name, color, sort_order, default_collapsed)
    where v.parent_name is null
      and not exists (
        select 1 from public.categories c
        where c.household_id = $1 and c.name = v.name
      )
  $sql$, kind_expr) using p_household;

  insert into public.categories
    (household_id, name, kind, icon, display_name, color, sort_order,
     parent_id, default_collapsed)
  select p_household, v.name, p.kind, v.icon, v.display_name, v.color,
         v.sort_order, p.id, v.default_collapsed
  from (values
    ('__tpl.leaf.home-cooking', 'expense', '__tpl.parent.dining', '🍳', '在家做饭', '#F3C6C2', 0, false),
    ('__tpl.leaf.eating-out', 'expense', '__tpl.parent.dining', '🍽️', '外出吃饭', '#F7C6C7', 1, false),
    ('__tpl.leaf.drinks', 'expense', '__tpl.parent.dining', '🧋', '饮品', '#C9D8F0', 2, false),
    ('__tpl.leaf.alcohol', 'expense', '__tpl.parent.dining', '🍷', '酒类', '#F2C9D8', 3, false),
    ('__tpl.leaf.daily-home', 'expense', '__tpl.parent.daily-life', '🧴', '日用家居', '#F3D3CF', 0, false),
    ('__tpl.leaf.clothing', 'expense', '__tpl.parent.daily-life', '👗', '服饰', '#C9D6EF', 1, false),
    ('__tpl.leaf.digital', 'expense', '__tpl.parent.daily-life', '📱', '数码', '#C8E2EA', 2, false),
    ('__tpl.leaf.beauty-hair', 'expense', '__tpl.parent.daily-life', '💇', '美容理发', '#F2C9D8', 3, false),
    ('__tpl.leaf.rent-mortgage', 'expense', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0, false),
    ('__tpl.leaf.utilities-property', 'expense', '__tpl.parent.housing', '💡', '水电物业', '#F6E2A6', 1, false),
    ('__tpl.leaf.communications', 'expense', '__tpl.parent.housing', '📶', '通讯', '#C8E2EA', 2, false),
    ('__tpl.leaf.commute', 'expense', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0, false),
    ('__tpl.leaf.long-distance', 'expense', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1, false),
    ('__tpl.leaf.games-media', 'expense', '__tpl.parent.leisure', '🎮', '游戏影音', '#F6E2A6', 0, false),
    ('__tpl.leaf.leisure-activities', 'expense', '__tpl.parent.leisure', '🎡', '休闲活动', '#F7C6C7', 1, false),
    ('__tpl.leaf.lodging', 'expense', '__tpl.parent.leisure', '🏨', '酒店住宿', '#F6E2A6', 2, false),
    ('__tpl.leaf.attractions', 'expense', '__tpl.parent.leisure', '🎫', '景点门票', '#F3D3CF', 3, false),
    ('__tpl.leaf.hosting', 'expense', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0, false),
    ('__tpl.leaf.holiday-gifts', 'expense', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1, false),
    ('__tpl.leaf.cash-gifts', 'expense', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2, false),
    ('__tpl.leaf.clinic', 'expense', '__tpl.parent.wellness', '🏥', '门诊体检', '#F4C3C3', 0, false),
    ('__tpl.leaf.medical-insurance', 'expense', '__tpl.parent.wellness', '🩺', '医疗保险', '#C9E2EA', 1, false),
    ('__tpl.leaf.hospital', 'expense', '__tpl.parent.wellness', '🛌', '住院', '#F4C3C3', 2, false),
    ('__tpl.leaf.fitness', 'expense', '__tpl.parent.wellness', '🏃', '运动健身', '#BFD2F0', 3, false),
    ('__tpl.leaf.books', 'expense', '__tpl.parent.learning', '📖', '书籍课程', '#C9D8F0', 0, false),
    ('__tpl.leaf.training', 'expense', '__tpl.parent.learning', '🎓', '学费培训', '#C9D6EF', 1, false),
    ('__tpl.leaf.video-music', 'expense', '__tpl.parent.subscriptions', '🎬', '视频音乐', '#C9D8F0', 0, false),
    ('__tpl.leaf.software', 'expense', '__tpl.parent.subscriptions', '💻', '软件工具', '#C8E2EA', 1, false),
    ('__tpl.leaf.other-subscription', 'expense', '__tpl.parent.subscriptions', '🔁', '其他订阅', '#D9D9CC', 2, false),
    ('__tpl.leaf.other-expense', 'expense', '__tpl.parent.other', '🏷️', '其他支出', '#D9D9CC', 0, false),
    ('__tpl.leaf.pet', 'expense', '__tpl.parent.other-life', '🐾', '宠物', '#F6D7A7', 0, false),
    ('__tpl.leaf.parenting', 'expense', '__tpl.parent.other-life', '🍼', '育儿', '#F3C6C2', 1, false),
    ('__tpl.leaf.finance-fees', 'expense', '__tpl.parent.other-life', '💳', '金融费用', '#D9D9CC', 2, false),
    ('__tpl.leaf.charity', 'expense', '__tpl.parent.other-life', '❤️', '捐赠', '#F3D3CF', 3, false),
    ('__tpl.leaf.salary', 'income', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0, false),
    ('__tpl.leaf.bonus', 'income', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1, false),
    ('__tpl.leaf.investment-return', 'income', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0, false),
    ('__tpl.leaf.red-packet', 'income', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0, false),
    ('__tpl.leaf.gift-money', 'income', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1, false),
    ('__tpl.leaf.refund', 'income', '__tpl.parent.other-income', '↩️', '退款', '#C9E2EA', 0, false),
    ('__tpl.leaf.other-income-leaf', 'income', '__tpl.parent.other-income', '➕', '其他收入', '#D9D9CC', 1, false)
  ) as v(name, kind, parent_name, icon, display_name, color, sort_order, default_collapsed)
  join public.categories p
    on p.household_id = p_household
   and p.parent_id is null
   and p.name = v.parent_name
   and p.archived_at is null
  where v.parent_name is not null
    and not exists (
      select 1 from public.categories c
      where c.household_id = p_household and c.name = v.name
    );
end;
$function$;

revoke all on function public.seed_default_categories(uuid) from public;
grant execute on function public.seed_default_categories(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Fail-closed shape guard: no obsolete 0009 template name may remain.
-- ---------------------------------------------------------------------------

do $$
declare
  remaining text;
begin
  select string_agg(format('%s (%s)', c.name, c.household_id), '; '
                    order by c.household_id, c.name)
    into remaining
  from public.categories c
  join _category_v2_old_names o on o.name = c.name
  where not exists (
    select 1 from _category_v2_final f where f.name = o.name
  );

  if remaining is not null then
    raise exception '0010 中止：仍有旧模板分类未处理，事务已回滚：%', remaining;
  end if;
end $$;

commit;
