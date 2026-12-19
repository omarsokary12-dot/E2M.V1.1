# Part 1 manifest: backend, database, `/api/v1`

## Status of verification

**No code in this release was executed.** Per the build instructions, nothing was run: no tests, no lint, no build, no `npm install`, no server start, and no SQL was applied to a database. Everything below is written from reading the existing source, and it has not been verified by running it. Run the existing test suite and the setup checks in `docs/DATABASE-SETUP.md` before relying on this release.

## Changes

| Path | Change | Purpose |
| --- | --- | --- |
| `server/api-v1/index.js` | New | `/api/v1` route table. Each route forwards to a legacy handler or uses an adapter. |
| `server/api-v1/forward.js` | New | Runs a legacy router for a v1 path (URL rewrite, optional method and body change, restore on fall-through). |
| `server/api-v1/envelope.js` | New | `{ data, meta }` success and `{ error: { code, message, details, fieldErrors } }` failure, for `/api/v1` only. |
| `server/api-v1/adapters.js` | New | Handlers with no legacy equivalent: onboarding, members, roles, assignees, reviews, recurring rules, conversation members and attachments, workspace settings. |
| `server/app.js` | Modified (4 lines + list) | Mounts the envelope and the `/api/v1` router. The large-body rule now also covers versioned paths. The legacy rule is kept unchanged in effect. Diff against the archive shows only these additions. |
| `server/errors.js` | Modified (added 6 messages) | Messages for the new SQL errors. Keys were checked for substring collisions, since `mapDb` matches by inclusion. |
| `supabase/migrations/003_v1_api_extensions.sql` | New | Additive migration: custom roles, recurring rules, message attachments, onboarding and join functions, task-assignee and conversation-member functions, workspace rename. Replaces `perm_level` and `set_member_role` with the same signatures. |
| `supabase/policies/storage-conversations.sql` | New | Private `conversation-files` bucket and member-only object policies. |
| `docs/API-CONTRACT.md` | New | Both route versions, envelope, error codes, route map, compatibility rules. |
| `docs/DATABASE-SETUP.md` | New | Migration order, what 003 changes and does not change, Supabase settings, manual verification queries. |
| `README.md` | Modified (appended section) | Pointers to the new docs and migrations. |
| `.env` | Modified (added `NODE_ENV=development`) | All secret values were already blank. Nothing was written into it. |

Unchanged from the archive: all of `public/`, `supabase/migrations/001_init.sql`, `002_multi_tenant.sql`, `supabase/policies/storage.sql`, every route under `server/routes/`, and `.env.example`.

## Database

**New tables (migration 003):** `workspace_roles`, `workspace_role_permissions`, `task_recurrence_rules`, `message_attachments`. All have RLS enabled and no anonymous access.

**New column:** `workspace_members.custom_role_id`, nullable.

**New functions:** `upsert_workspace_role`, `set_role_permission`, `delete_workspace_role`, `set_member_custom_role`, `rename_workspace`, `add_task_assignees`, `add_conversation_member`, `leave_conversation`, `complete_company_onboarding`, `join_workspace_with_code`. Each is revoked from `PUBLIC` and `anon`, then granted to `authenticated`.

**Replaced functions (same signature and grants):** `perm_level` (adds custom-role precedence), `set_member_role` (also clears the custom role on demotion to employee).

**Not dropped:** no table, column, index or policy from 001 or 002. No `legacy_*` data is touched.

## API surface

- `/api/*`: unchanged. The current frontend is unaffected.
- `/api/v1/*`: every endpoint in the brief has a route. Endpoints the brief named but this release does not fully deliver are listed under "Gaps" below.

## Decisions taken against the brief

These follow from your instruction to keep existing security behaviour and to reuse the existing schema.

1. **Authentication is cookie-based, not Bearer.** The brief describes the browser sending a Supabase access token as a Bearer header. The existing design keeps tokens in HttpOnly cookies, out of page JavaScript. `/api/v1` uses the same cookies and does not accept a Bearer header. Adopting Bearer would move tokens into browser JavaScript, which weakens the existing protection. This needs your sign-off if the frontend team expects a Supabase browser client.
2. **`GET /api/v1/public/config` returns no Supabase URL or anon key.** It returns the same safe flags as `/api/config` (origin, AI and Supabase readiness). The browser does not call Supabase directly, so it does not need them.
3. **`memberId` is the account id** (`user_id`), not `workspace_members.id`. This matches the legacy `/members/:userId/*` routes and avoids an extra lookup.
4. **Custom roles apply only to delegated managers.** The owner always has full access. System roles keep their defaults. Employees cannot hold a custom role.
5. **Owner and join onboarding:** signup still creates the company through the existing database trigger. The new `/api/v1/onboarding/owner` and `/join` routes handle verified accounts that have no company yet. Both are idempotent.
6. **Preferences:** `PATCH /api/v1/me/preferences` maps to notification preferences. Those are the only personal preferences the schema stores today.
7. **Forwarding, not copying:** `/api/v1` runs the legacy route modules rather than duplicating them. A legacy change therefore changes v1 too, which is intended.

## Gaps and known limits

- **Recurring task rules are stored but never run.** No scheduler exists in this release. A rule has no effect until a scheduled job generates tasks from it.
- **Message attachments are created, but the client flow is untested.** The bucket and policies must be applied from `storage-conversations.sql`.
- **Realtime:** only `messages` and `notifications` are added to the publication, as in 002. The frontend must subscribe to them; nothing here proves the subscription works.
- **Rate limiting is per process and in memory.** This is fine for one instance. Multiple instances need a shared store.
- **Existing tests were not updated.** The test suite may reference functions or behaviour that changed (for example `perm_level` now has an extra layer, and `set_member_role` clears custom roles). Those tests were not run, and none of the new `/api/v1` routes has a test yet.
- **Dashboard widgets** are stored under one fixed name (`widgets`). Multiple named layouts are not exposed in v1.
- **Owner onboarding through v1** requires a profile photo first, as the brief asks. Signup through the legacy path also requires one.

## External setup still required (not performed)

1. Create the Supabase project and add `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` to `.env`.
2. Apply migrations 001, 002, 003 in that order, then both storage policy files.
3. Confirm email confirmation and the redirect URL in Supabase Auth.
4. Confirm the Realtime publication under Database → Replication.
5. Add `GEMINI_API_KEY` and `GEMINI_MODEL` if the AI assistant is wanted.
6. Run the existing test suite and the verification queries in `docs/DATABASE-SETUP.md`.

## Frontend coordination (Part 3)

- Use `/api/v1` for new screens. Read the envelope and error shapes from `docs/API-CONTRACT.md`.
- Keep using the same session cookies and the `X-E2M-Request: 1` header on writes.
- `/api/v1/reviews` replaces the legacy review-queue call. Its data is the list in `data`.
