# Integration notes

This document records how the separately written parts were merged into this project, which decisions were taken, and what is known to be incomplete. It is written for the next developer. Nothing here has been executed.

## Sources and what each contributed

| Source | Contributed |
|---|---|
| Part 1 backend (`E2M-PART-1-BACKEND.zip`) | `server/`, `supabase/migrations/001-003`, storage policies, `/api/v1` router, `docs/API-CONTRACT.md`, `docs/DATABASE-SETUP.md`, `scripts/`, `tests/`, root configuration. The merged `server/` is this archive, plus the fixes listed below. |
| Part 2 design and public UI (`E2M-PART-2-DESIGN-UI.zip`) | Public pages, login/signup/reset/onboarding pages, legal and security pages, `public/styles/` design system, `public/shared/` runtime (`window.E2M`), `og-image`. |
| Part 3 product features (inside `Employee-2-Manager-FINAL-VS-CODE.zip`) | Tasks, review, messages, dashboard, team, reports and organization feature modules under `public/js/features/` and `public/styles/features/`. The Part 3 archive was used as the base because it already contains the earlier project. |
| Original project (`Employee-2-Manager-Enterprise.zip`) | Used only to confirm the logo is byte-identical and to cross-check legacy files. |

The E2M logo (`public/assets/e2m-logo.png`) has the same SHA-256 hash in all four archives. It is unmodified. The original Part 2 Open Graph image is included as `public/assets/og-image-1200x630.png`.

Part 3 was expected as a separate archive named `E2M-PART-3-PRODUCT-FEATURES.zip`. That file was not uploaded. The Part 3 content used here is the copy inside the FINAL archive, identified by its `PART-3-MANIFEST.md`.

## Fixes applied during the merge

1. **Browser auth endpoints did not exist under `/api/v1`.** The Part 2 sign-in, sign-up, sign-out, password-reset and password-update pages call `/api/v1/auth/*`. Part 1 only exposed `/api/v1/me`. Without a fix these pages returned 404. `server/api-v1/index.js` now forwards `auth/me`, `auth/signup`, `auth/login`, `auth/logout`, `auth/password/reset`, `auth/password/recovery-session` and `auth/password/update` to the existing legacy auth router. No new logic was written; the legacy guards, rate limits and validation still apply.
2. **Signup bodies were capped at 64 KB.** Signup carries a base64 profile photo. The legacy path `/api/auth/signup` already had the 3 MB limit, but `/api/v1/auth/signup` did not. It is now in the large-body allowlist in `server/app.js`.
3. **`__APP_ORIGIN__` placeholders were never replaced.** Thirteen public pages use it for canonical and Open Graph URLs. Nothing in the server substituted it. `server/app.js` now serves top-level `.html` pages with the placeholder replaced by the origin from `APP_BASE_URL`. The file-name pattern admits only `[a-z0-9-]` names, so directory traversal is not possible.
4. **Superseded legacy files removed.** These were replaced by Part 2 or by the Part 3 feature modules and were not referenced by any page: `reset.html`, `legal.html`, `js/page-index.js`, `js/page-login.js`, `js/page-signup.js`, `js/page-reset-password.js`, `js/page-reset.js`, `js/page-onboarding.js`, `js/page-legal.js`, `js/page-dashboard.js`, `js/page-messages.js`, `js/page-reports.js`, `js/page-review.js`, `js/page-tasks.js`, `js/page-team.js`.
5. **Root `.env` contains blank values only.** Every key that holds a secret is empty. `.env.example` mirrors it. `.env` is in `.gitignore`.

## Decisions against the brief

- **Cookie sessions, not Bearer tokens.** The brief asks for the access token to be attached to each API call. Part 1 and Part 2 both chose HttpOnly cookies, so tokens never reach page JavaScript. This is the safer design, and it was kept. The API accepts the session cookie plus the `X-E2M-Request` header on writes. If a Bearer-token client is required later, it is a deliberate change of trust model.
- **`/api/v1/public/config` returns only `appOrigin`, `aiEnabled` and `supabaseReady`.** No Supabase URL or anon key is exposed to the browser, because the browser never talks to Supabase directly.
- **Two front-end runtimes.** Part 2 pages load `/shared/*` and define `window.E2M`. Part 3 pages load `/js/core.js`, which also defines `window.E2M`, with a different API. No page loads both, so the two globals do not collide. The split is real and is the most significant remaining gap (see below).

## Known gaps and risks

These are stated plainly. None has been verified by running the application.

1. **Two visual systems.** Public and auth pages use the Part 2 design system (`public/styles/`). Application pages use the legacy stylesheet `public/css/base.css` plus `public/styles/features/features.css`. The brief asks for one cohesive product. Making them consistent means rewriting the application pages to use the Part 2 components, which has not been done.
2. **Application pages do not use `E2M.mountAppShell`.** Part 2 specifies `mountAppShell` for authenticated pages. The Part 3 feature modules call the legacy `E2M.shell` instead. The shared app shell is in place but unused.
3. **Motion is not applied consistently.** `public/shared/motion.js` and `public/styles/motion.css` are available to the Part 2 pages. The application pages use only the motion that already existed in their legacy CSS.
4. **Realtime is not subscribed.** `messages` and `notifications` are in the database publication. No browser code subscribes to them. Messages refresh by polling every 5 seconds. Notifications are not live.
5. **Recurring tasks are stored, not generated.** Migration 003 creates the recurrence rules table and the API routes. No scheduler exists, so no task is generated from a rule. The Part 3 page says this.
6. **Dashboard layout needs `analytics:view`.** The saved dashboard layout endpoint requires that permission, and the Part 3 page reports the restriction rather than failing silently. The brief's intended access level may differ. A Part 1 change would be needed to change it.
7. **Message attachments and member management** depend on the conversation storage bucket and policies. The client flow was not verified.
8. **Rate limiting is in memory and per process.** It is correct for one server instance only.
9. **Test suites were written for an earlier revision.** They are kept in `tests/`. They reference behaviour that changed in migration 003 and in the legacy `set_member_role` and `perm_level` functions. They were not run.
10. **Part 3 manifest vs code.** The Part 3 manifest lists the messages page as having no attachments or member management, and says the server CSV export ignores the page filters. Both are stated limits, not hidden behaviour.

## Verification performed (static only)

- Every `src` and `href` in the HTML pages was checked against files on disk, excluding the site root `/`.
- No inline `<script>` blocks and no inline event handler attributes were found, because the server CSP blocks them.
- No React, Next.js, TypeScript, JSX or TSX source was found.
- Each file was parsed with `node --check` to confirm it is valid JavaScript. This is a syntax parse only. Nothing was executed.
- The four logo copies have identical hashes.
- No live secret value was found in any archive's `.env` or source. A pattern scan matched two lines, and both were false positives (the text `task-` contains `sk-`).

No tests, builds, lint runs, installs, server starts or database migrations were performed.

## Sign-up investigation (this revision)

Traced the full path: `public/shared/pages/signup.js` → `E2M.auth.signUp` → `POST /api/v1/auth/signup` → legacy `routes/auth.js` → Supabase Auth → `on_auth_user_created` → `handle_new_user`.

Verified from source:
- The frontend sends camelCase fields. The backend validates them and writes snake_case metadata (`account_type`, `company_name`, `full_name`, `invite_code_hash`), which is what the trigger reads.
- Invitation codes normalize identically on both sides (uppercase, whitespace removed). The server hash (SHA-256 of the normalized code) matches the database `invite_hash`.
- Every table, column and function called by the trigger exists with matching arguments.
- `pgcrypto` is created in migration 002, so `digest` and `gen_random_bytes` are available.
- Only one definition of `check_invite_code` exists.
- No guard trigger fires on the signup path (`profiles_protect` is update-only).

Root cause of the generic message: when the trigger raises, GoTrue returns HTTP 500 with the text `Database error saving new user`. The server mapped that to the generic fallback, which hid the cause.

Fix applied: `routes/auth.js` now logs the raw Supabase response to the server terminal, and returns a specific message for duplicate email, rate limit, weak password, and trigger failure.

Not confirmable from source: the exact SQL statement that raises inside `handle_new_user`. That requires the Supabase Postgres log, and the README explains where to find it.

## Runtime consolidation and shell (this revision)

### What changed
- **One runtime.** `js/core.js` and the `css/` folder are removed. `window.E2M` is created only by `shared/core.js`. `shared/compat.js` extends it with the helpers the feature modules call (`get/post/patch/put/del`, `toast`, `busy`, `modal`, `can`, `lvl`, `shell`, `esc`, `badge`, `fmtDate`, `relTime`, and others). A check confirmed that every `E2M.*` member used by the authenticated code is defined by the canonical files.
- **One shell.** Authenticated pages call `E2M.mountAppShell` through `E2M.shell(active, opts)`, which returns `{ page }` as the feature boot scripts expect. The legacy shell is gone.
- **One session contract.** `/api/v1/me` and `/api/v1/auth/me` now return `{ user, profile, membership, permissions }`. Before this revision, Part 2's shell read `membership`, which the legacy-shaped response did not contain. That would have redirected every signed-in user to onboarding. `membership` is `null` when the account has no company, which keeps the onboarding redirect correct.
- **One stylesheet stack.** All authenticated pages load the Part 2 stack. `styles/features/compat.css` maps legacy names (`--navy`, `--surface`, `--muted`, `--border`, `--ink`, `--teal`, `--coral`, and others) onto the Part 2 tokens, so light and dark themes apply everywhere. It also supplies the status badges, empty state and toasts the feature modules emit.
- **ROUTE_NOT_FOUND.** Unmatched `/api/v1` routes now return `error.code = "ROUTE_NOT_FOUND"`, which the Part 3 adapter checks before falling back to `/api`. Resource errors such as a missing task still return `not_found` and do not trigger a fallback.

### What was verified from source
- Every local asset and page reference resolves.
- Every `E2M.*` member used by the authenticated code is defined.
- Every function `mountAppShell` calls exists.
- Every JavaScript file parses. This is a syntax check only.
- The feature classes are styled by the Part 2 or compat stylesheets. Six classes that appear only as JavaScript artifacts, or are styled nowhere (`feat-assignee`, `feat-form--task`, `feat-progress--upload`, `feat-value-slot`, `approved` and `today`), still need styling.

### What is NOT finished
- **Page-level layout redesign.** The shell, tokens, components, motion and states are unified across all ten product pages. The internal composition of Dashboard, Tasks, Team, Messages, Reports, Analytics, Organization, Notifications, Settings and Profile is still the markup the feature modules generate. Those pages need dedicated layout work before they can be called redesigned.
- **Review in the navigation.** The Part 2 shell's navigation does not include a Review entry. The review page works when opened directly, but it is not linked from the sidebar.
- **Membership department id.** `departmentId` is read from `loadContext`. If that record does not include `department_id`, it is `null`. Check any feature that depends on it.
- **Runtime verification.** None of this has been run in a browser or against Supabase.

### Signup (honest status)
The source investigation and the logged-error change are described above. Logging the raw response does not fix the signup failure. The failure is still open. Its cause is a database error inside `handle_new_user`. The statement cannot be identified from source alone, so the next step is the Supabase Postgres log, which is described in the README troubleshooting section.
