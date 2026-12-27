-- 0024_swap_category_order_rpc.sql
-- Atomically swap two sibling categories' sort_order values.
--
-- The client used to issue two separate UPDATEs (swapCategoryOrder in
-- src/lib/data.ts); if the second failed the two categories kept the same
-- sort_order. This RPC locks both rows and exchanges their sort_order in a
-- single UPDATE inside one transaction.
--
-- Rules:
--   * caller must be an active owner/admin of the categories' household;
--   * both categories must exist, belong to the same household and be
--     siblings (same parent_id and same kind).
--
-- PRECONDITIONS: 0001–0023 applied.
-- Idempotent; single transaction.

begin;

do $$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.categories') is null then
    missing := array_append(missing, 'public.categories');
  end if;
  if to_regprocedure('public.is_household_admin(uuid)') is null then
    missing := array_append(missing, 'public.is_household_admin(uuid)');
  end if;
  if array_length(missing, 1) is not null then
    raise exception '0024 前置检查失败：缺少对象 %。请先执行 0001–0023。',
      array_to_string(missing, ', ');
  end if;
end $$;

create or replace function public.swap_category_sort_order(
  p_first_id uuid,
  p_second_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first public.categories%rowtype;
  v_second public.categories%rowtype;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if p_first_id is null or p_second_id is null or p_first_id = p_second_id then
    raise exception '需要两个不同的分类' using errcode = '22023';
  end if;

  -- Lock both rows in a deterministic order to avoid deadlocks between
  -- concurrent swaps.
  perform 1
  from public.categories
  where id in (p_first_id, p_second_id)
  order by id
  for update;

  select * into v_first from public.categories where id = p_first_id;
  if not found then
    raise exception '分类不存在' using errcode = 'P0002';
  end if;

  select * into v_second from public.categories where id = p_second_id;
  if not found then
    raise exception '分类不存在' using errcode = 'P0002';
  end if;

  if v_first.household_id <> v_second.household_id then
    raise exception '分类不属于同一家庭' using errcode = '22023';
  end if;
  if not public.is_household_admin(v_first.household_id) then
    raise exception '只有家庭所有者/管理员可以调整分类顺序' using errcode = '42501';
  end if;
  if v_first.parent_id is distinct from v_second.parent_id
     or v_first.kind <> v_second.kind then
    raise exception '只能交换同级分类的顺序' using errcode = '22023';
  end if;

  -- One UPDATE statement changes both rows atomically (or neither).
  update public.categories
  set sort_order = case
    when id = v_first.id then v_second.sort_order
    else v_first.sort_order
  end
  where id in (v_first.id, v_second.id);
end;
$$;

revoke all on function public.swap_category_sort_order(uuid, uuid) from public, anon;
grant execute on function public.swap_category_sort_order(uuid, uuid) to authenticated, service_role;

commit;
