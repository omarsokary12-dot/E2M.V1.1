-- E2M read-only production inspection queries.
-- Safe for Supabase SQL Editor: SELECT statements only; no resets, writes, grants or deletes.
-- Run after applying all E2M migrations and Storage policy files.

-- 1) Public application tables and their Row Level Security flags.
select n.nspname as schema_name,
       c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relkind in ('r', 'p')
 order by c.relname;

-- 2) Every installed public-schema policy, including its USING and WITH CHECK predicates.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  from pg_policies
 where schemaname = 'public'
 order by tablename, policyname;

-- 3) SECURITY DEFINER functions: the hardened search_path and effective role grants.
select n.nspname as schema_name,
       p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as identity_arguments,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer,
       coalesce(array_to_string(p.proconfig, ','), '') as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute,
       exists (
         select 1
           from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
          where acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
       ) as public_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.prokind in ('f', 'p')
   and p.prosecdef
 order by p.proname, identity_arguments;

-- 4) Auth user creation trigger: confirm the E2M trigger exists and is enabled.
select t.tgname,
       t.tgenabled,
       pg_get_triggerdef(t.oid, true) as trigger_definition
  from pg_trigger t
 where t.tgrelid = 'auth.users'::regclass
   and not t.tgisinternal
 order by t.tgname;

-- 5) Required private Storage buckets and upload constraints.
select id, name, public, file_size_limit, allowed_mime_types
  from storage.buckets
 where id in ('avatars', 'task-evidence', 'conversation-files')
 order by id;

-- 6) Storage object policies (no direct authenticated upload policy should exist for these buckets).
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  from pg_policies
 where schemaname = 'storage'
   and tablename = 'objects'
 order by policyname;

-- 7) Sensitive invite validation RPC must be unavailable to anon/authenticated and callable by service_role.
select has_function_privilege('anon', 'public.check_invite_code(text)', 'EXECUTE') as anon_can_check_invites,
       has_function_privilege('authenticated', 'public.check_invite_code(text)', 'EXECUTE') as authenticated_can_check_invites,
       has_function_privilege('service_role', 'public.check_invite_code(text)', 'EXECUTE') as service_role_can_check_invites;
