-- 0015_category_v3.sql
-- v3 taxonomy (COICOP / 国家统计局居民消费支出分类-inspired 10+4 parents).
--
-- Transforms the seeded v2 template rows in place (preserving template row
-- UUIDs for leaves that keep their stable __tpl.leaf.* name) and replaces
-- seed_default_categories() with the v3 template. Custom / legacy categories
-- and historical transactions are NOT touched here; see the separate history
-- mapping step.
--
-- PRECONDITIONS: 0001-0014 applied. Single transaction, idempotent.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if to_regclass('public.households') is null then
    missing := array_append(missing, 'public.households');
  end if;
  if to_regprocedure('public.seed_default_categories(uuid)') is null then
    missing := array_append(missing, 'public.seed_default_categories(uuid)');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'categories'
      and column_name = 'default_collapsed'
  ) then
    missing := array_append(missing, 'column categories.default_collapsed');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0015 前置检查失败：缺少对象 %。请先执行 0001–0014。',
      array_to_string(missing, ', ');
  end if;
end $$;

create temporary table _category_v3_template (
  name text primary key,
  kind text not null,
  parent_name text,
  icon text not null,
  display_name text not null,
  color text not null,
  sort_order integer not null,
  default_collapsed boolean not null
) on commit drop;

insert into _category_v3_template
  (name, kind, parent_name, icon, display_name, color, sort_order, default_collapsed)
values
      ('__tpl.parent.food', 'expense', null, '🍚', '食品烟酒', '#F3C6C2', 0, false),
      ('__tpl.leaf.home-cooking', 'expense', '__tpl.parent.food', '🍳', '在家做饭', '#F3C6C2', 0, false),
      ('__tpl.leaf.fruit', 'expense', '__tpl.parent.food', '🍎', '水果', '#F6D7A7', 1, false),
      ('__tpl.leaf.snacks', 'expense', '__tpl.parent.food', '🍪', '零食', '#F7C6C7', 2, false),
      ('__tpl.leaf.drinks', 'expense', '__tpl.parent.food', '🧋', '饮料', '#C9D8F0', 3, false),
      ('__tpl.leaf.alcohol', 'expense', '__tpl.parent.food', '🍷', '酒类', '#F2C9D8', 4, false),
      ('__tpl.leaf.eating-out', 'expense', '__tpl.parent.food', '🍽️', '外出吃饭（含外卖）', '#F7C6C7', 5, false),
      ('__tpl.parent.attire', 'expense', null, '👗', '衣着', '#C9D6EF', 1, false),
      ('__tpl.leaf.clothing', 'expense', '__tpl.parent.attire', '👗', '衣服鞋帽', '#C9D6EF', 0, false),
      ('__tpl.leaf.bags-accessories', 'expense', '__tpl.parent.attire', '👛', '箱包配饰', '#F2C9D8', 1, false),
      ('__tpl.parent.housing', 'expense', null, '🏠', '居住', '#BFE0C6', 2, false),
      ('__tpl.leaf.rent-mortgage', 'expense', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0, false),
      ('__tpl.leaf.utilities-property', 'expense', '__tpl.parent.housing', '💡', '水电燃气', '#F6E2A6', 1, false),
      ('__tpl.leaf.property-maintenance', 'expense', '__tpl.parent.housing', '🔧', '物业维修', '#D9D9CC', 2, false),
      ('__tpl.parent.daily-life', 'expense', null, '🧻', '生活用品及服务', '#F3D3CF', 3, false),
      ('__tpl.leaf.daily-home', 'expense', '__tpl.parent.daily-life', '🧴', '日用家居', '#F3D3CF', 0, false),
      ('__tpl.leaf.furniture-appliances', 'expense', '__tpl.parent.daily-life', '🛋️', '家具家电', '#C8E2EA', 1, false),
      ('__tpl.leaf.beauty-hair', 'expense', '__tpl.parent.daily-life', '💇', '个人护理', '#F2C9D8', 2, false),
      ('__tpl.leaf.housekeeping', 'expense', '__tpl.parent.daily-life', '🧹', '家政服务', '#F3D3CF', 3, false),
      ('__tpl.parent.transport', 'expense', null, '🚗', '交通通信', '#BFD2F0', 4, false),
      ('__tpl.leaf.commute', 'expense', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0, false),
      ('__tpl.leaf.long-distance', 'expense', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1, false),
      ('__tpl.leaf.communications', 'expense', '__tpl.parent.transport', '📶', '通讯网络', '#C8E2EA', 2, false),
      ('__tpl.leaf.digital', 'expense', '__tpl.parent.transport', '📱', '数码设备', '#C8E2EA', 3, false),
      ('__tpl.parent.leisure', 'expense', null, '🎮', '教育文化娱乐', '#F6E2A6', 5, false),
      ('__tpl.leaf.books', 'expense', '__tpl.parent.leisure', '📖', '书籍课程', '#C9D8F0', 0, false),
      ('__tpl.leaf.training', 'expense', '__tpl.parent.leisure', '🎓', '学费培训', '#C9D6EF', 1, false),
      ('__tpl.leaf.games-media', 'expense', '__tpl.parent.leisure', '🎮', '游戏影音', '#F6E2A6', 2, false),
      ('__tpl.leaf.leisure-activities', 'expense', '__tpl.parent.leisure', '🎡', '休闲活动', '#F7C6C7', 3, false),
      ('__tpl.leaf.lodging', 'expense', '__tpl.parent.leisure', '🏨', '旅游住宿', '#F6E2A6', 4, false),
      ('__tpl.leaf.attractions', 'expense', '__tpl.parent.leisure', '🎫', '景点门票', '#F3D3CF', 5, false),
      ('__tpl.leaf.fitness', 'expense', '__tpl.parent.leisure', '🏃', '运动健身', '#BFD2F0', 6, false),
      ('__tpl.parent.wellness', 'expense', null, '💊', '医疗保健', '#F4C3C3', 6, false),
      ('__tpl.leaf.clinic', 'expense', '__tpl.parent.wellness', '🏥', '门诊购药', '#F4C3C3', 0, false),
      ('__tpl.leaf.checkup', 'expense', '__tpl.parent.wellness', '💊', '体检保健', '#C8E2EA', 1, false),
      ('__tpl.leaf.hospital', 'expense', '__tpl.parent.wellness', '🛌', '住院医疗', '#F4C3C3', 2, false),
      ('__tpl.leaf.medical-insurance', 'expense', '__tpl.parent.wellness', '🩺', '医疗保险', '#C9E2EA', 3, false),
      ('__tpl.parent.social', 'expense', null, '🎉', '人情往来', '#F6D7A7', 7, false),
      ('__tpl.leaf.hosting', 'expense', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0, false),
      ('__tpl.leaf.holiday-gifts', 'expense', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1, false),
      ('__tpl.leaf.cash-gifts', 'expense', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2, false),
      ('__tpl.parent.subscriptions', 'expense', null, '🔁', '订阅会员', '#C8E2EA', 8, false),
      ('__tpl.leaf.video-music', 'expense', '__tpl.parent.subscriptions', '🎬', '视频音乐', '#C9D8F0', 0, false),
      ('__tpl.leaf.software', 'expense', '__tpl.parent.subscriptions', '💻', '软件工具', '#C8E2EA', 1, false),
      ('__tpl.leaf.other-subscription', 'expense', '__tpl.parent.subscriptions', '🔁', '其他订阅', '#D9D9CC', 2, false),
      ('__tpl.parent.other-life', 'expense', null, '🧩', '其他用品及服务', '#F2C9D8', 9, true),
      ('__tpl.leaf.pet', 'expense', '__tpl.parent.other-life', '🐾', '宠物', '#F6D7A7', 0, false),
      ('__tpl.leaf.parenting', 'expense', '__tpl.parent.other-life', '🍼', '育儿', '#F3C6C2', 1, false),
      ('__tpl.leaf.finance-fees', 'expense', '__tpl.parent.other-life', '💳', '金融费用', '#D9D9CC', 2, false),
      ('__tpl.leaf.charity', 'expense', '__tpl.parent.other-life', '❤️', '捐赠', '#F3D3CF', 3, false),
      ('__tpl.leaf.other-expense', 'expense', '__tpl.parent.other-life', '🏷️', '其他支出', '#D9D9CC', 4, false),
      ('__tpl.parent.work', 'income', null, '💰', '工作收入', '#BFE0C6', 0, false),
      ('__tpl.leaf.salary', 'income', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0, false),
      ('__tpl.leaf.bonus', 'income', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1, false),
      ('__tpl.parent.investment', 'income', null, '📈', '理财收入', '#BFD2F0', 1, false),
      ('__tpl.leaf.investment-return', 'income', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0, false),
      ('__tpl.parent.gift-income', 'income', null, '🧧', '人情收入', '#F7C6C7', 2, false),
      ('__tpl.leaf.red-packet', 'income', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0, false),
      ('__tpl.leaf.gift-money', 'income', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1, false),
      ('__tpl.parent.other-income', 'income', null, '➕', '其他收入', '#D9D9CC', 3, false),
      ('__tpl.leaf.refund', 'income', '__tpl.parent.other-income', '↩️', '退款', '#C9E2EA', 0, false),
      ('__tpl.leaf.other-income-leaf', 'income', '__tpl.parent.other-income', '➕', '其他收入', '#D9D9CC', 1, false);

-- 1. Rename v2 template parents whose stable name changed.
update public.categories c
set name = '__tpl.parent.food'
where c.name = '__tpl.parent.dining'
  and not exists (
    select 1 from public.categories x
    where x.household_id = c.household_id and x.name = '__tpl.parent.food'
  );

update public.categories c
set name = '__tpl.parent.attire'
where c.name = '__tpl.parent.learning'
  and not exists (
    select 1 from public.categories x
    where x.household_id = c.household_id and x.name = '__tpl.parent.attire'
  );

-- 2. Insert any missing v3 parents for every household.
insert into public.categories
  (household_id, name, kind, parent_id, icon, display_name, color, sort_order, default_collapsed)
select h.id, t.name, t.kind, null, t.icon, t.display_name, t.color, t.sort_order, t.default_collapsed
from public.households h
cross join _category_v3_template t
where t.parent_name is null
  and not exists (
    select 1 from public.categories c
    where c.household_id = h.id and c.name = t.name
  );

-- 3. Normalize existing v3 parents (including renamed dining/learning rows).
update public.categories c
set kind = t.kind,
    parent_id = null,
    icon = t.icon,
    display_name = t.display_name,
    color = t.color,
    sort_order = t.sort_order,
    default_collapsed = t.default_collapsed
from _category_v3_template t
where c.name = t.name
  and t.parent_name is null;

-- 4. Insert missing v3 leaves under their v3 parent.
insert into public.categories
  (household_id, name, kind, parent_id, icon, display_name, color, sort_order, default_collapsed)
select h.id, t.name, p.kind, p.id, t.icon, t.display_name, t.color, t.sort_order, t.default_collapsed
from public.households h
join _category_v3_template t on t.parent_name is not null
join public.categories p
  on p.household_id = h.id
 and p.parent_id is null
 and p.name = t.parent_name
where not exists (
  select 1 from public.categories c
  where c.household_id = h.id and c.name = t.name
);

-- 5. Normalize existing v3 leaves (re-parent moved leaves, rename displays).
update public.categories c
set kind = t.kind,
    icon = t.icon,
    display_name = t.display_name,
    color = t.color,
    sort_order = t.sort_order,
    default_collapsed = t.default_collapsed,
    parent_id = (
      select p.id
      from public.categories p
      where p.household_id = c.household_id
        and p.parent_id is null
        and p.name = t.parent_name
      limit 1
    )
from _category_v3_template t
where c.name = t.name
  and t.parent_name is not null;

-- 6. Delete obsolete v2-only template rows (e.g. __tpl.parent.other) when unreferenced.
delete from public.categories c
where c.name like '__tpl.%'
  and not exists (select 1 from _category_v3_template t where t.name = c.name)
  and not exists (select 1 from public.transactions tx where tx.category_id = c.id)
  and not exists (select 1 from public.budget_plans bp where bp.category_id = c.id)
  and not exists (select 1 from public.budget_instances bi where bi.category_id = c.id)
  and not exists (select 1 from public.categories ch where ch.parent_id = c.id);

do $$
declare
  remaining text;
  missing_template int;
begin
  select string_agg(format('%s (%s)', c.name, c.household_id), '; ' order by c.household_id, c.name)
    into remaining
  from public.categories c
  where c.name like '__tpl.%'
    and not exists (select 1 from _category_v3_template t where t.name = c.name);
  if remaining is not null then
    raise exception '0015 中止：仍有无法自动处理的旧模板分类：%', remaining;
  end if;

  select count(*) into missing_template
  from (
    select h.id, count(t.name) as n
    from public.households h
    left join public.categories c
      on c.household_id = h.id
     and c.name in (select name from _category_v3_template)
    cross join (select 1) x
    left join _category_v3_template t on t.name = c.name
    group by h.id
    having count(c.id) < (select count(*) from _category_v3_template)
  ) s;
  if missing_template > 0 then
    raise exception '0015 中止：有 % 个家庭未完整生成 v3 模板分类', missing_template;
  end if;
end $$;

-- 7. Replace the guarded seed RPC with the v3 template.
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
      ('__tpl.parent.food', 'expense', null, '🍚', '食品烟酒', '#F3C6C2', 0, false),
      ('__tpl.leaf.home-cooking', 'expense', '__tpl.parent.food', '🍳', '在家做饭', '#F3C6C2', 0, false),
      ('__tpl.leaf.fruit', 'expense', '__tpl.parent.food', '🍎', '水果', '#F6D7A7', 1, false),
      ('__tpl.leaf.snacks', 'expense', '__tpl.parent.food', '🍪', '零食', '#F7C6C7', 2, false),
      ('__tpl.leaf.drinks', 'expense', '__tpl.parent.food', '🧋', '饮料', '#C9D8F0', 3, false),
      ('__tpl.leaf.alcohol', 'expense', '__tpl.parent.food', '🍷', '酒类', '#F2C9D8', 4, false),
      ('__tpl.leaf.eating-out', 'expense', '__tpl.parent.food', '🍽️', '外出吃饭（含外卖）', '#F7C6C7', 5, false),
      ('__tpl.parent.attire', 'expense', null, '👗', '衣着', '#C9D6EF', 1, false),
      ('__tpl.leaf.clothing', 'expense', '__tpl.parent.attire', '👗', '衣服鞋帽', '#C9D6EF', 0, false),
      ('__tpl.leaf.bags-accessories', 'expense', '__tpl.parent.attire', '👛', '箱包配饰', '#F2C9D8', 1, false),
      ('__tpl.parent.housing', 'expense', null, '🏠', '居住', '#BFE0C6', 2, false),
      ('__tpl.leaf.rent-mortgage', 'expense', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0, false),
      ('__tpl.leaf.utilities-property', 'expense', '__tpl.parent.housing', '💡', '水电燃气', '#F6E2A6', 1, false),
      ('__tpl.leaf.property-maintenance', 'expense', '__tpl.parent.housing', '🔧', '物业维修', '#D9D9CC', 2, false),
      ('__tpl.parent.daily-life', 'expense', null, '🧻', '生活用品及服务', '#F3D3CF', 3, false),
      ('__tpl.leaf.daily-home', 'expense', '__tpl.parent.daily-life', '🧴', '日用家居', '#F3D3CF', 0, false),
      ('__tpl.leaf.furniture-appliances', 'expense', '__tpl.parent.daily-life', '🛋️', '家具家电', '#C8E2EA', 1, false),
      ('__tpl.leaf.beauty-hair', 'expense', '__tpl.parent.daily-life', '💇', '个人护理', '#F2C9D8', 2, false),
      ('__tpl.leaf.housekeeping', 'expense', '__tpl.parent.daily-life', '🧹', '家政服务', '#F3D3CF', 3, false),
      ('__tpl.parent.transport', 'expense', null, '🚗', '交通通信', '#BFD2F0', 4, false),
      ('__tpl.leaf.commute', 'expense', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0, false),
      ('__tpl.leaf.long-distance', 'expense', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1, false),
      ('__tpl.leaf.communications', 'expense', '__tpl.parent.transport', '📶', '通讯网络', '#C8E2EA', 2, false),
      ('__tpl.leaf.digital', 'expense', '__tpl.parent.transport', '📱', '数码设备', '#C8E2EA', 3, false),
      ('__tpl.parent.leisure', 'expense', null, '🎮', '教育文化娱乐', '#F6E2A6', 5, false),
      ('__tpl.leaf.books', 'expense', '__tpl.parent.leisure', '📖', '书籍课程', '#C9D8F0', 0, false),
      ('__tpl.leaf.training', 'expense', '__tpl.parent.leisure', '🎓', '学费培训', '#C9D6EF', 1, false),
      ('__tpl.leaf.games-media', 'expense', '__tpl.parent.leisure', '🎮', '游戏影音', '#F6E2A6', 2, false),
      ('__tpl.leaf.leisure-activities', 'expense', '__tpl.parent.leisure', '🎡', '休闲活动', '#F7C6C7', 3, false),
      ('__tpl.leaf.lodging', 'expense', '__tpl.parent.leisure', '🏨', '旅游住宿', '#F6E2A6', 4, false),
      ('__tpl.leaf.attractions', 'expense', '__tpl.parent.leisure', '🎫', '景点门票', '#F3D3CF', 5, false),
      ('__tpl.leaf.fitness', 'expense', '__tpl.parent.leisure', '🏃', '运动健身', '#BFD2F0', 6, false),
      ('__tpl.parent.wellness', 'expense', null, '💊', '医疗保健', '#F4C3C3', 6, false),
      ('__tpl.leaf.clinic', 'expense', '__tpl.parent.wellness', '🏥', '门诊购药', '#F4C3C3', 0, false),
      ('__tpl.leaf.checkup', 'expense', '__tpl.parent.wellness', '💊', '体检保健', '#C8E2EA', 1, false),
      ('__tpl.leaf.hospital', 'expense', '__tpl.parent.wellness', '🛌', '住院医疗', '#F4C3C3', 2, false),
      ('__tpl.leaf.medical-insurance', 'expense', '__tpl.parent.wellness', '🩺', '医疗保险', '#C9E2EA', 3, false),
      ('__tpl.parent.social', 'expense', null, '🎉', '人情往来', '#F6D7A7', 7, false),
      ('__tpl.leaf.hosting', 'expense', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0, false),
      ('__tpl.leaf.holiday-gifts', 'expense', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1, false),
      ('__tpl.leaf.cash-gifts', 'expense', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2, false),
      ('__tpl.parent.subscriptions', 'expense', null, '🔁', '订阅会员', '#C8E2EA', 8, false),
      ('__tpl.leaf.video-music', 'expense', '__tpl.parent.subscriptions', '🎬', '视频音乐', '#C9D8F0', 0, false),
      ('__tpl.leaf.software', 'expense', '__tpl.parent.subscriptions', '💻', '软件工具', '#C8E2EA', 1, false),
      ('__tpl.leaf.other-subscription', 'expense', '__tpl.parent.subscriptions', '🔁', '其他订阅', '#D9D9CC', 2, false),
      ('__tpl.parent.other-life', 'expense', null, '🧩', '其他用品及服务', '#F2C9D8', 9, true),
      ('__tpl.leaf.pet', 'expense', '__tpl.parent.other-life', '🐾', '宠物', '#F6D7A7', 0, false),
      ('__tpl.leaf.parenting', 'expense', '__tpl.parent.other-life', '🍼', '育儿', '#F3C6C2', 1, false),
      ('__tpl.leaf.finance-fees', 'expense', '__tpl.parent.other-life', '💳', '金融费用', '#D9D9CC', 2, false),
      ('__tpl.leaf.charity', 'expense', '__tpl.parent.other-life', '❤️', '捐赠', '#F3D3CF', 3, false),
      ('__tpl.leaf.other-expense', 'expense', '__tpl.parent.other-life', '🏷️', '其他支出', '#D9D9CC', 4, false),
      ('__tpl.parent.work', 'income', null, '💰', '工作收入', '#BFE0C6', 0, false),
      ('__tpl.leaf.salary', 'income', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0, false),
      ('__tpl.leaf.bonus', 'income', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1, false),
      ('__tpl.parent.investment', 'income', null, '📈', '理财收入', '#BFD2F0', 1, false),
      ('__tpl.leaf.investment-return', 'income', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0, false),
      ('__tpl.parent.gift-income', 'income', null, '🧧', '人情收入', '#F7C6C7', 2, false),
      ('__tpl.leaf.red-packet', 'income', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0, false),
      ('__tpl.leaf.gift-money', 'income', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1, false),
      ('__tpl.parent.other-income', 'income', null, '➕', '其他收入', '#D9D9CC', 3, false),
      ('__tpl.leaf.refund', 'income', '__tpl.parent.other-income', '↩️', '退款', '#C9E2EA', 0, false),
      ('__tpl.leaf.other-income-leaf', 'income', '__tpl.parent.other-income', '➕', '其他收入', '#D9D9CC', 1, false)
    ) as v(name, kind, parent_name, icon, display_name, color, sort_order, default_collapsed)
    where v.parent_name is null
      and not exists (
        select 1 from public.categories c
        where c.household_id = $1 and c.name = v.name
      )
  $sql$, kind_expr) using p_household;

  insert into public.categories
    (household_id, name, kind, parent_id, icon, display_name, color, sort_order, default_collapsed)
  select p_household, v.name, p.kind, p.id, v.icon, v.display_name, v.color, v.sort_order,
         v.default_collapsed
  from (values
      ('__tpl.parent.food', 'expense', null, '🍚', '食品烟酒', '#F3C6C2', 0, false),
      ('__tpl.leaf.home-cooking', 'expense', '__tpl.parent.food', '🍳', '在家做饭', '#F3C6C2', 0, false),
      ('__tpl.leaf.fruit', 'expense', '__tpl.parent.food', '🍎', '水果', '#F6D7A7', 1, false),
      ('__tpl.leaf.snacks', 'expense', '__tpl.parent.food', '🍪', '零食', '#F7C6C7', 2, false),
      ('__tpl.leaf.drinks', 'expense', '__tpl.parent.food', '🧋', '饮料', '#C9D8F0', 3, false),
      ('__tpl.leaf.alcohol', 'expense', '__tpl.parent.food', '🍷', '酒类', '#F2C9D8', 4, false),
      ('__tpl.leaf.eating-out', 'expense', '__tpl.parent.food', '🍽️', '外出吃饭（含外卖）', '#F7C6C7', 5, false),
      ('__tpl.parent.attire', 'expense', null, '👗', '衣着', '#C9D6EF', 1, false),
      ('__tpl.leaf.clothing', 'expense', '__tpl.parent.attire', '👗', '衣服鞋帽', '#C9D6EF', 0, false),
      ('__tpl.leaf.bags-accessories', 'expense', '__tpl.parent.attire', '👛', '箱包配饰', '#F2C9D8', 1, false),
      ('__tpl.parent.housing', 'expense', null, '🏠', '居住', '#BFE0C6', 2, false),
      ('__tpl.leaf.rent-mortgage', 'expense', '__tpl.parent.housing', '🏡', '房租房贷', '#BFE0C6', 0, false),
      ('__tpl.leaf.utilities-property', 'expense', '__tpl.parent.housing', '💡', '水电燃气', '#F6E2A6', 1, false),
      ('__tpl.leaf.property-maintenance', 'expense', '__tpl.parent.housing', '🔧', '物业维修', '#D9D9CC', 2, false),
      ('__tpl.parent.daily-life', 'expense', null, '🧻', '生活用品及服务', '#F3D3CF', 3, false),
      ('__tpl.leaf.daily-home', 'expense', '__tpl.parent.daily-life', '🧴', '日用家居', '#F3D3CF', 0, false),
      ('__tpl.leaf.furniture-appliances', 'expense', '__tpl.parent.daily-life', '🛋️', '家具家电', '#C8E2EA', 1, false),
      ('__tpl.leaf.beauty-hair', 'expense', '__tpl.parent.daily-life', '💇', '个人护理', '#F2C9D8', 2, false),
      ('__tpl.leaf.housekeeping', 'expense', '__tpl.parent.daily-life', '🧹', '家政服务', '#F3D3CF', 3, false),
      ('__tpl.parent.transport', 'expense', null, '🚗', '交通通信', '#BFD2F0', 4, false),
      ('__tpl.leaf.commute', 'expense', '__tpl.parent.transport', '🚇', '日常通勤', '#BFD2F0', 0, false),
      ('__tpl.leaf.long-distance', 'expense', '__tpl.parent.transport', '✈️', '长途出行', '#C9D8F0', 1, false),
      ('__tpl.leaf.communications', 'expense', '__tpl.parent.transport', '📶', '通讯网络', '#C8E2EA', 2, false),
      ('__tpl.leaf.digital', 'expense', '__tpl.parent.transport', '📱', '数码设备', '#C8E2EA', 3, false),
      ('__tpl.parent.leisure', 'expense', null, '🎮', '教育文化娱乐', '#F6E2A6', 5, false),
      ('__tpl.leaf.books', 'expense', '__tpl.parent.leisure', '📖', '书籍课程', '#C9D8F0', 0, false),
      ('__tpl.leaf.training', 'expense', '__tpl.parent.leisure', '🎓', '学费培训', '#C9D6EF', 1, false),
      ('__tpl.leaf.games-media', 'expense', '__tpl.parent.leisure', '🎮', '游戏影音', '#F6E2A6', 2, false),
      ('__tpl.leaf.leisure-activities', 'expense', '__tpl.parent.leisure', '🎡', '休闲活动', '#F7C6C7', 3, false),
      ('__tpl.leaf.lodging', 'expense', '__tpl.parent.leisure', '🏨', '旅游住宿', '#F6E2A6', 4, false),
      ('__tpl.leaf.attractions', 'expense', '__tpl.parent.leisure', '🎫', '景点门票', '#F3D3CF', 5, false),
      ('__tpl.leaf.fitness', 'expense', '__tpl.parent.leisure', '🏃', '运动健身', '#BFD2F0', 6, false),
      ('__tpl.parent.wellness', 'expense', null, '💊', '医疗保健', '#F4C3C3', 6, false),
      ('__tpl.leaf.clinic', 'expense', '__tpl.parent.wellness', '🏥', '门诊购药', '#F4C3C3', 0, false),
      ('__tpl.leaf.checkup', 'expense', '__tpl.parent.wellness', '💊', '体检保健', '#C8E2EA', 1, false),
      ('__tpl.leaf.hospital', 'expense', '__tpl.parent.wellness', '🛌', '住院医疗', '#F4C3C3', 2, false),
      ('__tpl.leaf.medical-insurance', 'expense', '__tpl.parent.wellness', '🩺', '医疗保险', '#C9E2EA', 3, false),
      ('__tpl.parent.social', 'expense', null, '🎉', '人情往来', '#F6D7A7', 7, false),
      ('__tpl.leaf.hosting', 'expense', '__tpl.parent.social', '🍻', '请客聚餐', '#F6D7A7', 0, false),
      ('__tpl.leaf.holiday-gifts', 'expense', '__tpl.parent.social', '🎁', '节日礼物', '#F3C6C2', 1, false),
      ('__tpl.leaf.cash-gifts', 'expense', '__tpl.parent.social', '🧧', '红包礼金', '#F7C6C7', 2, false),
      ('__tpl.parent.subscriptions', 'expense', null, '🔁', '订阅会员', '#C8E2EA', 8, false),
      ('__tpl.leaf.video-music', 'expense', '__tpl.parent.subscriptions', '🎬', '视频音乐', '#C9D8F0', 0, false),
      ('__tpl.leaf.software', 'expense', '__tpl.parent.subscriptions', '💻', '软件工具', '#C8E2EA', 1, false),
      ('__tpl.leaf.other-subscription', 'expense', '__tpl.parent.subscriptions', '🔁', '其他订阅', '#D9D9CC', 2, false),
      ('__tpl.parent.other-life', 'expense', null, '🧩', '其他用品及服务', '#F2C9D8', 9, true),
      ('__tpl.leaf.pet', 'expense', '__tpl.parent.other-life', '🐾', '宠物', '#F6D7A7', 0, false),
      ('__tpl.leaf.parenting', 'expense', '__tpl.parent.other-life', '🍼', '育儿', '#F3C6C2', 1, false),
      ('__tpl.leaf.finance-fees', 'expense', '__tpl.parent.other-life', '💳', '金融费用', '#D9D9CC', 2, false),
      ('__tpl.leaf.charity', 'expense', '__tpl.parent.other-life', '❤️', '捐赠', '#F3D3CF', 3, false),
      ('__tpl.leaf.other-expense', 'expense', '__tpl.parent.other-life', '🏷️', '其他支出', '#D9D9CC', 4, false),
      ('__tpl.parent.work', 'income', null, '💰', '工作收入', '#BFE0C6', 0, false),
      ('__tpl.leaf.salary', 'income', '__tpl.parent.work', '💰', '工资', '#BFE0C6', 0, false),
      ('__tpl.leaf.bonus', 'income', '__tpl.parent.work', '🏆', '奖金', '#F6E2A6', 1, false),
      ('__tpl.parent.investment', 'income', null, '📈', '理财收入', '#BFD2F0', 1, false),
      ('__tpl.leaf.investment-return', 'income', '__tpl.parent.investment', '📈', '理财收益', '#BFD2F0', 0, false),
      ('__tpl.parent.gift-income', 'income', null, '🧧', '人情收入', '#F7C6C7', 2, false),
      ('__tpl.leaf.red-packet', 'income', '__tpl.parent.gift-income', '🧧', '红包', '#F7C6C7', 0, false),
      ('__tpl.leaf.gift-money', 'income', '__tpl.parent.gift-income', '💝', '礼金', '#F2C9D8', 1, false),
      ('__tpl.parent.other-income', 'income', null, '➕', '其他收入', '#D9D9CC', 3, false),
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

commit;
