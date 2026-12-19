-- =====================================================================
-- E2M 003 · Extensions required by the /api/v1 surface (additive only)
-- Run AFTER 002_multi_tenant.sql. Re-runnable (create ... if not exists, create or replace).
--
-- Nothing is dropped. No legacy_* table is touched. No existing policy is weakened.
-- Functions replaced in this file keep their signature and grants:
--   perm_level        adds one precedence layer: a custom role applies after explicit
--                     per-person grants and before the built-in role defaults.
--   set_member_role   also clears a custom role when someone is demoted to employee
--                     (a tightening: a demoted person keeps no delegated access).
--
-- Every function added here is revoked from PUBLIC and anon, then granted to authenticated only.
-- =====================================================================

-- ---------- 1. Custom roles (manager-only bundles of permissions) ------
create table if not exists public.workspace_roles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);
create index if not exists workspace_roles_ws_idx on public.workspace_roles (workspace_id);

create table if not exists public.workspace_role_permissions (
  role_id uuid not null references public.workspace_roles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  permission_key text not null references public.permissions(key),
  level text not null check (level in ('none', 'view', 'create', 'edit', 'manage')),
  primary key (role_id, permission_key)
);
create index if not exists workspace_role_permissions_ws_idx on public.workspace_role_permissions (workspace_id);

alter table public.workspace_members
  add column if not exists custom_role_id uuid references public.workspace_roles(id) on delete set null;
create index if not exists workspace_members_custom_role_idx on public.workspace_members (custom_role_id);

alter table public.workspace_roles enable row level security;
alter table public.workspace_role_permissions enable row level security;

drop policy if exists "workspace_roles: read with permission management" on public.workspace_roles;
create policy "workspace_roles: read with permission management" on public.workspace_roles
  for select to authenticated using (public.has_perm(workspace_id, 'permission_management', 'view'));

drop policy if exists "workspace_role_permissions: read with permission management" on public.workspace_role_permissions;
create policy "workspace_role_permissions: read with permission management" on public.workspace_role_permissions
  for select to authenticated using (public.has_perm(workspace_id, 'permission_management', 'view'));

-- No client write policies: roles change only through the security definer functions below.
revoke all on public.workspace_roles, public.workspace_role_permissions from anon, authenticated;
grant select on public.workspace_roles, public.workspace_role_permissions to authenticated;

-- ---------- 2. Recurring task rules (stored; execution needs a scheduler) ----
create table if not exists public.task_recurrence_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  template_id uuid not null references public.task_templates(id) on delete cascade,
  cadence text not null check (cadence in ('daily', 'weekly', 'monthly')),
  next_run_on date not null,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists task_recurrence_rules_ws_idx on public.task_recurrence_rules (workspace_id);

alter table public.task_recurrence_rules enable row level security;
drop policy if exists "task_recurrence_rules: read" on public.task_recurrence_rules;
create policy "task_recurrence_rules: read" on public.task_recurrence_rules
  for select to authenticated using (public.has_perm(workspace_id, 'task_management', 'view'));
drop policy if exists "task_recurrence_rules: write" on public.task_recurrence_rules;
create policy "task_recurrence_rules: write" on public.task_recurrence_rules
  for all to authenticated
  using (public.has_perm(workspace_id, 'task_management', 'edit'))
  with check (
    public.has_perm(workspace_id, 'task_management', 'edit')
    and exists (select 1 from public.task_templates t
                where t.id = task_recurrence_rules.template_id and t.workspace_id = task_recurrence_rules.workspace_id));
revoke all on public.task_recurrence_rules from anon;
grant select, insert, update, delete on public.task_recurrence_rules to authenticated;

-- ---------- 3. Conversation file attachments ------------------------------
create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 2097152),
  created_at timestamptz not null default now()
);
create index if not exists message_attachments_conv_idx on public.message_attachments (conversation_id, created_at desc);

alter table public.message_attachments enable row level security;
drop policy if exists "message_attachments: read as member" on public.message_attachments;
create policy "message_attachments: read as member" on public.message_attachments
  for select to authenticated using (public.is_conversation_member(conversation_id));
drop policy if exists "message_attachments: upload as member" on public.message_attachments;
create policy "message_attachments: upload as member" on public.message_attachments
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and public.is_conversation_member(conversation_id)
    and public.has_perm(workspace_id, 'messages', 'create')
    and exists (select 1 from public.conversations c
                where c.id = message_attachments.conversation_id and c.workspace_id = message_attachments.workspace_id));
drop policy if exists "message_attachments: delete own" on public.message_attachments;
create policy "message_attachments: delete own" on public.message_attachments
  for delete to authenticated using (uploaded_by = auth.uid() and public.is_conversation_member(conversation_id));
revoke all on public.message_attachments from anon;
grant select, insert, delete on public.message_attachments to authenticated;

-- ---------- 4. Authorization: custom role precedence -------------------
-- Same signature and grants as 002. Precedence: owner > explicit grant > custom role > role default.
create or replace function public.perm_level(p_ws uuid, p_key text) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r text; g text; cr uuid;
begin
  r := public.my_role(p_ws);
  if r is null then return 'none'; end if;
  if r = 'owner' then return 'manage'; end if;
  select mp.level into g from public.membership_permissions mp
   where mp.workspace_id = p_ws and mp.user_id = auth.uid() and mp.permission_key = p_key and mp.scope = 'workspace';
  if g is not null then return g; end if;
  select m.custom_role_id into cr from public.workspace_members m
   where m.workspace_id = p_ws and m.user_id = auth.uid();
  if cr is not null then
    select wrp.level into g from public.workspace_role_permissions wrp
     where wrp.role_id = cr and wrp.permission_key = p_key;
    if g is not null then return g; end if;
  end if;
  select rp.level into g from public.role_permissions rp where rp.role_key = r and rp.permission_key = p_key;
  return coalesce(g, 'none');
end $$;

-- Same behaviour as 002, plus: demotion to employee clears any custom role.
create or replace function public.set_member_role(p_ws uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare cur text;
begin
  if not public.is_owner(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role not in ('manager', 'employee') then raise exception 'invalid_role' using errcode = '22023'; end if;
  if p_user = auth.uid() then raise exception 'owner_protected' using errcode = '42501'; end if;
  select m.security_role into cur from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user;
  if cur is null then raise exception 'member_not_in_workspace' using errcode = '42501'; end if;
  if cur = 'owner' then raise exception 'owner_protected' using errcode = '42501'; end if;
  update public.workspace_members
     set security_role = p_role,
         custom_role_id = case when p_role = 'employee' then null else custom_role_id end
   where workspace_id = p_ws and user_id = p_user;
  if p_role = 'employee' then
    delete from public.membership_permissions where workspace_id = p_ws and user_id = p_user;
  end if;
  perform public.write_audit(p_ws, auth.uid(), p_user, 'role.changed', jsonb_build_object('from', cur, 'to', p_role));
end $$;

-- ---------- 5. Custom role management ------------------------------------
create or replace function public.upsert_workspace_role(p_ws uuid, p_id uuid, p_name text, p_description text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); nm text := trim(coalesce(p_name, '')); rid uuid;
begin
  if me is null or not public.has_perm(p_ws, 'permission_management', 'manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(nm) < 2 or char_length(nm) > 80 then raise exception 'role_name_invalid' using errcode = '22023'; end if;
  if char_length(coalesce(p_description, '')) > 500 then raise exception 'role_description_invalid' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.workspace_roles (workspace_id, name, description, created_by)
    values (p_ws, nm, coalesce(p_description, ''), me) returning id into rid;
    perform public.write_audit(p_ws, me, null, 'role.created', jsonb_build_object('role', rid, 'name', nm));
  else
    update public.workspace_roles set name = nm, description = coalesce(p_description, ''), updated_at = now()
     where id = p_id and workspace_id = p_ws returning id into rid;
    if rid is null then raise exception 'role_missing' using errcode = 'P0002'; end if;
    perform public.write_audit(p_ws, me, null, 'role.updated', jsonb_build_object('role', rid, 'name', nm));
  end if;
  return rid;
end $$;

-- p_level null removes the permission from the role. Setting a level needs the caller to hold it.
create or replace function public.set_role_permission(p_ws uuid, p_role uuid, p_key text, p_level text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); current_level text; need text;
begin
  if me is null or not public.has_perm(p_ws, 'permission_management', 'manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.permissions pk where pk.key = p_key) then
    raise exception 'invalid_permission' using errcode = '22023';
  end if;
  if p_level is not null and p_level not in ('none', 'view', 'create', 'edit', 'manage') then
    raise exception 'invalid_level' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspace_roles r where r.id = p_role and r.workspace_id = p_ws) then
    raise exception 'role_missing' using errcode = 'P0002';
  end if;
  select wrp.level into current_level from public.workspace_role_permissions wrp
   where wrp.role_id = p_role and wrp.permission_key = p_key;
  need := coalesce(p_level, current_level, 'none');
  if not (public.is_owner(p_ws) or public.has_perm(p_ws, p_key, need)) then
    raise exception 'exceeds_delegation_ceiling' using errcode = '42501';
  end if;
  if p_level is null then
    delete from public.workspace_role_permissions where role_id = p_role and permission_key = p_key;
  else
    insert into public.workspace_role_permissions (role_id, workspace_id, permission_key, level)
    values (p_role, p_ws, p_key, p_level)
    on conflict (role_id, permission_key) do update set level = excluded.level;
  end if;
  perform public.write_audit(p_ws, me, null, 'role.permission_set',
    jsonb_build_object('role', p_role, 'permission', p_key, 'level', p_level));
end $$;

create or replace function public.delete_workspace_role(p_ws uuid, p_role uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.has_perm(p_ws, 'permission_management', 'manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.workspace_roles where id = p_role and workspace_id = p_ws;
  if not found then raise exception 'role_missing' using errcode = 'P0002'; end if;
  perform public.write_audit(p_ws, me, null, 'role.deleted', jsonb_build_object('role', p_role));
end $$;

-- Assigns (or clears, with null) a custom role to a delegated manager.
-- The caller must hold every permission the role grants: no delegation beyond their own access.
create or replace function public.set_member_custom_role(p_ws uuid, p_user uuid, p_role uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); target text;
begin
  if me is null or not public.has_perm(p_ws, 'permission_management', 'manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user = me then raise exception 'cannot_change_own_grants' using errcode = '42501'; end if;
  select m.security_role into target from public.workspace_members m
   where m.workspace_id = p_ws and m.user_id = p_user;
  if target is null then raise exception 'member_not_in_workspace' using errcode = '42501'; end if;
  if target = 'owner' then raise exception 'owner_protected' using errcode = '42501'; end if;
  if p_role is not null then
    if target <> 'manager' then raise exception 'custom_role_managers_only' using errcode = '42501'; end if;
    if not exists (select 1 from public.workspace_roles r where r.id = p_role and r.workspace_id = p_ws) then
      raise exception 'role_missing' using errcode = 'P0002';
    end if;
    if not public.is_owner(p_ws) and exists (
      select 1 from public.workspace_role_permissions wrp
       where wrp.role_id = p_role and wrp.level <> 'none'
         and not public.has_perm(p_ws, wrp.permission_key, wrp.level)) then
      raise exception 'exceeds_delegation_ceiling' using errcode = '42501';
    end if;
  end if;
  update public.workspace_members set custom_role_id = p_role where workspace_id = p_ws and user_id = p_user;
  perform public.write_audit(p_ws, me, p_user, 'member.custom_role_changed', jsonb_build_object('role', p_role));
end $$;

create or replace function public.rename_workspace(p_ws uuid, p_name text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); nm text := trim(coalesce(p_name, ''));
begin
  if me is null or not public.is_owner(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(nm) < 2 or char_length(nm) > 120 then raise exception 'company_name_required' using errcode = '22023'; end if;
  update public.workspaces set name = nm, updated_at = now() where id = p_ws;
  perform public.write_audit(p_ws, me, null, 'workspace.renamed', jsonb_build_object('name', nm));
end $$;

-- ---------- 6. Tasks: add assignees to an existing task ------------------
-- Assignments stay in task_assignees; the existing assignee_guard trigger still checks membership,
-- and assignee_recompute still derives the task status.
create or replace function public.add_task_assignees(p_task uuid, p_users uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid(); t record; a uuid; added integer := 0; existing_count integer; uniq uuid[];
begin
  if me is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select tk.id, tk.workspace_id, tk.department_id, tk.status, tk.title into t
    from public.tasks tk where tk.id = p_task;
  if t.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not public.is_member(t.workspace_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.has_dept_perm(t.workspace_id, 'task_assignment', 'create', t.department_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.status = 'completed' then raise exception 'invalid_transition' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x), '{}') into uniq from unnest(coalesce(p_users, '{}')) as x where x is not null;
  select count(*) into existing_count from public.task_assignees ta where ta.task_id = p_task;
  if existing_count + cardinality(uniq) > 50 then raise exception 'too_many_assignees' using errcode = '22023'; end if;
  foreach a in array uniq loop
    if not exists (select 1 from public.task_assignees ta where ta.task_id = p_task and ta.user_id = a) then
      insert into public.task_assignees (task_id, workspace_id, user_id) values (p_task, t.workspace_id, a);
      added := added + 1;
      if a <> me then
        perform public.notify(t.workspace_id, a, 'task_assigned', 'New task assigned', t.title, '/task.html?id=' || p_task);
      end if;
    end if;
  end loop;
  if added > 0 then perform public.log_task(p_task, 'assignees.added', jsonb_build_object('count', added)); end if;
  return added;
end $$;

-- ---------- 7. Messaging: membership of group conversations --------------
create or replace function public.add_conversation_member(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); ws uuid; k_kind text; cnt integer;
begin
  select c.workspace_id, c.kind into ws, k_kind from public.conversations c where c.id = p_conv;
  if ws is null or not public.is_conversation_member(p_conv) then raise exception 'forbidden' using errcode = '42501'; end if;
  if k_kind <> 'group' then raise exception 'invalid_kind' using errcode = '22023'; end if;
  if not public.has_perm(ws, 'messages', 'create') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.workspace_members wm
                 where wm.workspace_id = ws and wm.user_id = p_user and wm.status = 'active') then
    raise exception 'member_not_in_workspace' using errcode = '42501';
  end if;
  if exists (select 1 from public.conversation_members cm where cm.conversation_id = p_conv and cm.user_id = p_user) then
    return;
  end if;
  select count(*) into cnt from public.conversation_members cm where cm.conversation_id = p_conv;
  if cnt >= 50 then raise exception 'invalid_group_size' using errcode = '22023'; end if;
  insert into public.conversation_members (conversation_id, workspace_id, user_id) values (p_conv, ws, p_user);
end $$;

create or replace function public.leave_conversation(p_conv uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k_kind text;
begin
  select c.kind into k_kind from public.conversations c where c.id = p_conv;
  if k_kind is null or not public.is_conversation_member(p_conv) then raise exception 'forbidden' using errcode = '42501'; end if;
  if k_kind <> 'group' then raise exception 'invalid_kind' using errcode = '22023'; end if;
  delete from public.conversation_members where conversation_id = p_conv and user_id = auth.uid();
end $$;

-- ---------- 8. Onboarding for an already signed-in account ---------------
-- The signup trigger (handle_new_user) remains the normal path. These functions cover an account
-- that exists and is verified but has no company yet. Both are idempotent for retries.
create or replace function public.complete_company_onboarding(p_name text) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  me uuid := auth.uid(); existing uuid; ws_id uuid; cname text; code text; title_id uuid; verified timestamptz;
begin
  if me is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text));
  select m.workspace_id into existing from public.workspace_members m where m.user_id = me;
  if existing is not null then return existing; end if;
  select u.email_confirmed_at into verified from auth.users u where u.id = me;
  if verified is null then raise exception 'email_not_verified' using errcode = '42501'; end if;
  cname := left(trim(coalesce(p_name, '')), 120);
  if char_length(cname) < 2 then raise exception 'company_name_required' using errcode = '22023'; end if;

  insert into public.workspaces (name, owner_id) values (cname, me) returning id into ws_id;
  insert into public.workspace_members (workspace_id, user_id, security_role, status)
    values (ws_id, me, 'owner', 'active');
  insert into public.workspace_settings (workspace_id) values (ws_id);
  perform public.seed_job_titles(ws_id);
  select jt.id into title_id from public.job_titles jt where jt.workspace_id = ws_id and jt.name = 'CEO';
  update public.workspace_members set job_title_id = title_id where workspace_id = ws_id and user_id = me;
  code := public.generate_invite_code();
  perform public.store_invite_code(ws_id, code, me, null);
  insert into public.onboarding_reveals (user_id, workspace_id, code) values (me, ws_id, code);
  perform public.write_audit(ws_id, me, me, 'workspace.created', jsonb_build_object('name', cname));
  return ws_id;
end $$;

create or replace function public.join_workspace_with_code(p_code text) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  me uuid := auth.uid(); existing uuid; inv record; title_id uuid; verified timestamptz;
begin
  if me is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text));
  select u.email_confirmed_at into verified from auth.users u where u.id = me;
  if verified is null then raise exception 'email_not_verified' using errcode = '42501'; end if;
  select i.* into inv from public.invitation_codes i
   where i.code_hash = public.invite_hash(p_code) for update;
  if inv.id is null or inv.revoked_at is not null or inv.expires_at <= now()
     or (inv.max_uses is not null and inv.uses_count >= inv.max_uses) then
    raise exception 'invalid_invite_code' using errcode = '22023';
  end if;
  select m.workspace_id into existing from public.workspace_members m where m.user_id = me;
  if existing is not null then
    if existing = inv.workspace_id then return existing; end if;
    raise exception 'already_in_company' using errcode = '42501';
  end if;
  update public.invitation_codes set uses_count = uses_count + 1 where id = inv.id;
  select jt.id into title_id from public.job_titles jt where jt.workspace_id = inv.workspace_id and jt.name = 'Employee';
  insert into public.workspace_members (workspace_id, user_id, security_role, job_title_id, status)
    values (inv.workspace_id, me, 'employee', title_id, 'active');
  perform public.write_audit(inv.workspace_id, me, me, 'member.joined', '{}'::jsonb);
  return inv.workspace_id;
end $$;

-- ---------- 9. Privileges for every function added above ------------------
revoke all on function public.upsert_workspace_role(uuid, uuid, text, text) from public, anon;
revoke all on function public.set_role_permission(uuid, uuid, text, text) from public, anon;
revoke all on function public.delete_workspace_role(uuid, uuid) from public, anon;
revoke all on function public.set_member_custom_role(uuid, uuid, uuid) from public, anon;
revoke all on function public.rename_workspace(uuid, text) from public, anon;
revoke all on function public.add_task_assignees(uuid, uuid[]) from public, anon;
revoke all on function public.add_conversation_member(uuid, uuid) from public, anon;
revoke all on function public.leave_conversation(uuid) from public, anon;
revoke all on function public.complete_company_onboarding(text) from public, anon;
revoke all on function public.join_workspace_with_code(text) from public, anon;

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
