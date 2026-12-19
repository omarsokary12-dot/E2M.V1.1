-- E2M schema, triggers and Row Level Security.
-- Run once in Supabase: Dashboard -> SQL Editor -> paste -> Run. Safe to re-run.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  role text not null default 'employee' check (role in ('admin', 'manager', 'employee')),
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  assignee_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists tasks_owner_idx on public.tasks (owner_id);
create index if not exists tasks_assignee_idx on public.tasks (assignee_id);
create index if not exists messages_pair_idx on public.messages (sender_id, recipient_id, created_at);

-- Creates a profile automatically whenever someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tasks_touch_updated_at on public.tasks;
create trigger tasks_touch_updated_at
  before update on public.tasks
  for each row execute function public.touch_updated_at();

-- True when the signed-in user is an admin. security definer avoids recursion inside policies.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.messages enable row level security;

-- Profiles: every signed-in user can see the team directory.
drop policy if exists "profiles: read team" on public.profiles;
create policy "profiles: read team" on public.profiles
  for select to authenticated using (true);

-- Users edit their own name but cannot change their own role.
drop policy if exists "profiles: update own name" on public.profiles;
create policy "profiles: update own name" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select p.role from public.profiles p where p.id = auth.uid()));

-- Admins can change any member's role.
drop policy if exists "profiles: admins update any" on public.profiles;
create policy "profiles: admins update any" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Tasks: owners and assignees can see a task. Only the owner creates and deletes.
drop policy if exists "tasks: read own or assigned" on public.tasks;
create policy "tasks: read own or assigned" on public.tasks
  for select to authenticated using (owner_id = auth.uid() or assignee_id = auth.uid());

drop policy if exists "tasks: insert as owner" on public.tasks;
create policy "tasks: insert as owner" on public.tasks
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "tasks: update by owner or assignee" on public.tasks;
create policy "tasks: update by owner or assignee" on public.tasks
  for update to authenticated
  using (owner_id = auth.uid() or assignee_id = auth.uid())
  with check (owner_id = auth.uid() or assignee_id = auth.uid());

drop policy if exists "tasks: delete by owner" on public.tasks;
create policy "tasks: delete by owner" on public.tasks
  for delete to authenticated using (owner_id = auth.uid());

-- Messages: only the two people in a conversation can read it. Users send as themselves only.
drop policy if exists "messages: read participants" on public.messages;
create policy "messages: read participants" on public.messages
  for select to authenticated using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists "messages: insert as sender" on public.messages;
create policy "messages: insert as sender" on public.messages
  for insert to authenticated with check (sender_id = auth.uid());

-- Nothing is granted to the anon role, so signed-out visitors can read no rows.
revoke all on public.profiles, public.tasks, public.messages from anon;
