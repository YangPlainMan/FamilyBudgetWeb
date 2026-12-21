-- 0018_finish_legacy_mapping.sql
-- Second-pass decisions for the 31 historical transactions left on legacy
-- categories by 0017:
--   Housing (empty + 押金) -> 房租房贷
--   Learn                 -> 学费培训
--   Shopping              -> 衣服鞋帽
--   Office                -> 其他支出
--   Social (empty)        -> 请客聚餐
--   Medicine (妈妈看病)    -> 住院医疗
--   Red Packet (income)   -> 人情收入 › 红包
--   Borrow (押金退回)      -> 转为 refund 并挂到 房租房贷（冲减押金支出）
-- Idempotent: only rows still pointing at the legacy category are updated.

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
  if to_regprocedure('public.get_activity_summaries(uuid)') is null then
    missing := array_append(missing, '0016 activity functions');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0018 前置检查失败：缺少对象 %。请先执行 0016–0017。',
      array_to_string(missing, ', ');
  end if;
end $$;

-- Simple legacy category -> v3 leaf mappings (all remaining rows in each).
with mapping(old_name, target_leaf, only_type) as (
  values
    ('Housing', '__tpl.leaf.rent-mortgage', null),
    ('Learn', '__tpl.leaf.training', null),
    ('Shopping', '__tpl.leaf.clothing', null),
    ('Office', '__tpl.leaf.other-expense', null),
    ('Social', '__tpl.leaf.hosting', null),
    ('Medicine', '__tpl.leaf.hospital', null),
    ('Red Packet', '__tpl.leaf.red-packet', 'income')
)
update public.transactions t
set category_id = tgt.id
from mapping m
join public.categories old
  on old.name = m.old_name
 and old.name not like '__tpl.%'
join public.categories tgt
  on tgt.household_id = old.household_id
 and tgt.name = m.target_leaf
 and tgt.parent_id is not null
where t.category_id = old.id
  and (m.only_type is null or t.type = m.only_type);

-- 押金退回：由收入转为退款（冲减押金所在的 房租房贷）。
update public.transactions t
set category_id = tgt.id,
    type = 'refund'
from public.categories old
join public.categories tgt
  on tgt.household_id = old.household_id
 and tgt.name = '__tpl.leaf.rent-mortgage'
 and tgt.parent_id is not null
where t.category_id = old.id
  and old.name = 'Borrow'
  and old.name not like '__tpl.%';

commit;
