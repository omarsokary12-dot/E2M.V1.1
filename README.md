# Employee 2 Manager (E2M)

E2M is a company-based employee operations and task-accountability application. It is built with plain HTML, CSS and vanilla JavaScript on the front end, and Node.js with Express on the back end. It uses Supabase for authentication, PostgreSQL with Row Level Security, Storage and Realtime, and Google Gemini on the server only.

No React, Next.js, TypeScript, JSX or frontend build step is used. The `public/` folder is served as ordinary files.

## Important: what this package is and is not

- This is the integrated source code. Its parts were merged from separately written backend, public-design and feature work. Read `docs/INTEGRATION-NOTES.md` for every merge decision and every known gap.
- This release includes the Premium Pulse visual refresh, bilingual/RTL foundation, adaptive theme preferences, responsive navigation, persistent server-managed sign-in, a focused authentication error fix, and a private read-only platform admin panel. Verification status and external-test limitations are recorded in `docs/qa/PREMIUM-PULSE-SESSION-UPDATE.md`.
- **Source code is included; private configuration is not.** The ZIP intentionally excludes `.env`. Copy `.env.example` to `.env` and add your own project values. Never share `.env` or a service-role key.

## 1. Extract the project

Right-click the ZIP and choose **Extract All**, then choose a folder such as `C:\Projects\employee-2-manager`.

## 2. Open the project in VS Code

1. Open VS Code.
2. Choose **File → Open Folder** and select the extracted `employee-2-manager` folder.

## 3. Open the terminal at the project root

In VS Code choose **Terminal → New Terminal**. Confirm the prompt ends in the project folder. You need Node.js 18 or newer (`node -v` to check; download from nodejs.org if missing).

## 4. Install the Node dependencies

```
npm install
```

This creates the `node_modules` folder. It is ignored by git and is not part of the ZIP.

## 5. Create and configure Supabase, then fill `.env`

1. Create a free project at https://supabase.com.
2. In **Project Settings → API**, copy the Project URL and the `anon` public key and the `service_role` key.
3. Copy `.env.example` to a new file named `.env` in the project root, then fill in your own values:

| Variable | Where it comes from | Secret? |
|---|---|---|
| `SUPABASE_URL` | Project URL | No |
| `SUPABASE_ANON_KEY` | `anon` key | Public, but keep in `.env` |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key, if your project shows one | Public |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` key | **Yes. Server only. Never commit it.** |
| `GEMINI_API_KEY` | Google AI Studio | **Yes. Server only.** |
| `GEMINI_MODEL` | A Gemini model name, required with the key for the assistant | No |
| `PORT` | `3000` by default | No |
| `NODE_ENV` | `development` | No |
| `APP_BASE_URL` | `http://localhost:3000` locally | No |

`.env` is listed in `.gitignore` and is not included in release ZIPs. `.env.example` contains blank placeholders only.

## 6. Apply the database migrations, in this order

Open the Supabase **SQL Editor** and run each file below, one at a time, in this exact order. Full detail, verification queries and what each migration changes are in `docs/DATABASE-SETUP.md`.

1. `supabase/migrations/001_init.sql`
2. `supabase/migrations/002_multi_tenant.sql`
3. `supabase/migrations/003_v1_api_extensions.sql`

Then apply the storage policies:

4. `supabase/policies/storage.sql`
5. `supabase/policies/storage-conversations.sql`
6. `supabase/migrations/004_security_hardening.sql`

`supabase/seed.sql` is optional sample configuration. Review it before running it.

## 7. Configure private storage buckets

`storage.sql` and `storage-conversations.sql` create the private buckets used for profile photos, task evidence and conversation files. Migration `004_security_hardening.sql` must run after both Storage policy files: it revokes broad function execution and restores only the reviewed allowlist. Confirm in **Storage** that all buckets are **private**. Direct authenticated object INSERT is intentionally disabled; uploads go through the Express server so byte signatures and task/conversation permissions are checked first.

## 8. Enable Auth and Realtime

- **Authentication → Providers → Email**: enabled.
- **Authentication → URL Configuration**: set Site URL to `http://localhost:3000`. Add `http://localhost:3000/reset-password.html` to the redirect URLs. Configure SMTP for production email. **Open onboarding limitation:** the current auth trigger activates employee membership and counts invite usage at user creation, before email confirmation. Do not treat email confirmation as a deferred-membership control until the pending-onboarding lifecycle is implemented and database-tested; see `docs/security/SECURITY-ASSESSMENT.md`.
- **Database → Replication**: confirm `messages` and `notifications` are in the realtime publication. The migrations add them, but verify.

Honest status: the database publishes `messages` and `notifications` to Realtime, but **no browser code subscribes to Realtime yet**. The Messages page refreshes by polling every 5 seconds. Notifications are not live-updated in this version.

## 9. Add the Gemini key

Create a key in Google AI Studio and paste it into `GEMINI_API_KEY`, and set a model name in `GEMINI_MODEL`. Both are required for the assistant. The assistant calls Gemini only from the server. If either value is blank the rest of the app still works, and the assistant returns a clear "not configured" message.

## 10. Start the application

```
npm start
```

You should see the server start on port 3000.

## 11. Open it in your browser

Go to:

```
http://localhost:3000
```

Use **Sign up** to create a company owner account (no invitation code needed), or sign up as an employee with a company invitation code. Owners receive their own invitation code from the Organization page.

## 12. Authentication model

The app uses **HttpOnly cookie sessions**. Supabase access and refresh tokens stay on the server and are never stored in browser JavaScript. Every browser request is sent with `credentials: same-origin` and the `X-E2M-Request` header on writes. The brief mentioned a Bearer-token header; this was deliberately not adopted because it would move tokens into page JavaScript. See `docs/INTEGRATION-NOTES.md`.

## Platform admin panel (single configured account)

The private admin panel is available at `/admin.html` only after `E2M_ADMIN_USER_ID` is set to the exact Supabase Auth UUID of the account you control. It is intentionally not granted by a workspace role, email address, browser flag, or user metadata. Leave it blank to disable the panel.

To enable it: create/sign in to your own account, copy that account's user UUID from Supabase **Authentication → Users**, add `E2M_ADMIN_USER_ID=<your-user-uuid>` to the server's `.env`, and restart Node. Do not place this value in browser code. The current panel is read-only and shows aggregate counts and service configuration status; no destructive platform actions are exposed. Every admin API request performs the same server-side user-ID check.

### Persistent sign-in (new)

After a successful sign-in (or a sign-up where Supabase returns a session), E2M keeps the session in server-managed **HttpOnly, Secure-when-HTTPS, SameSite=Strict cookies**. The refresh cookie is persistent for up to 30 days and is refreshed by the server when the short-lived access cookie expires. Returning to `/login.html` or `/signup.html` silently checks the existing session and redirects an authenticated user to the dashboard (or onboarding when membership setup is incomplete). No password or Supabase token is stored in `localStorage` or exposed to browser JavaScript.

A first-time sign-up may still require email confirmation depending on the Supabase Email provider settings. In that case, confirm the email and sign in once; later visits can restore the session automatically. Supabase's own session lifetime/revocation settings, clearing browser cookies, signing out, or account security events can require another sign-in. The 30-day cookie is an inactivity-friendly persistence limit, not a promise that a revoked or expired Supabase session will remain valid.

### Premium Pulse UI layer (new)

- `public/styles/premium.css` adds the design layer across public, authenticated and admin pages: refined E2M palette, premium surfaces, balanced spacing, dark styling, responsive breakpoints, accessible focus states and reduced-motion support.
- `public/shared/design-elements.js` defines lightweight native Web Components (`e2m-icon`, `e2m-status`) with a consistent Tabler-inspired outline icon language. It deliberately avoids adding React, Tailwind, a bundler, or runtime CDN dependency.
- `public/shared/i18n.js` stores the language preference (`e2m-language`) and applies English/Arabic document direction (`LTR`/`RTL`) with translations for the shared navigation, common workflow terms and many common labels. Some page-specific explanatory copy and specialized labels remain English until their page dictionaries are completed; do not assume every sentence in the app is fully localized yet.
- The shell adds a collapsible desktop sidebar, a mobile bottom navigation, language toggle and Auto/Light/Dark theme cycling. Auto follows the operating-system color preference.

## 13. One front-end runtime

Every page, public and authenticated, now loads the same stack:

- Stylesheets: `public/styles/` (Part 2 tokens, reset, base, layout, components, motion, responsive), plus `styles/features/features.css` and `styles/features/compat.css`, which maps the legacy variable names used by the feature modules onto the same tokens.
- Scripts: `public/shared/` only. `shared/core.js` creates the single `window.E2M`. `shared/compat.js` extends that object with the helpers the feature modules use. The legacy `js/core.js` and `css/` folder have been removed.
- Authenticated pages mount the shell with `E2M.mountAppShell` into `<div id="e2m-app">`. The shell and the feature modules get their session from `GET /api/v1/me` (also `/api/v1/auth/me`), which returns `{ user, profile, membership, permissions }`.

The feature modules retain their existing data and interaction contracts. The Premium Pulse visual layer styles their existing compositions consistently; the most structural layout changes are in the shared shell, authentication pages and responsive navigation. Some individual feature pages may still need bespoke layout polish after visual review on a real browser.

## 14. What still depends on your own accounts

- A Supabase project and its keys.
- A Gemini API key, for the assistant only.
- SMTP email delivery for password reset and confirmation, if you go beyond local testing.
- A domain and HTTPS hosting for production (set `APP_BASE_URL` and `NODE_ENV=production`). Production also requires an HTTPS `SUPABASE_URL`, both Supabase keys, and explicit single-instance acknowledgement for the current in-memory rate limiter (`E2M_RATE_LIMIT_MODE=single-instance`, `E2M_SINGLE_INSTANCE_ACK=true`). A shared Redis/PostgreSQL limiter is not included yet.

Features that depend on successful external configuration: sign-in and sign-up (Supabase), all data (Supabase), file uploads (Storage buckets), message refreshes (polling every 5 seconds today), and the assistant (Gemini).

## Project layout

```
server.js                 entry point
server/                   Express app, routes, middleware, Supabase access
server/api-v1/            versioned /api/v1 contract used by the public and auth pages
supabase/migrations/      ordered SQL migrations (run 001, 002, 003, then security hardening 004)
supabase/policies/        storage policies
public/                   static site: pages, styles, shared runtime, feature modules
docs/                     API contract, database setup, architecture and integration notes
scripts/                  project check and security report helpers
tests/                    200 Chromium UI cases, Node regressions and DB-gated integration tests
```

## Tests

`npm test` runs unit/security checks and DB-gated integration suites. Database, Storage-policy, and end-to-end suites only execute when an explicitly approved disposable local test database is configured. Skipped tests are not passes. Run `npm run test:auth-admin` for the new focused signup-error and single-admin boundary tests, and `npm run test:ui` for the Chromium UI suite. See `docs/qa/AUTH-ADMIN-DB-REVIEW.md` for this release's precise verification scope.

## Troubleshooting sign-up

**"The request could not be completed" or "Your account could not be created because the database setup for it failed."**

This means Supabase Auth rejected the sign-up because a database trigger failed while creating the company or employee record. The browser cannot show the SQL error, so the server returns a generic message. Inspect Supabase Dashboard → Logs → Auth and Logs → Postgres using the request time; E2M intentionally does not print raw upstream error payloads or secrets.

Check in this order:

1. Confirm all six migration and policy files ran without errors, in order: `001_init.sql`, `002_multi_tenant.sql`, `003_v1_api_extensions.sql`, `storage.sql`, `storage-conversations.sql`, `004_security_hardening.sql`. Run `select count(*) from pg_tables where schemaname = 'public';` and confirm the result is above zero.
2. Confirm the trigger exists and is enabled: `select tgname, tgenabled from pg_trigger where tgrelid = 'auth.users'::regclass;` should list `on_auth_user_created` with `O`.
3. For the exact failing statement, open Supabase **Logs → Postgres** right after a failed attempt and read the most recent `ERROR` line. It names the function and line.
4. For employee sign-up, confirm the invitation code belongs to an active workspace and has not expired or been revoked.

**"An account with this email already exists."** The email was used before. Sign in, or use a different email.

## Quality assurance and browser UI tests

The project includes a 200-case Chromium UI suite under `tests/ui/`.

Install its Python dependencies first:

```bash
python -m pip install -r tests/ui/requirements.txt
python -m playwright install chromium
```

Run the UI suite:

```bash
npm run test:ui
```

Run the Node test suite:

```bash
npm test
```

Run both suites:

```bash
npm run test:all
```

Database, Storage-policy, and end-to-end tests require a disposable local PostgreSQL/Supabase test environment. They are explicitly skipped unless `TEST_DATABASE_URL`, `NODE_ENV=test`, and `E2M_TEST_DB_ALLOW_RESET=1` are provided. Never point these destructive tests at a production Supabase project or the application's real database. See `docs/qa/REMAINING-LIMITATIONS.md` and `tests/ui/README.md` for the exact scope and limitations of the latest QA run.
