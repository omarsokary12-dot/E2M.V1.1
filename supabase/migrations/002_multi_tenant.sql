-- =====================================================================
-- E2M 002 · Multi-tenant company workspaces
-- Run AFTER 001_init.sql (or on an empty project). Idempotent where possible.
-- MVP tables (profiles, tasks, messages) are RENAMED to legacy_*, never dropped.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- 0. Archive the MVP schema ----------------------------------
do $$
declare r record;
begin
  if to_regclass('public.profiles') is not null and to_regclass('public.legacy_profiles') is null then
    alter table public.profiles rename to legacy_profiles;
  end if;
  if to_regclass('public.tasks') is not null and to_regclass('public.legacy_tasks') is null then
    alter table public.tasks rename to legacy_tasks;
  end if;
  if to_regclass('public.messages') is not null and to_regclass('public.legacy_messages') is null then
    alter table public.messages rename to legacy_messages;
  end if;
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('legacy_profiles', 'legacy_tasks', 'legacy_messages') loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

revoke all on table public.legacy_profiles, public.legacy_tasks, public.legacy_messages from anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.is_admin();
drop function if exists public.handle_new_user();

-- ---------- 1. Reference tables ----------------------------------------
create table if not exists public.roles (
  key text primary key check (key in ('owner', 'manager', 'employee')),
  label text not null
);
insert into public.roles (key, label) values ('owner', 'Workspace Owner'), ('manager', 'Delegated Manager'), ('employee', 'Employee')
  on conflict (key) do nothing;

create table if not exists public.permissions (
  key text primary key,
  category text not null,
  label text not null
);
insert into public.permissions (key, category, label) values
  ('dashboard', 'Core', 'Dashboard'),
  ('team_management', 'People', 'Team management'),
  ('employee_profiles', 'People', 'Employee profiles'),
  ('task_management', 'Work', 'Task management'),
  ('task_creation', 'Work', 'Task creation'),
  ('task_assignment', 'Work', 'Task assignment'),
  ('task_approval', 'Work', 'Task approval'),
  ('messages', 'Communication', 'Messages'),
  ('reports', 'Insights', 'Reports'),
  ('analytics', 'Insights', 'Analytics'),
  ('departments', 'Organization', 'Departments'),
  ('organization', 'Organization', 'Organization'),
  ('notifications', 'Communication', 'Notifications'),
  ('settings', 'Organization', 'Settings'),
  ('invitation_codes', 'Organization', 'Invitation codes'),
  ('permission_management', 'Organization', 'Permission management'),
  ('audit_log', 'Insights', 'Audit log')
on conflict (key) do nothing;

create table if not exists public.role_permissions (
  role_key text not null references public.roles(key),
  permission_key text not null references public.permissions(key),
  level text not null check (level in ('none', 'view', 'create', 'edit', 'manage')),
  primary key (role_key, permission_key)
);
-- Default ceilings. Owner is always 'manage' (enforced in perm_level). Employees get a baseline only.
insert into public.role_permissions (role_key, permission_key, level) values
  ('employee', 'dashboard', 'view'), ('employee', 'employee_profiles', 'view'),
  ('employee', 'messages', 'create'), ('employee', 'notifications', 'edit'), ('employee', 'settings', 'edit')
on conflict do nothing;

-- ---------- 2. Tenant tables -------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '' check (char_length(full_name) <= 120),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  owner_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_titles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);
create index if not exists job_titles_ws_idx on public.job_titles (workspace_id);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade, -- one company per account
  security_role text not null check (security_role in ('owner', 'manager', 'employee')),
  job_title_id uuid references public.job_titles(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  joined_at timestamptz not null default now()
);
create index if not exists workspace_members_ws_idx on public.workspace_members (workspace_id);
create unique index if not exists workspace_one_owner on public.workspace_members (workspace_id) where security_role = 'owner';

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table if not exists public.department_members (
  department_id uuid not null references public.departments(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  is_leader boolean not null default false,
  primary key (department_id, user_id)
);
create unique index if not exists department_one_per_user on public.department_members (user_id);

create table if not exists public.membership_permissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references public.permissions(key),
  level text not null check (level in ('none', 'view', 'create', 'edit', 'manage')),
  scope text not null default 'workspace' check (scope in ('workspace', 'department')),
  department_id uuid references public.departments(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((scope = 'workspace' and department_id is null) or (scope = 'department' and department_id is not null))
);
create unique index if not exists perm_grant_workspace on public.membership_permissions (workspace_id, user_id, permission_key) where scope = 'workspace';
create unique index if not exists perm_grant_department on public.membership_permissions (workspace_id, user_id, permission_key, department_id) where scope = 'department';

create table if not exists public.workspace_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  completion_rule text not null default 'all_assignees' check (completion_rule in ('all_assignees', 'any_assignee')),
  timezone text not null default 'UTC' check (char_length(timezone) between 1 and 64),
  updated_at timestamptz not null default now()
);

create table if not exists public.invitation_codes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code_hash text not null unique,
  code_hint text not null check (char_length(code_hint) = 4),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0 check (uses_count >= 0),
  revoked_at timestamptz
);
create unique index if not exists invite_one_active_per_workspace on public.invitation_codes (workspace_id) where revoked_at is null;

-- One-time reveal of a freshly created company code. Deleted on first read.
create table if not exists public.onboarding_reveals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now()
);

-- ---------- 3. Tasks ----------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete restrict,
  department_id uuid references public.departments(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'assigned' check (status in ('assigned', 'in_progress', 'blocked', 'submitted_for_review', 'changes_requested', 'approved', 'completed')),
  start_date date,
  due_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_date is null or due_date is null or due_date >= start_date)
);
create index if not exists tasks_ws_status_idx on public.tasks (workspace_id, status);
create index if not exists tasks_ws_due_idx on public.tasks (workspace_id, due_date);
create index if not exists tasks_ws_created_idx on public.tasks (workspace_id, created_at desc);

create table if not exists public.task_assignees (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'assigned' check (status in ('assigned', 'in_progress', 'blocked', 'submitted_for_review', 'changes_requested', 'approved', 'completed')),
  progress integer not null default 0 check (progress between 0 and 100),
  blocker text check (blocker is null or char_length(blocker) <= 500),
  feedback text check (feedback is null or char_length(feedback) <= 2000),
  assigned_at timestamptz not null default now(),
  started_at timestamptz,
  submitted_at timestamptz,
  decided_at timestamptz,
  unique (task_id, user_id)
);
create index if not exists task_assignees_user_idx on public.task_assignees (user_id);
create index if not exists task_assignees_ws_idx on public.task_assignees (workspace_id);

create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists task_comments_task_idx on public.task_comments (task_id, created_at);

create table if not exists public.task_evidence (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('note', 'link', 'file')),
  content text check (content is null or char_length(content) <= 2000),
  storage_path text,
  file_name text check (file_name is null or char_length(file_name) <= 180),
  mime_type text,
  size_bytes integer check (size_bytes is null or size_bytes between 0 and 5242880),
  created_at timestamptz not null default now(),
  check (kind <> 'file' or storage_path is not null),
  check (kind = 'file' or content is not null)
);

create table if not exists public.task_activity (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event text not null check (char_length(event) <= 60),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists task_activity_task_idx on public.task_activity (task_id, created_at);

create table if not exists public.task_handoffs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  from_user_id uuid not null references auth.users(id) on delete cascade,
  to_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.task_dependencies (
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);

-- ---------- 3b. Task templates (reusable task definitions) -------------
create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

-- ---------- 4. Messaging ------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('direct', 'group')),
  title text check (title is null or char_length(title) <= 80),
  direct_key text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, direct_key),
  check ((kind = 'direct' and direct_key is not null) or (kind = 'group' and direct_key is null))
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists conv_members_user_idx on public.conversation_members (user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on public.messages (conversation_id, created_at);

create table if not exists public.message_reads (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- ---------- 5. Notifications, dashboards, audit, legal, AI --------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) <= 40),
  title text not null check (char_length(title) <= 160),
  body text check (body is null or char_length(body) <= 500),
  link text check (link is null or char_length(link) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app boolean not null default true,
  email boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_dashboards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  layout jsonb not null default '[]'::jsonb check (jsonb_typeof(layout) = 'array' and pg_column_size(layout) <= 20000),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id, name)
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  target_id uuid,
  event text not null check (char_length(event) <= 80),
  meta jsonb not null default '{}'::jsonb check (pg_column_size(meta) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists audit_ws_idx on public.audit_logs (workspace_id, created_at desc);

create table if not exists public.legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document text not null check (char_length(document) <= 60),
  version text not null check (char_length(version) <= 20),
  accepted_at timestamptz not null default now()
);

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled'))
);

-- =====================================================================
-- 6. Authorization helpers (SECURITY DEFINER, pinned search_path).
--    They read tables without RLS recursion and always use auth.uid().
-- =====================================================================
create or replace function public.level_rank(p text) returns integer
language sql immutable set search_path = public, pg_temp as $$
  select case p when 'none' then 0 when 'view' then 1 when 'create' then 2 when 'edit' then 3 when 'manage' then 4 else -1 end
$$;

create or replace function public.my_role(p_ws uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select m.security_role from public.workspace_members m
  where m.workspace_id = p_ws and m.user_id = auth.uid() and m.status = 'active'
$$;

create or replace function public.is_member(p_ws uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.my_role(p_ws) is not null
$$;

create or replace function public.is_owner(p_ws uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role(p_ws) = 'owner', false)
$$;

-- Effective workspace-level level for the caller. Owner = manage. Explicit grant beats role default.
create or replace function public.perm_level(p_ws uuid, p_key text) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r text; g text;
begin
  r := public.my_role(p_ws);
  if r is null then return 'none'; end if;
  if r = 'owner' then return 'manage'; end if;
  select mp.level into g from public.membership_permissions mp
   where mp.workspace_id = p_ws and mp.user_id = auth.uid() and mp.permission_key = p_key and mp.scope = 'workspace';
  if g is not null then return g; end if;
  select rp.level into g from public.role_permissions rp where rp.role_key = r and rp.permission_key = p_key;
  return coalesce(g, 'none');
end $$;

create or replace function public.has_perm(p_ws uuid, p_key text, p_level text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.level_rank(public.perm_level(p_ws, p_key)) >= public.level_rank(p_level)
$$;

create or replace function public.is_dept_leader(p_ws uuid, p_dept uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_dept is not null and public.is_member(p_ws) and exists (
    select 1 from public.department_members dm
    where dm.department_id = p_dept and dm.user_id = auth.uid() and dm.is_leader)
$$;

-- Department-scoped check. Leaders get edit on task management/approval/assignment in their own department.
create or replace function public.has_dept_perm(p_ws uuid, p_key text, p_level text, p_dept uuid) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.has_perm(p_ws, p_key, p_level) then return true; end if;
  if p_dept is null or not public.is_member(p_ws) then return false; end if;
  if public.is_dept_leader(p_ws, p_dept) and p_key in ('task_management', 'task_approval', 'task_assignment')
     and public.level_rank(p_level) <= public.level_rank('edit') then
    return true;
  end if;
  return exists (
    select 1 from public.membership_permissions mp
    where mp.workspace_id = p_ws and mp.user_id = auth.uid() and mp.permission_key = p_key
      and mp.scope = 'department' and mp.department_id = p_dept
      and public.level_rank(mp.level) >= public.level_rank(p_level));
end $$;

create or replace function public.is_conversation_member(p_conv uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    where cm.conversation_id = p_conv and cm.user_id = auth.uid() and public.is_member(c.workspace_id))
$$;

create or replace function public.can_see_task(p_task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tasks t
    where t.id = p_task and public.is_member(t.workspace_id) and (
      t.created_by = auth.uid()
      or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
      or public.has_dept_perm(t.workspace_id, 'task_management', 'view', t.department_id)
      or public.has_dept_perm(t.workspace_id, 'task_approval', 'view', t.department_id)))
$$;

create or replace function public.can_manage_task(p_task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tasks t
    where t.id = p_task and public.is_member(t.workspace_id) and (
      public.has_dept_perm(t.workspace_id, 'task_management', 'edit', t.department_id)
      or (t.created_by = auth.uid() and public.has_dept_perm(t.workspace_id, 'task_creation', 'create', t.department_id))))
$$;

create or replace function public.can_see_message(p_msg uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.messages m where m.id = p_msg and public.is_conversation_member(m.conversation_id))
$$;

create or replace function public.safe_uuid(p text) returns uuid
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

-- ---------- invitation codes -------------------------------------------
create or replace function public.normalize_invite(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select upper(regexp_replace(coalesce(p, ''), '[[:space:]]', '', 'g'))
$$;

create or replace function public.invite_hash(p text) returns text
language sql immutable set search_path = public, extensions, pg_temp as $$
  select encode(digest(public.normalize_invite(p), 'sha256'), 'hex')
$$;

-- E2M-XXXX-XXXX-XXXX, 60 bits, no ambiguous characters (no I, O, 0, 1).
create or replace function public.generate_invite_code() returns text
language plpgsql volatile set search_path = public, extensions, pg_temp as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea; out_code text := 'E2M'; g integer; i integer; j integer;
begin
  b := gen_random_bytes(12);
  for g in 0..2 loop
    out_code := out_code || '-';
    for i in 0..3 loop
      j := get_byte(b, g * 4 + i) % 32;
      out_code := out_code || substr(alphabet, j + 1, 1);
    end loop;
  end loop;
  return out_code;
end $$;

create or replace function public.store_invite_code(p_ws uuid, p_code text, p_actor uuid, p_max_uses integer) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  update public.invitation_codes set revoked_at = now() where workspace_id = p_ws and revoked_at is null;
  insert into public.invitation_codes (workspace_id, code_hash, code_hint, created_by, max_uses)
  values (p_ws, public.invite_hash(p_code), right(public.normalize_invite(p_code), 4), p_actor, p_max_uses);
end $$;

create or replace function public.seed_job_titles(p_ws uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.job_titles (workspace_id, name) values
    (p_ws, 'CEO'), (p_ws, 'Founder'), (p_ws, 'Owner'), (p_ws, 'General Manager'), (p_ws, 'Manager'),
    (p_ws, 'HR Manager'), (p_ws, 'Operations Manager'), (p_ws, 'Project Manager'), (p_ws, 'Team Leader'),
    (p_ws, 'Supervisor'), (p_ws, 'Department Head'), (p_ws, 'Finance'), (p_ws, 'Administrator'), (p_ws, 'Employee')
  on conflict do nothing
$$;

create or replace function public.write_audit(p_ws uuid, p_actor uuid, p_target uuid, p_event text, p_meta jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.audit_logs (workspace_id, actor_id, target_id, event, meta)
  values (p_ws, p_actor, p_target, p_event, coalesce(p_meta, '{}'::jsonb))
$$;

create or replace function public.notify(p_ws uuid, p_recipient uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.notifications (workspace_id, recipient_id, kind, title, body, link)
  values (p_ws, p_recipient, p_kind, left(p_title, 160), left(p_body, 500), left(p_link, 300))
$$;

create or replace function public.log_task(p_task uuid, p_event text, p_meta jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid;
begin
  select t.workspace_id into ws from public.tasks t where t.id = p_task;
  if ws is null then return; end if;
  insert into public.task_activity (task_id, workspace_id, actor_id, event, meta)
  values (p_task, ws, auth.uid(), p_event, coalesce(p_meta, '{}'::jsonb));
end $$;

-- ---------- 7. Triggers -------------------------------------------------
-- New auth account -> profile, and (atomically) company workspace or employee membership.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  acct text := meta ->> 'account_type';
  cname text; ws_id uuid; inv record; code text; title_id uuid;
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, left(coalesce(nullif(trim(meta ->> 'full_name'), ''), 'Member'), 120))
  on conflict (id) do nothing;

  if acct = 'company' then
    cname := left(trim(coalesce(meta ->> 'company_name', '')), 120);
    if char_length(cname) < 2 then raise exception 'company_name_required' using errcode = '22023'; end if;
    insert into public.workspaces (name, owner_id) values (cname, new.id) returning id into ws_id;
    insert into public.workspace_members (workspace_id, user_id, security_role, status)
      values (ws_id, new.id, 'owner', 'active');
    insert into public.workspace_settings (workspace_id) values (ws_id);
    perform public.seed_job_titles(ws_id);
    select jt.id into title_id from public.job_titles jt where jt.workspace_id = ws_id and jt.name = 'CEO';
    update public.workspace_members set job_title_id = title_id where workspace_id = ws_id and user_id = new.id;
    code := public.generate_invite_code();
    perform public.store_invite_code(ws_id, code, new.id, null);
    insert into public.onboarding_reveals (user_id, workspace_id, code) values (new.id, ws_id, code);
    perform public.write_audit(ws_id, new.id, new.id, 'workspace.created', jsonb_build_object('name', cname));

  elsif acct = 'employee' then
    select i.* into inv from public.invitation_codes i
     where i.code_hash = coalesce(nullif(meta ->> 'invite_code_hash', ''), public.invite_hash(meta ->> 'invite_code'))
     for update;
    if inv is null or inv.revoked_at is not null or inv.expires_at <= now()
       or (inv.max_uses is not null and inv.uses_count >= inv.max_uses) then
      raise exception 'invalid_invite_code' using errcode = '22023';
    end if;
    update public.invitation_codes set uses_count = uses_count + 1 where id = inv.id;
    select jt.id into title_id from public.job_titles jt where jt.workspace_id = inv.workspace_id and jt.name = 'Employee';
    insert into public.workspace_members (workspace_id, user_id, security_role, job_title_id, status)
      values (inv.workspace_id, new.id, 'employee', title_id, 'active');
    perform public.write_audit(inv.workspace_id, new.id, new.id, 'member.joined', '{}'::jsonb);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.protect_profile() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.id <> old.id or new.email is distinct from old.email then
    raise exception 'protected_profile_field' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile();

create or replace function public.tasks_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.workspace_id <> old.workspace_id or new.created_by <> old.created_by then
    raise exception 'immutable_task_field' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and coalesce(current_setting('e2m.task_status_internal', true), '') <> '1' then
    raise exception 'task_status_is_derived' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists tasks_guard_trg on public.tasks;
create trigger tasks_guard_trg before update on public.tasks
  for each row execute function public.tasks_guard();

create or replace function public.tasks_check_department() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.department_id is not null and not exists (
    select 1 from public.departments d where d.id = new.department_id and d.workspace_id = new.workspace_id) then
    raise exception 'invalid_department' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists tasks_department_trg on public.tasks;
create trigger tasks_department_trg before insert or update on public.tasks
  for each row execute function public.tasks_check_department();

-- Recomputes the task-level status from the per-assignee statuses (completion rule aware).
create or replace function public.recompute_task_status(p_task uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ws uuid; rule text; total integer; done integer; approved_n integer; new_status text;
begin
  select t.workspace_id into ws from public.tasks t where t.id = p_task;
  if ws is null then return; end if;
  select s.completion_rule into rule from public.workspace_settings s where s.workspace_id = ws;
  rule := coalesce(rule, 'all_assignees');
  select count(*), count(*) filter (where ta.status = 'completed'),
         count(*) filter (where ta.status in ('approved', 'completed'))
    into total, done, approved_n
    from public.task_assignees ta where ta.task_id = p_task;

  if total = 0 then new_status := 'assigned';
  elsif (rule = 'all_assignees' and done = total) or (rule = 'any_assignee' and done > 0) then new_status := 'completed';
  elsif approved_n = total then new_status := 'approved';
  elsif exists (select 1 from public.task_assignees ta where ta.task_id = p_task and ta.status = 'blocked') then new_status := 'blocked';
  elsif exists (select 1 from public.task_assignees ta where ta.task_id = p_task and ta.status = 'changes_requested') then new_status := 'changes_requested';
  elsif exists (select 1 from public.task_assignees ta where ta.task_id = p_task and ta.status = 'submitted_for_review') then new_status := 'submitted_for_review';
  elsif exists (select 1 from public.task_assignees ta where ta.task_id = p_task and ta.status = 'in_progress') then new_status := 'in_progress';
  else new_status := 'assigned';
  end if;

  perform set_config('e2m.task_status_internal', '1', true);
  update public.tasks t set status = new_status,
         completed_at = case when new_status = 'completed' then coalesce(t.completed_at, now()) else null end
   where t.id = p_task and (t.status <> new_status or (new_status = 'completed') is distinct from (t.completed_at is not null));
  perform set_config('e2m.task_status_internal', '', true);
end $$;

create or replace function public.assignee_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid;
begin
  select t.workspace_id into ws from public.tasks t where t.id = new.task_id;
  if ws is null or ws <> new.workspace_id then raise exception 'workspace_mismatch' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then raise exception 'assignee_is_immutable' using errcode = '42501'; end if;
  if not exists (select 1 from public.workspace_members m
                 where m.workspace_id = ws and m.user_id = new.user_id and m.status = 'active') then
    raise exception 'assignee_not_in_workspace' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists assignee_guard_trg on public.task_assignees;
create trigger assignee_guard_trg before insert or update on public.task_assignees
  for each row execute function public.assignee_guard();

create or replace function public.assignee_recompute() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.recompute_task_status(coalesce(new.task_id, old.task_id));
  return null;
end $$;
drop trigger if exists assignee_recompute_trg on public.task_assignees;
create trigger assignee_recompute_trg after insert or update of status, progress or delete on public.task_assignees
  for each row execute function public.assignee_recompute();

create or replace function public.comment_activity() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.log_task(new.task_id, 'comment.added', jsonb_build_object('comment_id', new.id));
  return null;
end $$;
drop trigger if exists comment_activity_trg on public.task_comments;
create trigger comment_activity_trg after insert on public.task_comments
  for each row execute function public.comment_activity();

create or replace function public.evidence_activity() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.log_task(new.task_id, 'evidence.added', jsonb_build_object('kind', new.kind, 'evidence_id', new.id));
  return null;
end $$;
drop trigger if exists evidence_activity_trg on public.task_evidence;
create trigger evidence_activity_trg after insert on public.task_evidence
  for each row execute function public.evidence_activity();

create or replace function public.dependency_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.tasks a join public.tasks b on b.workspace_id = a.workspace_id
                 where a.id = new.task_id and b.id = new.depends_on_id and a.workspace_id = new.workspace_id) then
    raise exception 'dependency_workspace_mismatch' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists dependency_guard_trg on public.task_dependencies;
create trigger dependency_guard_trg before insert on public.task_dependencies
  for each row execute function public.dependency_guard();

-- Rejects a dependency if the new link would close a loop (A -> B -> ... -> A).
create or replace function public.dependency_cycle_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (
    with recursive chain(id) as (
      select new.depends_on_id
      union
      select d.depends_on_id from public.task_dependencies d join chain c on d.task_id = c.id
    )
    select 1 from chain where id = new.task_id
  ) then
    raise exception 'dependency_cycle' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists dependency_cycle_trg on public.task_dependencies;
create trigger dependency_cycle_trg before insert on public.task_dependencies
  for each row execute function public.dependency_cycle_guard();

-- Blocks starting a task while any task it depends on is not completed yet.
create or replace function public.dependencies_satisfied(p_task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select not exists (
    select 1 from public.task_dependencies d join public.tasks up on up.id = d.depends_on_id
    where d.task_id = p_task and up.status not in ('completed'))
$$;

create or replace function public.message_before_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.conversations c where c.id = new.conversation_id and c.workspace_id = new.workspace_id) then
    raise exception 'workspace_mismatch' using errcode = '42501';
  end if;
  if not exists (select 1 from public.conversation_members cm where cm.conversation_id = new.conversation_id and cm.user_id = new.sender_id) then
    raise exception 'not_a_conversation_member' using errcode = '42501';
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.user_id = new.sender_id and wm.status = 'active') then
    raise exception 'not_a_conversation_member' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists message_before_trg on public.messages;
create trigger message_before_trg before insert on public.messages
  for each row execute function public.message_before_insert();

create or replace function public.message_after_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.notifications (workspace_id, recipient_id, kind, title, link)
  select new.workspace_id, cm.user_id, 'message', 'New message', '/messages.html?c=' || new.conversation_id
    from public.conversation_members cm
   where cm.conversation_id = new.conversation_id and cm.user_id <> new.sender_id;
  return null;
end $$;
drop trigger if exists message_after_trg on public.messages;
create trigger message_after_trg after insert on public.messages
  for each row execute function public.message_after_insert();

create or replace function public.audit_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'audit_logs_are_immutable' using errcode = '42501';
end $$;
drop trigger if exists audit_immutable_trg on public.audit_logs;
create trigger audit_immutable_trg before update or delete on public.audit_logs
  for each row execute function public.audit_immutable();

-- =====================================================================
-- 8. Row Level Security — deny by default, scoped by workspace membership and permissions
-- =====================================================================
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.job_titles enable row level security;
alter table public.workspace_members enable row level security;
alter table public.departments enable row level security;
alter table public.department_members enable row level security;
alter table public.membership_permissions enable row level security;
alter table public.workspace_settings enable row level security;
alter table public.invitation_codes enable row level security;
alter table public.onboarding_reveals enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_evidence enable row level security;
alter table public.task_activity enable row level security;
alter table public.task_handoffs enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reads enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.saved_dashboards enable row level security;
alter table public.audit_logs enable row level security;
alter table public.legal_acceptances enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.account_deletion_requests enable row level security;

-- Reference data
create policy "roles: read" on public.roles for select to authenticated using (true);
create policy "permissions: read" on public.permissions for select to authenticated using (true);
create policy "role_permissions: read" on public.role_permissions for select to authenticated using (true);

-- Profiles: self, or a teammate when the viewer can view team management in a shared workspace
create policy "profiles: self or team viewer" on public.profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.workspace_members tm
    where tm.user_id = profiles.id and public.has_perm(tm.workspace_id, 'team_management', 'view')
      and public.is_member(tm.workspace_id)));
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Workspaces
create policy "workspaces: members read" on public.workspaces for select to authenticated using (public.is_member(id));
create policy "workspaces: owner update" on public.workspaces for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));

-- Job titles: display labels only. They never grant permissions.
create policy "job_titles: read" on public.job_titles for select to authenticated using (public.is_member(workspace_id));
create policy "job_titles: manage" on public.job_titles for all to authenticated
  using (public.has_perm(workspace_id, 'team_management', 'edit'))
  with check (public.has_perm(workspace_id, 'team_management', 'edit'));

-- Memberships: never writable directly (role/title/status changes go through RPCs)
create policy "workspace_members: self or team viewer" on public.workspace_members for select to authenticated
  using (user_id = auth.uid() or public.has_perm(workspace_id, 'team_management', 'view'));

-- Departments
create policy "departments: read" on public.departments for select to authenticated using (public.is_member(workspace_id));
create policy "departments: manage" on public.departments for all to authenticated
  using (public.has_perm(workspace_id, 'departments', 'edit'))
  with check (public.has_perm(workspace_id, 'departments', 'edit'));
create policy "department_members: read" on public.department_members for select to authenticated using (public.is_member(workspace_id));

-- Explicit permission grants: visible to the user and to permission managers. Written only via grant_permission().
create policy "membership_permissions: self or manager" on public.membership_permissions for select to authenticated
  using (user_id = auth.uid() or public.has_perm(workspace_id, 'permission_management', 'view'));

create policy "workspace_settings: read" on public.workspace_settings for select to authenticated using (public.is_member(workspace_id));
create policy "workspace_settings: update" on public.workspace_settings for update to authenticated
  using (public.is_owner(workspace_id) or public.has_perm(workspace_id, 'settings', 'edit'))
  with check (public.is_owner(workspace_id) or public.has_perm(workspace_id, 'settings', 'edit'));

-- Invitation codes: hashes only; no client writes.
create policy "invitation_codes: manager read" on public.invitation_codes for select to authenticated
  using (public.has_perm(workspace_id, 'invitation_codes', 'view'));

-- onboarding_reveals: no policies at all. Read once through get_onboarding_code().

-- Tasks
create policy "tasks: read if can see" on public.tasks for select to authenticated using (public.can_see_task(id));
create policy "tasks: create as creator" on public.tasks for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(workspace_id)
              and public.has_dept_perm(workspace_id, 'task_creation', 'create', department_id));
create policy "tasks: update if can manage" on public.tasks for update to authenticated
  using (public.can_manage_task(id)) with check (public.can_manage_task(id));
create policy "tasks: delete if manager" on public.tasks for delete to authenticated
  using (public.is_owner(workspace_id) or public.has_dept_perm(workspace_id, 'task_management', 'manage', department_id));

alter table public.task_templates enable row level security;
create policy "task_templates: read" on public.task_templates for select to authenticated using (public.is_member(workspace_id));
create policy "task_templates: manage" on public.task_templates for all to authenticated
  using (public.has_perm(workspace_id, 'task_creation', 'create')) with check (public.has_perm(workspace_id, 'task_creation', 'create'));

-- Assignments: read only. Every change goes through transition_assignment() or create_task().
create policy "task_assignees: read if can see task" on public.task_assignees for select to authenticated
  using (public.can_see_task(task_id));

create policy "task_comments: read" on public.task_comments for select to authenticated using (public.can_see_task(task_id));
create policy "task_comments: write as author" on public.task_comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_see_task(task_id) and public.is_member(workspace_id));
create policy "task_comments: delete own or manager" on public.task_comments for delete to authenticated
  using (author_id = auth.uid() or public.can_manage_task(task_id));

create policy "task_evidence: read" on public.task_evidence for select to authenticated using (public.can_see_task(task_id));
create policy "task_evidence: add as assignee or manager" on public.task_evidence for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_see_task(task_id) and (
    public.can_manage_task(task_id)
    or exists (select 1 from public.task_assignees ta where ta.task_id = task_evidence.task_id and ta.user_id = auth.uid())));
create policy "task_evidence: delete own or manager" on public.task_evidence for delete to authenticated
  using (uploaded_by = auth.uid() or public.can_manage_task(task_id));

create policy "task_activity: read" on public.task_activity for select to authenticated using (public.can_see_task(task_id));
create policy "task_handoffs: read" on public.task_handoffs for select to authenticated using (public.can_see_task(task_id));
create policy "task_dependencies: read" on public.task_dependencies for select to authenticated using (public.can_see_task(task_id));
create policy "task_dependencies: manage" on public.task_dependencies for all to authenticated
  using (public.can_manage_task(task_id)) with check (public.can_manage_task(task_id));

-- Messaging: members only. Managers get no automatic access to private conversations.
create policy "conversations: members read" on public.conversations for select to authenticated using (public.is_conversation_member(id));
create policy "conversation_members: members read" on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id));
create policy "messages: members read" on public.messages for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "messages: members send" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_conversation_member(conversation_id) and public.is_member(workspace_id));
create policy "message_reads: own" on public.message_reads for select to authenticated using (user_id = auth.uid());
create policy "message_reads: record own" on public.message_reads for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_message(message_id));

-- Notifications: recipient only
create policy "notifications: recipient read" on public.notifications for select to authenticated using (recipient_id = auth.uid());
create policy "notifications: recipient mark read" on public.notifications for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy "notification_preferences: own" on public.notification_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Saved dashboards: owner only, and only for members allowed to see analytics
create policy "saved_dashboards: own read" on public.saved_dashboards for select to authenticated
  using (user_id = auth.uid() and public.is_member(workspace_id));
create policy "saved_dashboards: own write" on public.saved_dashboards for all to authenticated
  using (user_id = auth.uid() and public.has_perm(workspace_id, 'analytics', 'view'))
  with check (user_id = auth.uid() and public.has_perm(workspace_id, 'analytics', 'view'));

-- Audit log: readable by audit viewers only. Never writable by clients.
create policy "audit_logs: auditors read" on public.audit_logs for select to authenticated
  using (workspace_id is not null and public.has_perm(workspace_id, 'audit_log', 'view'));

create policy "legal_acceptances: own" on public.legal_acceptances for select to authenticated using (user_id = auth.uid());
create policy "legal_acceptances: record own" on public.legal_acceptances for insert to authenticated with check (user_id = auth.uid());
create policy "ai_conversations: own" on public.ai_conversations for all to authenticated
  using (user_id = auth.uid() and public.is_member(workspace_id)) with check (user_id = auth.uid() and public.is_member(workspace_id));
create policy "ai_messages: own" on public.ai_messages for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and exists (
    select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()));
create policy "account_deletion_requests: own" on public.account_deletion_requests for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- =====================================================================
-- 9. Workflow RPCs — the only path for role, title, membership, assignment and status changes.
-- =====================================================================
create or replace function public.check_invite_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare ws_name text;
begin
  select w.name into ws_name
    from public.invitation_codes i join public.workspaces w on w.id = i.workspace_id
   where i.code_hash = public.invite_hash(p_code) and i.revoked_at is null and i.expires_at > now()
     and (i.max_uses is null or i.uses_count < i.max_uses);
  if ws_name is null then
    return jsonb_build_object('valid', false);
  end if;
  return jsonb_build_object('valid', true, 'company_name', ws_name);
end $$;

create or replace function public.get_onboarding_code() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare c text;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  delete from public.onboarding_reveals where user_id = auth.uid() returning code into c;
  return c;
end $$;

create or replace function public.rotate_invite_code(p_ws uuid) returns text
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare code text;
begin
  if not (public.is_owner(p_ws) or public.has_perm(p_ws, 'invitation_codes', 'manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  code := public.generate_invite_code();
  perform public.store_invite_code(p_ws, code, auth.uid(), null);
  perform public.write_audit(p_ws, auth.uid(), null, 'invite.rotated', jsonb_build_object('hint', right(code, 4)));
  return code;
end $$;

create or replace function public.revoke_invite_code(p_ws uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (public.is_owner(p_ws) or public.has_perm(p_ws, 'invitation_codes', 'manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.invitation_codes set revoked_at = now() where workspace_id = p_ws and revoked_at is null;
  perform public.write_audit(p_ws, auth.uid(), null, 'invite.revoked', '{}'::jsonb);
end $$;

create or replace function public.create_task(p_ws uuid, p_title text, p_description text, p_priority text,
  p_start date, p_due date, p_department uuid, p_assignees uuid[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid(); tid uuid; a uuid; uniq uuid[];
begin
  if me is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not public.is_member(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.has_dept_perm(p_ws, 'task_creation', 'create', p_department) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct x), '{}') into uniq from unnest(coalesce(p_assignees, '{}')) as x where x is not null;
  if cardinality(uniq) > 0 and not public.has_dept_perm(p_ws, 'task_assignment', 'create', p_department) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if cardinality(uniq) > 50 then raise exception 'too_many_assignees' using errcode = '22023'; end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  insert into public.tasks (workspace_id, created_by, department_id, title, description, priority, start_date, due_date)
  values (p_ws, me, p_department, trim(p_title), coalesce(p_description, ''), coalesce(p_priority, 'normal'), p_start, p_due)
  returning id into tid;
  foreach a in array uniq loop
    insert into public.task_assignees (task_id, workspace_id, user_id) values (tid, p_ws, a);
    if a <> me then
      perform public.notify(p_ws, a, 'task_assigned', 'New task assigned', trim(p_title), '/task.html?id=' || tid);
    end if;
  end loop;
  insert into public.task_activity (task_id, workspace_id, actor_id, event, meta)
  values (tid, p_ws, me, 'task.created', jsonb_build_object('assignees', cardinality(uniq)));
  return tid;
end $$;

create or replace function public.transition_assignment(p_task uuid, p_user uuid, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid(); t record; a record; is_self boolean; can_review boolean; can_reassign boolean;
  newstatus text; reason text; fb text; prog integer; new_user uuid; updated record;
begin
  if me is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into t from public.tasks where id = p_task;
  if not found or not public.can_see_task(p_task) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into a from public.task_assignees where task_id = p_task and user_id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  is_self := me = p_user;
  can_review := public.has_dept_perm(t.workspace_id, 'task_approval', 'edit', t.department_id);
  can_reassign := public.has_dept_perm(t.workspace_id, 'task_assignment', 'edit', t.department_id)
                  or public.has_dept_perm(t.workspace_id, 'task_management', 'edit', t.department_id);
  reason := nullif(trim(coalesce(p_payload ->> 'reason', '')), '');
  fb := nullif(trim(coalesce(p_payload ->> 'feedback', '')), '');
  if fb is not null and char_length(fb) > 2000 then raise exception 'invalid_feedback' using errcode = '22023'; end if;

  if p_action = 'start' then
    if not is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status not in ('assigned', 'changes_requested') then raise exception 'invalid_transition' using errcode = '22023'; end if;
    if not public.dependencies_satisfied(p_task) then raise exception 'dependencies_not_complete' using errcode = '22023'; end if;
    newstatus := 'in_progress';
  elsif p_action = 'progress' then
    if not is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status <> 'in_progress' then raise exception 'invalid_transition' using errcode = '22023'; end if;
    if coalesce(p_payload ->> 'progress', '') !~ '^[0-9]{1,3}$' then raise exception 'invalid_progress' using errcode = '22023'; end if;
    prog := (p_payload ->> 'progress')::integer;
    if prog > 99 then raise exception 'invalid_progress' using errcode = '22023'; end if;
    newstatus := 'in_progress';
  elsif p_action = 'block' then
    if not is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status not in ('assigned', 'in_progress') then raise exception 'invalid_transition' using errcode = '22023'; end if;
    if reason is null or char_length(reason) > 500 then raise exception 'invalid_reason' using errcode = '22023'; end if;
    newstatus := 'blocked';
  elsif p_action = 'unblock' then
    if not is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status <> 'blocked' then raise exception 'invalid_transition' using errcode = '22023'; end if;
    newstatus := 'in_progress';
  elsif p_action = 'submit' then
    if not is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status not in ('in_progress', 'changes_requested') then raise exception 'invalid_transition' using errcode = '22023'; end if;
    newstatus := 'submitted_for_review';
  elsif p_action = 'approve' then
    if not can_review or is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status <> 'submitted_for_review' then raise exception 'invalid_transition' using errcode = '22023'; end if;
    newstatus := 'approved';
  elsif p_action = 'request_changes' then
    if not can_review or is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status <> 'submitted_for_review' then raise exception 'invalid_transition' using errcode = '22023'; end if;
    if fb is null then raise exception 'feedback_required' using errcode = '22023'; end if;
    newstatus := 'changes_requested';
  elsif p_action = 'complete' then
    if not can_review or is_self then raise exception 'forbidden' using errcode = '42501'; end if;
    if a.status <> 'approved' then raise exception 'invalid_transition' using errcode = '22023'; end if;
    newstatus := 'completed';
  elsif p_action = 'reassign' then
    if not can_reassign then raise exception 'forbidden' using errcode = '42501'; end if;
    if reason is null or char_length(reason) > 500 then raise exception 'invalid_reason' using errcode = '22023'; end if;
    new_user := public.safe_uuid(p_payload ->> 'new_user');
    if new_user is null or new_user = p_user then raise exception 'invalid_assignee' using errcode = '22023'; end if;
    if exists (select 1 from public.task_assignees where task_id = p_task and user_id = new_user) then
      raise exception 'already_assigned' using errcode = '22023';
    end if;
    insert into public.task_handoffs (task_id, workspace_id, from_user_id, to_user_id, reason, actor_id)
    values (p_task, t.workspace_id, p_user, new_user, reason, me);
    delete from public.task_assignees where id = a.id;
    insert into public.task_assignees (task_id, workspace_id, user_id) values (p_task, t.workspace_id, new_user)
    returning * into updated;
    perform public.notify(t.workspace_id, new_user, 'task_assigned', 'Task handed to you', t.title, '/task.html?id=' || p_task);
    insert into public.task_activity (task_id, workspace_id, actor_id, event, meta)
    values (p_task, t.workspace_id, me, 'assignment.reassigned',
            jsonb_build_object('from', p_user, 'to', new_user, 'reason', reason));
    return jsonb_build_object('assignment', to_jsonb(updated), 'task_status', (select status from public.tasks where id = p_task));
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  update public.task_assignees set
    status = newstatus,
    progress = case when p_action = 'progress' then prog when p_action = 'submit' then 100 else progress end,
    blocker = case when p_action = 'block' then reason when p_action = 'unblock' then null else blocker end,
    feedback = case when p_action in ('approve', 'request_changes') then coalesce(fb, feedback) else feedback end,
    started_at = case when p_action = 'start' then coalesce(started_at, now()) else started_at end,
    submitted_at = case when p_action = 'submit' then now() else submitted_at end,
    decided_at = case when p_action in ('approve', 'request_changes', 'complete') then now() else decided_at end
  where id = a.id
  returning * into updated;

  perform public.recompute_task_status(p_task);
  insert into public.task_activity (task_id, workspace_id, actor_id, event, meta)
  values (p_task, t.workspace_id, me, 'assignment.' || p_action,
          jsonb_build_object('user', p_user, 'status', newstatus));

  if p_action = 'submit' and t.created_by <> me then
    perform public.notify(t.workspace_id, t.created_by, 'submitted_for_review', 'Work submitted for review', t.title, '/task.html?id=' || p_task);
  elsif p_action in ('approve', 'request_changes', 'complete') and p_user <> me then
    perform public.notify(t.workspace_id, p_user, 'review_decision', 'Review update: ' || replace(newstatus, '_', ' '), t.title, '/task.html?id=' || p_task);
  end if;

  return jsonb_build_object('assignment', to_jsonb(updated), 'task_status', (select status from public.tasks where id = p_task));
end $$;

create or replace function public.create_conversation(p_ws uuid, p_kind text, p_title text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid(); cid uuid; others uuid[]; dkey text; existing uuid; m uuid;
begin
  if me is null or not public.is_member(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct x), '{}') into others from unnest(coalesce(p_members, '{}')) as x where x is not null and x <> me;
  foreach m in array others loop
    if not exists (select 1 from public.workspace_members wm where wm.workspace_id = p_ws and wm.user_id = m and wm.status = 'active') then
      raise exception 'member_not_in_workspace' using errcode = '42501';
    end if;
  end loop;
  if p_kind = 'direct' then
    if cardinality(others) <> 1 then raise exception 'invalid_direct_conversation' using errcode = '22023'; end if;
    dkey := least(me, others[1])::text || ':' || greatest(me, others[1])::text;
    select c.id into existing from public.conversations c where c.workspace_id = p_ws and c.direct_key = dkey;
    if existing is not null then return existing; end if;
    insert into public.conversations (workspace_id, kind, direct_key, created_by) values (p_ws, 'direct', dkey, me)
    returning id into cid;
  elsif p_kind = 'group' then
    if not public.has_perm(p_ws, 'messages', 'create') then raise exception 'forbidden' using errcode = '42501'; end if;
    if cardinality(others) < 1 or cardinality(others) > 49 then raise exception 'invalid_group_size' using errcode = '22023'; end if;
    insert into public.conversations (workspace_id, kind, title, created_by)
    values (p_ws, 'group', nullif(left(trim(coalesce(p_title, '')), 80), ''), me) returning id into cid;
  else
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  insert into public.conversation_members (conversation_id, workspace_id, user_id) values (cid, p_ws, me);
  foreach m in array others loop
    insert into public.conversation_members (conversation_id, workspace_id, user_id) values (cid, p_ws, m);
  end loop;
  return cid;
end $$;

create or replace function public.mark_conversation_read(p_conv uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if not public.is_conversation_member(p_conv) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.message_reads (message_id, user_id)
  select m.id, auth.uid() from public.messages m where m.conversation_id = p_conv and m.sender_id <> auth.uid()
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.grant_permission(p_ws uuid, p_user uuid, p_key text, p_level text,
  p_scope text, p_dept uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); target_role text; ok boolean;
begin
  if me is null or not public.is_member(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.has_perm(p_ws, 'permission_management', 'manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.permissions where key = p_key) then raise exception 'invalid_permission' using errcode = '22023'; end if;
  if p_level not in ('none', 'view', 'create', 'edit', 'manage') then raise exception 'invalid_level' using errcode = '22023'; end if;
  if p_scope not in ('workspace', 'department') then raise exception 'invalid_scope' using errcode = '22023'; end if;
  if p_user = me then raise exception 'cannot_change_own_grants' using errcode = '42501'; end if;
  select m.security_role into target_role from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user;
  if target_role is null then raise exception 'member_not_in_workspace' using errcode = '42501'; end if;
  if target_role = 'owner' then raise exception 'owner_protected' using errcode = '42501'; end if;
  if p_scope = 'department' and not exists (select 1 from public.departments d where d.id = p_dept and d.workspace_id = p_ws) then
    raise exception 'invalid_department' using errcode = '22023';
  end if;
  if p_scope = 'workspace' then p_dept := null; end if;
  -- Delegation ceiling: you can only grant what you hold yourself.
  ok := public.is_owner(p_ws) or public.has_dept_perm(p_ws, p_key, p_level, p_dept);
  if not ok then raise exception 'exceeds_delegation_ceiling' using errcode = '42501'; end if;

  if p_scope = 'workspace' then
    insert into public.membership_permissions (workspace_id, user_id, permission_key, level, scope, granted_by)
    values (p_ws, p_user, p_key, p_level, 'workspace', me)
    on conflict (workspace_id, user_id, permission_key) where scope = 'workspace'
    do update set level = excluded.level, granted_by = excluded.granted_by;
  else
    insert into public.membership_permissions (workspace_id, user_id, permission_key, level, scope, department_id, granted_by)
    values (p_ws, p_user, p_key, p_level, 'department', p_dept, me)
    on conflict (workspace_id, user_id, permission_key, department_id) where scope = 'department'
    do update set level = excluded.level, granted_by = excluded.granted_by;
  end if;
  perform public.write_audit(p_ws, me, p_user, 'permission.granted',
    jsonb_build_object('permission', p_key, 'level', p_level, 'scope', p_scope, 'department', p_dept));
  return jsonb_build_object('ok', true);
end $$;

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
  update public.workspace_members set security_role = p_role where workspace_id = p_ws and user_id = p_user;
  if p_role = 'employee' then
    delete from public.membership_permissions where workspace_id = p_ws and user_id = p_user;
  end if;
  perform public.write_audit(p_ws, auth.uid(), p_user, 'role.changed', jsonb_build_object('from', cur, 'to', p_role));
end $$;

create or replace function public.transfer_ownership(p_ws uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_owner(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'invalid_assignee' using errcode = '22023'; end if;
  if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user and m.status = 'active') then
    raise exception 'member_not_in_workspace' using errcode = '42501';
  end if;
  update public.workspace_members set security_role = 'manager' where workspace_id = p_ws and user_id = auth.uid();
  update public.workspace_members set security_role = 'owner' where workspace_id = p_ws and user_id = p_user;
  update public.workspaces set owner_id = p_user where id = p_ws;
  perform public.write_audit(p_ws, auth.uid(), p_user, 'ownership.transferred', '{}'::jsonb);
end $$;

create or replace function public.set_job_title(p_ws uuid, p_user uuid, p_title uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare target_role text;
begin
  if not public.has_perm(p_ws, 'team_management', 'edit') then raise exception 'forbidden' using errcode = '42501'; end if;
  select m.security_role into target_role from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user;
  if target_role is null then raise exception 'member_not_in_workspace' using errcode = '42501'; end if;
  if target_role = 'owner' and not public.is_owner(p_ws) then raise exception 'owner_protected' using errcode = '42501'; end if;
  if p_title is not null and not exists (select 1 from public.job_titles jt where jt.id = p_title and jt.workspace_id = p_ws) then
    raise exception 'invalid_job_title' using errcode = '22023';
  end if;
  update public.workspace_members set job_title_id = p_title where workspace_id = p_ws and user_id = p_user;
  perform public.write_audit(p_ws, auth.uid(), p_user, 'title.changed', jsonb_build_object('title', p_title));
end $$;

create or replace function public.set_member_department(p_ws uuid, p_user uuid, p_dept uuid, p_leader boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_perm(p_ws, 'departments', 'edit') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user and m.status = 'active') then
    raise exception 'member_not_in_workspace' using errcode = '42501';
  end if;
  if p_dept is not null and not exists (select 1 from public.departments d where d.id = p_dept and d.workspace_id = p_ws) then
    raise exception 'invalid_department' using errcode = '22023';
  end if;
  delete from public.department_members where user_id = p_user;
  if p_dept is not null then
    insert into public.department_members (department_id, workspace_id, user_id, is_leader)
    values (p_dept, p_ws, p_user, coalesce(p_leader, false));
  end if;
  perform public.write_audit(p_ws, auth.uid(), p_user, 'department.changed', jsonb_build_object('department', p_dept, 'leader', coalesce(p_leader, false)));
end $$;

create or replace function public.set_member_status(p_ws uuid, p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare target_role text;
begin
  if not public.has_perm(p_ws, 'team_management', 'manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('active', 'suspended') then raise exception 'invalid_status' using errcode = '22023'; end if;
  select m.security_role into target_role from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user;
  if target_role is null then raise exception 'member_not_in_workspace' using errcode = '42501'; end if;
  if target_role = 'owner' then raise exception 'owner_protected' using errcode = '42501'; end if;
  update public.workspace_members set status = p_status where workspace_id = p_ws and user_id = p_user;
  perform public.write_audit(p_ws, auth.uid(), p_user, 'member.status_changed', jsonb_build_object('status', p_status));
end $$;

-- Directory with emails. Only for viewers with team management view (or the owner).
create or replace function public.team_directory(p_ws uuid)
returns table (user_id uuid, full_name text, email text, security_role text, job_title text, department text,
               status text, joined_at timestamptz, active_tasks integer, overdue_tasks integer, completed_tasks integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id, p.full_name, p.email, m.security_role, jt.name, d.name, m.status, m.joined_at,
    (select count(*)::integer from public.task_assignees ta join public.tasks t on t.id = ta.task_id
      where ta.user_id = m.user_id and ta.status not in ('approved', 'completed') and public.can_see_task(t.id)),
    (select count(*)::integer from public.task_assignees ta join public.tasks t on t.id = ta.task_id
      where ta.user_id = m.user_id and ta.status not in ('approved', 'completed') and t.due_date < current_date and public.can_see_task(t.id)),
    (select count(*)::integer from public.task_assignees ta join public.tasks t on t.id = ta.task_id
      where ta.user_id = m.user_id and ta.status in ('approved', 'completed') and public.can_see_task(t.id))
  from public.workspace_members m
  join public.profiles p on p.id = m.user_id
  left join public.job_titles jt on jt.id = m.job_title_id
  left join public.department_members dm on dm.user_id = m.user_id
  left join public.departments d on d.id = dm.department_id
  where m.workspace_id = p_ws
    and (public.is_owner(p_ws) or public.has_perm(p_ws, 'team_management', 'view'))
  order by m.joined_at
$$;

-- Colleague names for everyone in the workspace. Deliberately excludes emails and security roles.
drop function if exists public.workspace_people(uuid);
create or replace function public.workspace_people(p_ws uuid)
returns table (user_id uuid, full_name text, avatar_path text, job_title text, department text, status text)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id, p.full_name, p.avatar_path, jt.name, d.name, m.status
  from public.workspace_members m
  join public.profiles p on p.id = m.user_id
  left join public.job_titles jt on jt.id = m.job_title_id
  left join public.department_members dm on dm.user_id = m.user_id
  left join public.departments d on d.id = dm.department_id
  where m.workspace_id = p_ws and public.is_member(p_ws)
  order by p.full_name
$$;

-- ---------- 9b. Session context for the UI (security definer, returns only the caller's own data) --
create or replace function public.my_workspace() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select jsonb_build_object('workspace_id', m.workspace_id, 'name', w.name, 'role', m.security_role,
      'status', m.status, 'job_title', jt.name, 'job_title_id', m.job_title_id, 'department', d.name,
      'department_id', dm.department_id, 'is_leader', coalesce(dm.is_leader, false), 'joined_at', m.joined_at)
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    left join public.job_titles jt on jt.id = m.job_title_id
    left join public.department_members dm on dm.user_id = m.user_id
    left join public.departments d on d.id = dm.department_id
    where m.user_id = auth.uid()), '{}'::jsonb)
$$;

create or replace function public.my_permissions(p_ws uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(p.key, public.perm_level(p_ws, p.key)), '{}'::jsonb)
  from public.permissions p
  where public.is_member(p_ws)
$$;

-- ---------- 10. Grants -------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from public;
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on table public.onboarding_reveals from authenticated;
revoke update, delete on table public.audit_logs from authenticated;
revoke all on table public.legacy_profiles, public.legacy_tasks, public.legacy_messages from authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on function public.check_invite_code(text) to anon, authenticated;

-- ---------- 11. Realtime (only where the publication exists, i.e. on Supabase) -----
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
  end if;
end $$;
