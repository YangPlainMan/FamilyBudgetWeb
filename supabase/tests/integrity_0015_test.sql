-- 0015 v3 taxonomy seed test.
-- Run after 0001..0017 against a Supabase database or CI bootstrap.

delete from public.categories
where household_id = 'c6666666-6666-4666-8666-666666666666';
delete from public.households where id = 'c6666666-6666-4666-8666-666666666666';
delete from auth.users where id = 'a6666666-6666-4666-8666-666666666666';

insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values ('a6666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated',
        'r15@example.invalid', now(), now(), now());

set role authenticated;
set request.jwt.claims = '{"sub":"a6666666-6666-4666-8666-666666666666","role":"authenticated"}';

insert into public.households (id, name, owner_id)
values ('c6666666-6666-4666-8666-666666666666', 'V3 Seed Test',
        'a6666666-6666-4666-8666-666666666666');

select public.seed_default_categories('c6666666-6666-4666-8666-666666666666');

do $$
declare
  n int;
  v text;
begin
  select count(*) into n from public.categories
  where household_id = 'c6666666-6666-4666-8666-666666666666'
    and name like '__tpl.%';
  if n <> 62 then raise exception 'FAIL v3 template row count=%', n; end if;

  select count(*) into n from public.categories
  where household_id = 'c6666666-6666-4666-8666-666666666666'
    and parent_id is null and kind = 'expense' and name like '__tpl.parent.%';
  if n <> 10 then raise exception 'FAIL expense parent count=%', n; end if;

  select string_agg(c.display_name, ',' order by c.sort_order) into v
  from public.categories c
  where c.household_id = 'c6666666-6666-4666-8666-666666666666'
    and c.name like '__tpl.leaf.%'
    and c.parent_id = (
      select id from public.categories
      where household_id = 'c6666666-6666-4666-8666-666666666666'
        and name = '__tpl.parent.food'
    );
  if v <> '在家做饭,水果,零食,饮料,酒类,外出吃饭（含外卖）' then
    raise exception 'FAIL food leaves: %', v;
  end if;

  select display_name into v from public.categories
  where household_id = 'c6666666-6666-4666-8666-666666666666'
    and name = '__tpl.parent.other-life';
  if v <> '其他用品及服务' then raise exception 'FAIL other-life name=%', v; end if;

  select count(*) into n from public.categories
  where household_id = 'c6666666-6666-4666-8666-666666666666'
    and name in ('__tpl.parent.dining', '__tpl.parent.learning', '__tpl.parent.other');
  if n <> 0 then raise exception 'FAIL obsolete v2 parents present'; end if;
end;
$$;

reset role;
select set_config('request.jwt.claims', '', false);
delete from public.categories
where household_id = 'c6666666-6666-4666-8666-666666666666' and parent_id is not null;
delete from public.categories
where household_id = 'c6666666-6666-4666-8666-666666666666';
delete from public.households where id = 'c6666666-6666-4666-8666-666666666666';
delete from auth.users where id = 'a6666666-6666-4666-8666-666666666666';
select 'INTEGRITY 0015 TESTS PASSED' as result;
