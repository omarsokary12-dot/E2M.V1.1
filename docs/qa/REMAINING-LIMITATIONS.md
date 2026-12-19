# E2M Remaining QA and Security Limitations — 2026-12-18

## Implemented and executed in this environment

- 200 UI cases executed in Chromium using the current project HTML, CSS, shared JavaScript and feature modules. Same-origin API calls were answered by deterministic isolated fixtures; this validates frontend rendering and interaction, not live Express/Supabase integration.
- 131 Node unit/security/CSV/database-reset-safety checks passed in the latest focused run.
- JavaScript syntax checks were run across the source tree.
- 20 UI screenshots are included under `docs/qa/screenshots/` (10 authenticated pages × desktop/mobile).
- `scripts/check-project.js` validates project layout and secret placeholders without printing secret values.
- Security migration 004, function inventory, RLS/tenant report, Storage report and session report are included.

## Not verified / blocked

1. No PostgreSQL server, `psql`, Docker or local Supabase runtime was available. Database migrations were not applied.
2. Function EXECUTE grants, actual SECURITY DEFINER behavior, catalog privilege inventory and the SQL assertion file were not executed.
3. RLS isolation tests and Storage policy tests require `TEST_DATABASE_URL`; they are explicitly skipped without an approved local disposable database.
4. Real Supabase Auth, signup verification, refresh-token rotation, Storage upload/download, signed URL expiry and Realtime behavior were not exercised.
5. The full Express app could not be started in the working environment because `npm ci` did not complete successfully; the available `node_modules` directory was incomplete. Run `npm install` on a machine with a working npm registry before `npm start`.
6. 225 database/e2e integration cases in the current `npm test` suite are skipped when the disposable local database is not configured; skipped is not passed.
7. The exact requested SEC-001–SEC-200 independent security suite is not yet implemented/executed. See `docs/security/SECURITY-200-MATRIX.md`.
8. Signup trigger `handle_new_user()` still creates active employee membership and consumes an invitation during `auth.users` insertion. It is not deferred until email confirmation. This source-confirmed issue remains open pending a tested pending-onboarding migration.
9. Rate limiting remains in-memory per process. Production startup refuses to proceed unless single-instance mode is explicitly acknowledged; a shared Redis/Postgres limiter is not included.
10. No live Gemini requests or redirect-canary network test were performed.

## Required environment for final security acceptance

- Node.js 18+ and a working npm registry (`npm install`).
- Local PostgreSQL or local Supabase, with a disposable local DB name clearly marked as test.
- `NODE_ENV=test`, `TEST_DATABASE_URL`, and `E2M_TEST_DB_ALLOW_RESET=1` only for that isolated database.
- Local Storage tables/policies if testing the stand-in, or a disposable local Supabase Storage environment for full integration.
- Local mock Gemini endpoint configured only in `NODE_ENV=test`.

Never point destructive test scripts at a hosted/production Supabase project or a real application database.
