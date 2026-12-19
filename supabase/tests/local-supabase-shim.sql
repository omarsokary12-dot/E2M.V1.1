-- TEST-ONLY shim. Recreates the parts of Supabase that the migrations depend on,
-- so the RLS policies can be exercised on a plain PostgreSQL server.
-- NEVER run this against a real Supabase project (Supabase already provides these objects).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  password_hash text,
  created_at timestamptz not null default now()
);
create table if not exists public.mock_sessions (token text primary key, user_id uuid not null, refresh text not null unique, expires_at timestamptz not null);
create table if not exists public.mock_storage (bucket text not null, name text not null, bytes bytea not null, primary key (bucket, name));
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Test-only: anon/authenticated must be able to use the mock's tables through the mock server's own role switching.
grant select, insert, update, delete on auth.users to authenticated, anon;

-- Test-only storage stand-in (Supabase provides the real storage schema).
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text not null,
  owner uuid,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects, storage.buckets to authenticated, service_role;
create or replace function storage.foldername(name text) returns text[]
language sql immutable as $$ select string_to_array(name, '/') $$;
