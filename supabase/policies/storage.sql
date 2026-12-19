-- Private buckets with size and MIME limits, and workspace-aware object policies.
-- Run AFTER 002_multi_tenant.sql in Supabase (SQL Editor). Re-runnable.

-- 1) Buckets: private, size-limited, MIME allow-listed (the server also checks magic bytes).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('task-evidence', 'task-evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2) Helper: is the caller in a company together with the given user? (no emails, no roles exposed)
create or replace function public.shares_workspace_with(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.workspace_members a join public.workspace_members b on b.workspace_id = a.workspace_id
    where a.user_id = auth.uid() and b.user_id = p_user and a.status = 'active' and b.status = 'active')
$$;
revoke all on function public.shares_workspace_with(uuid) from public, anon, authenticated;
grant execute on function public.shares_workspace_with(uuid) to authenticated;

-- 3) Avatars: <user_id>/<random>.<ext>. Owners write; company colleagues may read (for team pages).
-- No direct authenticated INSERT policy: avatar uploads must pass the server magic-byte validator.
drop policy if exists "avatars: write own folder" on storage.objects;

drop policy if exists "avatars: read own or colleague" on storage.objects;
create policy "avatars: read own or colleague" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.shares_workspace_with(public.safe_uuid((storage.foldername(name))[1]))));

-- No direct authenticated DELETE policy: old avatar objects are removed server-side after profile update.
drop policy if exists "avatars: delete own" on storage.objects;

-- 4) Task evidence: <task_id>/<random>.<ext>. Only people who can see the task may read or add evidence.
-- No direct authenticated INSERT policy: uploads are server-mediated and file signatures are checked.
drop policy if exists "evidence: add if can see task" on storage.objects;

drop policy if exists "evidence: read if can see task" on storage.objects;
create policy "evidence: read if can see task" on storage.objects for select to authenticated
  using (bucket_id = 'task-evidence' and public.can_see_task(public.safe_uuid((storage.foldername(name))[1])));

drop policy if exists "evidence: delete if can manage task" on storage.objects;
create policy "evidence: delete if can manage task" on storage.objects for delete to authenticated
  using (bucket_id = 'task-evidence' and public.can_manage_task(public.safe_uuid((storage.foldername(name))[1])));
