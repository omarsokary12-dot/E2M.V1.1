# E2M database setup

Run these in order in the Supabase SQL Editor (or with the Supabase CLI) on a new project. Every file is re-runnable.

| Order | File | Purpose |
| --- | --- | --- |
| 1 | `supabase/migrations/001_init.sql` | Original MVP schema. Kept as history. |
| 2 | `supabase/migrations/002_multi_tenant.sql` | Companies, memberships, permissions, tasks, messaging, invitation codes, RLS. The MVP tables are renamed to `legacy_profiles`, `legacy_tasks`, `legacy_messages`. Nothing is dropped. |
| 3 | `supabase/migrations/003_v1_api_extensions.sql` | Additive: custom roles, recurring-rule table, message attachments table, onboarding and join functions, task-assignee and conversation-member functions, company rename. |
| 4 | `supabase/policies/storage.sql` | Private buckets `avatars` and `task-evidence` with size and type limits, and object policies. |
| 5 | `supabase/policies/storage-conversations.sql` | Private bucket `conversation-files` (2 MB, PDF/JPG/PNG/WebP) with member-only read policy; direct client object insertion is disabled. |
| 6 | `supabase/migrations/004_security_hardening.sql` | Revokes blanket public-schema function execution, restores an explicit workflow/RLS allowlist, restricts invite validation to service role, pins SECURITY DEFINER search paths, and creates the private function inventory view. |

## What migration 003 changes (and does not change)

Additive only. No table, column, index or policy from 002 is dropped or weakened.

- **New tables:** `workspace_roles`, `workspace_role_permissions`, `task_recurrence_rules`, `message_attachments`. Each has RLS enabled, and anonymous access is revoked.
- **New column:** `workspace_members.custom_role_id` (nullable, `on delete set null`).
- **Replaced functions, same signatures and grants:**
  - `perm_level`: adds a custom-role layer between explicit grants and role defaults.
  - `set_member_role`: additionally clears a custom role when someone is demoted to employee. This only removes access.
- **New functions:** `upsert_workspace_role`, `set_role_permission`, `delete_workspace_role`, `set_member_custom_role`, `rename_workspace`, `add_task_assignees`, `add_conversation_member`, `leave_conversation`, `complete_company_onboarding`, `join_workspace_with_code`. Each is revoked from `PUBLIC` and `anon`, and granted only to `authenticated`. Postgres grants `EXECUTE` to `PUBLIC` by default, so this step is required.

The new functions check the caller's permission inside the function as well, and they call only the existing `write_audit` helper for audit records.

## Existing data

- Companies, members, tasks, messages and invitation codes from 002 are kept as they are.
- The new `custom_role_id` column is `null` for every existing member, so existing access is unchanged until an owner assigns a custom role.
- `legacy_*` tables are not read or written by any route.

## Supabase project settings

1. **Authentication → Providers → Email.** Keep email confirmation enabled. Important: the current `handle_new_user()` trigger still activates employee membership and consumes invite capacity at auth-user creation, before confirmation. This is a documented unresolved lifecycle issue; do not treat email confirmation as delaying membership until the pending-onboarding migration is implemented and verified.
2. **Authentication → URL configuration.** Set the site URL and redirect URLs to `APP_BASE_URL` (for example `http://localhost:3000` in development).
3. **Storage.** Policy files 4 and 5 create the buckets. Check that `avatars`, `task-evidence` and `conversation-files` exist and are **not** public. Direct authenticated object INSERT is intentionally denied; use the Express upload routes so server-side authorization and signature validation cannot be bypassed.
4. **Realtime.** Migration 002 adds `messages` and `notifications` to the `supabase_realtime` publication when it exists. Confirm under **Database → Replication**. Add `message_attachments` only if the frontend subscribes to it; it is not added automatically.
5. **API keys.** `SUPABASE_URL`, `SUPABASE_ANON_KEY` (or publishable key) and `SUPABASE_SERVICE_ROLE_KEY` come from **Project Settings → API**. The service role key is used only by the server and must never be placed in a browser file.

## Verifying the setup (manual, not automated here)

Check in the SQL Editor:

```sql
-- Every new table has RLS enabled
select relname, relrowsecurity from pg_class
 where relname in ('workspace_roles','workspace_role_permissions','task_recurrence_rules','message_attachments');

-- Security function inventory (after applying 004)
select * from e2m_private.security_function_inventory
 order by security_definer desc, schema_name, function_name;

-- Run the automated assertions in supabase/tests/security-function-privileges.sql
-- as an administrative role on a disposable database, never on production while testing.
```

The function inventory and SQL assertions are included but were not executed in the build environment because no disposable PostgreSQL/Supabase database was available.

## Rolling back

Do not drop tables to undo a failed migration. Migration 003 is additive, so the simplest recovery is to fix the failing statement and re-run the file. Each statement is re-runnable.
