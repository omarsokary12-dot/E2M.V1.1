-- E2M additive security hardening. Apply AFTER 001, 002, 003 and Storage policy SQL.
-- Does not drop application data or rewrite historical migrations.
begin;

-- Prevent untrusted roles from creating objects in the exposed API schema (also protects pinned search paths).
revoke create on schema public from public, anon, authenticated;

-- 1) Revoke broad RPC execution from every currently installed public-schema function.
-- Functions are re-granted below only when deliberately part of the user/RLS API surface.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f', 'p')
  loop
    execute format('revoke all on routine %s from public, anon, authenticated, service_role', f.signature);
  end loop;
end $$;

-- New functions created by this migration owner in public must not inherit PUBLIC/anon/authenticated execute.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- 2) RLS helpers intentionally callable by authenticated queries/policies. They always resolve the caller
-- through auth.uid() and do not accept an arbitrary actor parameter.
grant execute on function public.level_rank(text) to authenticated;
grant execute on function public.my_role(uuid) to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_owner(uuid) to authenticated;
grant execute on function public.perm_level(uuid, text) to authenticated;
grant execute on function public.has_perm(uuid, text, text) to authenticated;
grant execute on function public.is_dept_leader(uuid, uuid) to authenticated;
grant execute on function public.has_dept_perm(uuid, text, text, uuid) to authenticated;
grant execute on function public.is_conversation_member(uuid) to authenticated;
grant execute on function public.can_see_task(uuid) to authenticated;
grant execute on function public.can_manage_task(uuid) to authenticated;
grant execute on function public.can_see_message(uuid) to authenticated;
grant execute on function public.safe_uuid(text) to authenticated;
grant execute on function public.is_admin() to authenticated;
do $$ begin
  if to_regprocedure('public.shares_workspace_with(uuid)') is not null then
    execute 'grant execute on function public.shares_workspace_with(uuid) to authenticated';
  end if;
end $$;

-- 3) Approved user-facing workflow RPCs. Each SECURITY DEFINER function performs its own membership,
-- role, permission and/or ownership checks. Trigger-only and internal write helpers remain ungranted.
grant execute on function public.get_onboarding_code() to authenticated;
grant execute on function public.rotate_invite_code(uuid) to authenticated;
grant execute on function public.revoke_invite_code(uuid) to authenticated;
grant execute on function public.create_task(uuid, text, text, text, date, date, uuid, uuid[]) to authenticated;
grant execute on function public.transition_assignment(uuid, uuid, text, jsonb) to authenticated;
grant execute on function public.create_conversation(uuid, text, text, uuid[]) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.grant_permission(uuid, uuid, text, text, text, uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
grant execute on function public.set_job_title(uuid, uuid, uuid) to authenticated;
grant execute on function public.set_member_department(uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.set_member_status(uuid, uuid, text) to authenticated;
grant execute on function public.team_directory(uuid) to authenticated;
grant execute on function public.workspace_people(uuid) to authenticated;
grant execute on function public.my_workspace() to authenticated;
grant execute on function public.my_permissions(uuid) to authenticated;
grant execute on function public.upsert_workspace_role(uuid, uuid, text, text) to authenticated;
grant execute on function public.set_role_permission(uuid, uuid, text, text) to authenticated;
grant execute on function public.delete_workspace_role(uuid, uuid) to authenticated;
grant execute on function public.set_member_custom_role(uuid, uuid, uuid) to authenticated;
grant execute on function public.rename_workspace(uuid, text) to authenticated;
grant execute on function public.add_task_assignees(uuid, uuid[]) to authenticated;
grant execute on function public.add_conversation_member(uuid, uuid) to authenticated;
grant execute on function public.leave_conversation(uuid) to authenticated;
grant execute on function public.complete_company_onboarding(text) to authenticated;
grant execute on function public.join_workspace_with_code(text) to authenticated;

-- 4) Invite-code preflight is an internal server-only RPC. No workspace/company name is returned.
create or replace function public.check_invite_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare valid_code boolean;
begin
  select exists (
    select 1 from public.invitation_codes i
     where i.code_hash = public.invite_hash(p_code)
       and i.revoked_at is null and i.expires_at > now()
       and (i.max_uses is null or i.uses_count < i.max_uses)
  ) into valid_code;
  return jsonb_build_object('valid', coalesce(valid_code, false));
end $$;
revoke all on function public.check_invite_code(text) from public, anon, authenticated;
grant execute on function public.check_invite_code(text) to service_role;

-- 5) Storage permission predicates. Use the same authorization as metadata insertion.
create or replace function public.can_upload_task_evidence(p_task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tasks t
     where t.id = p_task
       and public.can_see_task(t.id)
       and (public.can_manage_task(t.id) or exists (
         select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid()
       ))
  )
$$;

create or replace function public.can_upload_conversation_attachment(p_conv uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conv
       and public.is_conversation_member(c.id)
       and public.has_perm(c.workspace_id, 'messages', 'create')
  )
$$;
revoke all on function public.can_upload_task_evidence(uuid) from public, anon, authenticated;
revoke all on function public.can_upload_conversation_attachment(uuid) from public, anon, authenticated;
grant execute on function public.can_upload_task_evidence(uuid) to authenticated;
grant execute on function public.can_upload_conversation_attachment(uuid) to authenticated;

-- 6) Pin every SECURITY DEFINER function to a non-user-writable search path.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef = true
  loop
    execute format('alter routine %s set search_path = pg_catalog, public, extensions, pg_temp', f.signature);
  end loop;
end $$;

-- 7) Automated catalog view for operator audits; keep it outside the PostgREST-exposed public schema.
create schema if not exists e2m_private;
revoke all on schema e2m_private from public, anon, authenticated;
grant usage on schema e2m_private to service_role;
create or replace view e2m_private.security_function_inventory as
select n.nspname as schema_name,
       p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as identity_arguments,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer,
       p.provolatile as volatility,
       coalesce(array_to_string(p.proconfig, ','), '') as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute,
       exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
                where acl.grantee = 0 and acl.privilege_type = 'EXECUTE') as public_execute
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind in ('f', 'p');
revoke all on e2m_private.security_function_inventory from public, anon, authenticated;
grant select on e2m_private.security_function_inventory to service_role;

commit;
