-- 0017_map_legacy_categories.sql
-- One-off historical mapping of legacy custom categories to the v3 template.
--
-- Rules are matched by old category name + transaction type + optional note
-- regex (priority = insertion order). Unmatched transactions stay on their old
-- category under 未细分 and are reported separately for manual review.
-- Idempotent: already-mapped rows point at __tpl.* categories and are skipped.
-- Old budget_plans referencing legacy categories are inactive history and are
-- intentionally left untouched.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.transactions') is null then
    missing := array_append(missing, 'public.transactions');
  end if;
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if exists (select 1 from public.households)
     and not exists (
       select 1 from public.categories c
       where c.name = '__tpl.parent.food' and c.parent_id is null
     ) then
    missing := array_append(missing, 'v3 template categories (0015)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0017 前置检查失败：缺少对象 %。请先执行 0015。',
      array_to_string(missing, ', ');
  end if;
end $$;

create temporary table _legacy_v3_rules (
  prio serial primary key,
  old_name text not null,
  tx_type text not null,
  note_regex text,
  target_leaf text not null
) on commit drop;

insert into _legacy_v3_rules (old_name, tx_type, note_regex, target_leaf)
values
  ('Dining', 'expense', '电费|水费|燃气|水电', '__tpl.leaf.utilities-property'),
  ('Dining', 'expense', '公交|地铁|打车', '__tpl.leaf.commute'),
  ('Dining', 'expense', '请客|聚餐', '__tpl.leaf.hosting'),
  ('Dining', 'expense', '做饭', '__tpl.leaf.home-cooking'),
  ('Dining', 'expense', null, '__tpl.leaf.eating-out'),
  ('Daily Use', 'expense', '理发|美发|美容|剪发', '__tpl.leaf.beauty-hair'),
  ('Daily Use', 'expense', '充公交|公交|地铁|打车', '__tpl.leaf.commute'),
  ('Daily Use', 'expense', '电费|水费|燃气|物业', '__tpl.leaf.utilities-property'),
  ('Daily Use', 'expense', '网络|宽带|话费|邮费', '__tpl.leaf.communications'),
  ('Daily Use', 'expense', '软件|记账软件', '__tpl.leaf.software'),
  ('Daily Use', 'expense', '耳机|手机|数码|电脑|iPhone', '__tpl.leaf.digital'),
  ('Daily Use', 'expense', '过滤机|家具|家电', '__tpl.leaf.furniture-appliances'),
  ('Daily Use', 'expense', '超市', '__tpl.leaf.home-cooking'),
  ('Daily Use', 'expense', null, '__tpl.leaf.daily-home'),
  ('Traffic', 'expense', '高铁|飞机|机票|火车|租车|大巴|长途|高速', '__tpl.leaf.long-distance'),
  ('Traffic', 'expense', null, '__tpl.leaf.commute'),
  ('Snack', 'expense', null, '__tpl.leaf.snacks'),
  ('Fruit', 'expense', null, '__tpl.leaf.fruit'),
  ('Beverage', 'expense', null, '__tpl.leaf.drinks'),
  ('Clothing', 'expense', null, '__tpl.leaf.clothing'),
  ('Housing', 'expense', '物业', '__tpl.leaf.property-maintenance'),
  ('Housing', 'expense', '电费|水费|燃气|水电', '__tpl.leaf.utilities-property'),
  ('Housing', 'expense', '房租|租金', '__tpl.leaf.rent-mortgage'),
  ('Housing', 'expense', '家具', '__tpl.leaf.furniture-appliances'),
  ('Housing', 'expense', '监控', '__tpl.leaf.digital'),
  ('Housing', 'expense', '搬家', '__tpl.leaf.other-expense'),
  ('Recreation', 'expense', '小说|书籍|书', '__tpl.leaf.books'),
  ('Recreation', 'expense', '游戏|电影|影音|音乐|视频', '__tpl.leaf.games-media'),
  ('Recreation', 'expense', '长隆|水上乐园|景点|门票|旅游', '__tpl.leaf.attractions'),
  ('Recreation', 'expense', null, '__tpl.leaf.leisure-activities'),
  ('Medicine', 'expense', '医保|保险', '__tpl.leaf.medical-insurance'),
  ('Medicine', 'expense', '住院|手术', '__tpl.leaf.hospital'),
  ('Medicine', 'expense', '体检', '__tpl.leaf.checkup'),
  ('Medicine', 'expense', '就医|^[[:space:]]*$', '__tpl.leaf.clinic'),
  ('Gift', 'expense', '份子钱', '__tpl.leaf.cash-gifts'),
  ('Gift', 'expense', null, '__tpl.leaf.holiday-gifts'),
  ('Others', 'expense', '山姆年卡|会员|年卡', '__tpl.leaf.other-subscription'),
  ('Others', 'expense', '彩票', '__tpl.leaf.leisure-activities'),
  ('Others', 'expense', null, '__tpl.leaf.other-expense'),
  ('Beauty', 'expense', null, '__tpl.leaf.beauty-hair'),
  ('Communi', 'expense', 'iPhone|手机', '__tpl.leaf.digital'),
  ('Communi', 'expense', '音乐', '__tpl.leaf.video-music'),
  ('Communi', 'expense', null, '__tpl.leaf.communications'),
  ('invest', 'expense', null, '__tpl.leaf.finance-fees'),
  ('Repayment', 'expense', null, '__tpl.leaf.finance-fees'),
  ('Digital', 'expense', null, '__tpl.leaf.digital'),
  ('Red Packet', 'expense', null, '__tpl.leaf.cash-gifts'),
  ('Social', 'expense', '礼金', '__tpl.leaf.cash-gifts'),
  ('Books', 'expense', null, '__tpl.leaf.books'),
  ('Exercise', 'expense', null, '__tpl.leaf.fitness'),
  ('Lend', 'expense', null, '__tpl.leaf.finance-fees'),
  ('Salary', 'income', '报销', '__tpl.leaf.other-income-leaf'),
  ('Salary', 'income', null, '__tpl.leaf.salary'),
  ('Bonus', 'income', null, '__tpl.leaf.bonus');

create temporary table _legacy_v3_resolved on commit drop as
select distinct on (t.id)
  t.id as transaction_id,
  t.household_id,
  c.name as old_name,
  r.target_leaf
from public.transactions t
join public.categories c on c.id = t.category_id
join _legacy_v3_rules r
  on r.old_name = c.name
 and r.tx_type = t.type
where c.name not like '__tpl.%'
  and c.name not like '__system.%'
  and (r.note_regex is null or coalesce(t.note, '') ~* r.note_regex)
order by t.id, r.prio;

do $$
declare
  bad text;
begin
  select string_agg(distinct r.household_id::text || ':' || r.target_leaf, ', ')
    into bad
  from _legacy_v3_resolved r
  where not exists (
    select 1 from public.categories tgt
    where tgt.household_id = r.household_id
      and tgt.name = r.target_leaf
      and tgt.parent_id is not null
  );
  if bad is not null then
    raise exception '0017 中止：以下家庭缺少目标 v3 分类：%', bad;
  end if;
end $$;

update public.transactions t
set category_id = tgt.id
from _legacy_v3_resolved r
join public.categories tgt
  on tgt.household_id = r.household_id
 and tgt.name = r.target_leaf
where t.id = r.transaction_id
  and t.category_id is distinct from tgt.id;

commit;
