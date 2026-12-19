-- Private bucket for conversation file attachments. Run AFTER 003_v1_api_extensions.sql. Re-runnable.
-- Objects are stored as <conversation_id>/<random>.<ext>. Only members of the conversation may
-- add or read them; only the uploader may delete. Downloads use short-lived signed URLs.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('conversation-files', 'conversation-files', false, 2097152,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- No direct authenticated INSERT policy: attachment upload must pass Express signature and metadata checks.
drop policy if exists "conversation files: add if member" on storage.objects;

drop policy if exists "conversation files: read if member" on storage.objects;
create policy "conversation files: read if member" on storage.objects for select to authenticated
  using (bucket_id = 'conversation-files'
         and public.is_conversation_member(public.safe_uuid((storage.foldername(name))[1])));

-- No direct authenticated DELETE policy: server-mediated cleanup avoids deleting another object's raw path.
drop policy if exists "conversation files: delete own" on storage.objects;
