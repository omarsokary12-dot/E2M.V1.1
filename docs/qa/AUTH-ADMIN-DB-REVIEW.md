# E2M authentication, admin and database review

## Scope of this release patch

- Corrected Supabase Auth duplicate-email handling. A `422` response carrying `User already registered` is now translated to HTTP `409` and the existing safe sign-in message; upstream detail is not returned to the browser.
- Updated only the login/sign-up page styling with an isolated stylesheet. Existing field names, IDs, client handlers, API contracts and upload behavior remain in place.
- Added a platform admin panel at `/admin.html`. Authorization is enforced in Express against one exact Supabase Auth user UUID stored in `E2M_ADMIN_USER_ID`. It is not based on workspace role, email, user metadata or client-supplied flags. The panel is read-only and displays aggregate counts only.
- Added read-only count requests through the service key using a fixed server-side table allowlist and `Range: 0-0`; no user, task, message or audit-log rows are returned to the browser.
- Removed `.env` from the release package. `.env.example` remains as the blank configuration template.

## Verification executed in the build workspace

- `node --test tests/unit/auth-admin.test.js`: **5 passed, 0 failed** (new duplicate-email and platform-admin unit coverage).
- `node --test tests/unit/*.test.js tests/security/security-regressions.test.js`: **136 passed, 0 failed**.
- `node --test tests/security/api-hardening.test.js`: **3 passed, 21 skipped** because `TEST_DATABASE_URL` was not provided.
- `node --check` across JavaScript under `server`, `public/shared`, `scripts` and `tests`: **passed**.
- `node scripts/check-project.js`: **passed** for structure, dependency policy, secret-name hygiene and source layout. It correctly reports that runtime Supabase/Gemini configuration is absent from this credential-free build workspace.
- Full dependency installation did not complete in the build environment; therefore live Express/API, PostgreSQL-backed RLS/Storage and browser UI suites were not claimed as executed in this patch.

## Database audit status

### Static source review

Reviewed the ordered SQL migrations (`001_init.sql` through `004_security_hardening.sql`), both Storage policy files, the function privilege regression SQL, and the existing DB-gated RLS/Storage test suites.

The source includes:

- A source scan found **37 public tables**, and all **37 have an explicit `ENABLE ROW LEVEL SECURITY` statement** in the migration set. This verifies the migration source only, not the currently installed Supabase catalog.
- A source scan found **64 `SECURITY DEFINER` function definitions**; each has an inline `SET search_path` clause. The hardening migration also applies a pinned path to installed security-definer functions.
- The three Storage buckets (`avatars`, `task-evidence`, and `conversation-files`) are declared private in the policy SQL.
- RLS policies for workspace-scoped records and user-owned records.
- Cross-workspace test cases in `tests/security/db-rls.test.js`.
- Private avatar, task-evidence and conversation-file bucket declarations and Storage object policies.
- A final function privilege hardening migration that revokes broad public/anon/authenticated execution, restores reviewed RPC grants, restricts invite preflight to `service_role`, and pins `SECURITY DEFINER` search paths.
- A catalog-level privilege regression test in `supabase/tests/security-function-privileges.sql`.

### Not executed / not represented as passed

- No live Supabase project was contacted.
- No production database was changed.
- No PostgreSQL server or `psql` executable was available in the build environment.
- The DB/RLS/Storage suites require `TEST_DATABASE_URL`, `NODE_ENV=test`, and `E2M_TEST_DB_ALLOW_RESET=1`; they are destructive to the database named by `TEST_DATABASE_URL` and must only be run against a disposable local test database.
- The actual Auth trigger, installed policies, database grants, bucket privacy and migration state in the user's Supabase project remain unverified.

For non-destructive inspection of the installed project, run `supabase/tests/manual-readonly-audit.sql` in the Supabase SQL Editor. It contains SELECT statements only. Compare the results against the migration source and investigate any missing RLS flags, policies, private buckets, hardened search paths or invite RPC grants.

## Known existing database lifecycle limitation

`docs/DATABASE-SETUP.md` already documents that the current Auth trigger activates employee membership and consumes invitation capacity at Auth-user creation, before email confirmation. This patch does not rewrite that onboarding lifecycle because doing so safely requires an additive pending-onboarding migration plus real PostgreSQL/Auth integration tests. Email confirmation must not be treated as delaying membership activation until that separate change is completed.

## Enable the private admin panel

1. Sign in to the account that should own platform administration.
2. In Supabase Dashboard, open **Authentication → Users** and copy that account's user UUID.
3. Put `E2M_ADMIN_USER_ID=<that-uuid>` in the local server `.env` (not in any browser file) and restart Node.
4. Open `http://localhost:3000/admin.html` while signed in to that account.

Leave `E2M_ADMIN_USER_ID` blank to disable the panel. A normal manager or workspace owner is not automatically a platform admin.
