-- CI / local PostgreSQL bootstrap for running the migration + RLS test suite
-- outside Supabase.
--
-- Creates the minimal Supabase-shaped environment the migrations and tests
-- depend on:
--   * roles anon / authenticated / service_role
--   * auth.users table (only the columns used by FKs and test fixtures)
--   * auth.uid() / auth.role() reading request.jwt.claims like PostgREST
--   * the supabase_realtime publication
--
-- Run this ONCE as a superuser before applying 0001..0012. The PostgreSQL
-- server must be started with wal_level=logical so CREATE PUBLICATION works.

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  raw_app_meta_data jsonb default '{}'::jsonb,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is null then null
    else nullif(
      (current_setting('request.jwt.claims', true)::jsonb ->> 'sub'),
      ''
    )::uuid
  end
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is null then null
    else current_setting('request.jwt.claims', true)::jsonb ->> 'role'
  end
$$;

create or replace function auth.email()
returns text
language sql
stable
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is null then null
    else current_setting('request.jwt.claims', true)::jsonb ->> 'email'
  end
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;
grant execute on function auth.email() to anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;
