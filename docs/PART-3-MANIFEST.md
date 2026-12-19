# E2M Part 3: Product Features Manifest

**Status: UNTESTED.** Nothing in this package has been run: no tests, lint, builds, npm install, syntax checks, application starts, browser checks, or database checks. Two earlier commands are disclosed: a `node --check` on the API adapter early in authoring (its output was not inspected and verified nothing), and a `node -e 1` presence probe in the previous pass (checks no project code). Treat every file as unverified until it runs against a live backend and database.

## Status key
- **Implemented and integrated**: new frontend in this package, using routes that exist in the server source.
- **Existing and inspected**: a legacy page or script whose API calls and permission checks were read and kept. Not rewritten.
- **Existing, improved**: a legacy page patched in place for a verified gap.
- **Frontend implemented, backend dependency remains**: the UI exists; a route, table, or behaviour it needs is missing.
- **Not implemented**: no code. The backend cannot support it.


## 0. Shipped assets and shared files
- The merged project (`Employee-2-Manager-FINAL-VS-CODE.zip`) contains the complete original project with this Part 3 work applied on top. Shared files (`css/base.css`, `css/tokens.css`, `js/core.js`, `vendor/chart.umd.js`) and the brand logo (`public/assets/e2m-logo.png`) are included from the original project. None were replaced by older copies.
- `.env` is blank. The original archive's `.env` was excluded because it contained live credentials.

## 0.1 Integration review performed (static only, not executed)
- Every local `src`/`href` in the 118 HTML references was checked against files on disk. All resolve.
- Global definitions: `window.E2M` and `const E2M` appear only in `js/core.js`. `window.E2MFeatures` appears only in `js/features/api/adapter.js`.
- Every `E2M.shell(key)` used by a page matches a navigation key in `core.js`.
- Forbidden technology (React, Next, TypeScript, JSX/TSX, Vite) is absent from `package.json` and source.
- No original credential value appears anywhere in the package.
- Pages were checked against their script order: `core.js` and `adapter.js` load before the feature modules that use them.
- No runtime behaviour was executed or verified.

## 1. Shared
| Item | File | Status | Notes |
|---|---|---|---|
| API adapter | `js/features/api/adapter.js` | Implemented and integrated | `E2MFeatures.api`: `request`, `get`, `post`, `patch`, `put`, `del`, `upload`, `detectMode`, `ApiError`. Does not touch `window.E2M`. Probes `GET /api/v1/health` once. Falls back to `/api` only on the structured `ROUTE_NOT_FOUND` code. Part 1 dependency: the health route and that error code. |
| Stylesheet | `styles/features/features.css` | Implemented and integrated | Uses the Part 2 tokens in `css/tokens.css` (`--navy`, `--teal`, `--coral`, `--yellow`, `--orange`, `--surface`, `--ink`, `--muted`, `--border`, `--radius`). Dark theme follows from the tokens. Reduced-motion overrides included. |
| Core shell | `js/core.js` | Existing and inspected | Used throughout through `E2M.shell`, `E2M.can`, `E2M.reveal`, `E2M.me`, `E2M.get/post/patch/put/del`, `E2M.toast`, `E2M.modal`, `E2M.signOut`, `E2M.skeleton`, `E2M.empty`, `E2M.hueOf`, `E2M.label`, `E2M.initials`. Part 2 dependency: these signatures must stay. |

## 2. Pages and modules

| Area | Files | Status | Verified against | Remaining gaps |
|---|---|---|---|---|
| Tasks | `tasks.html`, `js/features/tasks/boot.js`, `js/features/tasks/tasks.js` | Implemented and integrated | `GET/POST/PATCH/DELETE /tasks`, `/tasks/:id`, `/tasks/review-queue`, `/tasks/:id/assignments/:userId/actions`, `/tasks/:id/comments`, `/tasks/:id/evidence`, `/tasks/:id/evidence/file`, `/tasks/:id/evidence/:evidenceId/url`. Assignee rules mirror `transition_assignment`. | None within the existing backend. |
| Task templates | Tasks page, Templates tab | Implemented and integrated | `GET/POST /tasks/templates`, `DELETE /tasks/templates/:id`. "New task from template" pre-fills the editor, then creates with `POST /tasks`. | The template create route has no permission check; RLS decides. |
| Task dependencies | Tasks page, task detail, "Depends on" | Implemented and integrated | `GET/POST /tasks/:id/dependencies`, `DELETE /tasks/:id/dependencies/:dependsOnId`. | Choices come from the loaded task list. Start is blocked by the database while a dependency is incomplete. |
| Recurring tasks | Tasks page, Recurring tab, `js/features/tasks/recurring.js` | Frontend implemented, backend dependency remains | Full form: daily, weekly, monthly, custom. Start and end dates, weekdays, interval, day of month, due offset, timezone shown and sent, pause, resume, delete. Shows "not available" and disables saving on a 404. | No tables, routes, or scheduler exist (section 4.1). Nothing is saved or generated. |
| Review queue | `review.html`, `js/features/review/boot.js` | Implemented and integrated | Uses the Tasks feature in review view. Same approve, request-changes, and complete rules. | Legacy `js/page-review.js` is kept but not loaded. |
| Messages | `messages.html`, `js/features/messages/boot.js`, `js/features/messages/messages.js` | Implemented and integrated, with polling fallback | Conversation list with unread counts, paged history, send, mark read, direct and group creation, `?c=` deep link. | **Polling every 5 seconds is the live-update fallback. It is not Realtime.** Attachments, member management, and read receipts for others are not supported by any route (section 4.3). |
| Dashboard | `dashboard.html`, `js/features/dashboard/boot.js`, `js/features/dashboard/dashboard.js` | Implemented and integrated, with a backend permission dependency | Server-computed scope. Summary, status, completions chart, priorities, workload, deadlines, my tasks, notifications. Customise: show, hide, reorder, save, reset. | Layout load and save use `/workspace/dashboards`, which requires `analytics:view`, and the RLS policy on `saved_dashboards` checks the same. The correct permission is a Part 1 change (section 4.9). Without access, the UI says so and does not report a save. |
| Team | `team.html`, `js/features/team/boot.js`, `js/features/team/team.js` | Implemented and integrated | Directory and filters, member detail, title, department and leader, suspend and restore, role change (owner only), message, departments (create, delete), job titles (create, rename, delete), per-person grants, and permission revocation (see below). Display job title and security role are labelled separately. | Revocation sets the grant to `none` through `POST /workspace/grants`. The grant row is kept; no delete route exists. Department rename, custom role templates: not supported (section 4.4). |
| Reports | `reports.html`, `js/features/reports/boot.js`, `js/features/reports/reports.js` | Implemented and integrated | Filters: range, department, priority. Summary, status and priority tables, workload, department report, overdue list, print, client CSV of the overdue list, server CSV export. | The server CSV (`/api/analytics/export/tasks.csv`) ignores the page's filters, and the page says so. The department report is all-time. |
| Analytics | `analytics.html`, `js/page-analytics.js` | Existing, improved | Date range kept. Department and priority filters added. Both are passed to `GET /analytics?range&department&priority`, which supports them. Department list from `GET /workspace/departments`. Chart.js from `/vendor/chart.umd.js`. | None for these filters. |
| Organization | `organization.html`, `js/page-organization.js` | Existing, improved | Added a "Structure" view from `GET /workspace/directory` (or `/workspace/people` without team access) and `GET /workspace/departments`. Shows departments, members, display titles, and security roles for owners and managers. Invitation, departments, titles, grants, audit log, company settings, and ownership transfer kept. | No reporting lines exist in the database, so none are shown (section 4.5). Department leaders are not returned by the directory, so they are not shown. |
| Invitation codes | Organization page, "Invitation code" | Existing and inspected | `GET /workspace/invite`, `POST /workspace/invite/rotate` (raw code returned once, with copy), `POST /workspace/invite/revoke`. | None. |
| Profile | `profile.html`, `js/page-profile.js` | Existing and inspected | `GET/PATCH /profile`, `POST /profile/avatar` with type and size checks, email read-only. | Job title and department come from `E2M.me`, not the profile record. |
| Settings | `settings.html`, `js/page-settings.js` | Existing, improved | Workspace completion rule: `GET/PATCH /workspace/settings` (owner or settings edit). Password change: `PUT /auth/password/update`. Theme. Sign out. Legal documents. | Account deletion, timezone, and language are not supported (section 4.6). Notification preferences are on the notifications page. |
| Notifications | `notifications.html`, `js/page-notifications.js` | Existing, improved | List, mark one or all read (`POST /notifications/read`), preferences (`GET/PUT /notifications/preferences`). Links are checked for same origin before `href`. | No Realtime. Email delivery depends on the backend and company setting. `js/features/notifications/notifications.js` is NOT wired to a page. |
| Gemini assistant | `js/core.js` ("Gemini assistant"), `css/base.css` (`.ai-fab`) | Existing and inspected | `POST /ai/chat`, `GET/DELETE /ai/history`. Server builds context from RLS-visible tasks only. | Needs `GEMINI_API_KEY` and `GEMINI_MODEL` in `.env`. Not verified at runtime. Not duplicated. |
| Task detail (single task, legacy) | `task.html`, `js/page-task.js` | Existing, not reviewed | Not changed. | Notification links to `/task.html?id=` still use this page. Review now goes through `tasks.html`. |
| Login, signup, reset, onboarding, legal | Various | Out of Part 3 scope | Not reviewed. | Part 2. |

### Team: details of revocation and labels
- **Display job title** (`Team > member detail`) is labelled "shown to people; does not grant access".
- **Security role** is labelled "controls access".
- **Revoke** on a grant calls `POST /workspace/grants` with `level: 'none'` and the same scope and department. The RPC upserts the row, and effective permission becomes `none`. The row remains, so the Permissions list still shows it with level "none" until it is filtered out. Revoke is hidden when the level is already `none`.

## 3. Realtime
Not implemented. Messages poll every 5 seconds while the tab is visible. Notifications refresh on load and after mark-read. The messaging module accepts `options.transport` with `subscribe(conversationId, onNew)`, but no transport is wired. Realtime needs section 4.2.

## 4. Backend dependencies, exact

### 4.1 Recurring tasks: not implemented in the backend
- Table `recurring_rules` (name is a proposal). Columns: `id uuid`, `workspace_id uuid`, `created_by uuid`, `title text`, `description text`, `priority text`, `department_id uuid null`, `assignee_ids uuid[]`, `frequency text` (`daily`, `weekly`, `monthly`, `custom`), `interval int`, `weekdays int[]`, `day_of_month int null`, `start_date date`, `end_date date null`, `due_offset_days int`, `timezone text`, `active boolean`, `last_generated_on date null`, `created_at`, `updated_at`. Foreign keys to `workspaces`, `departments`, `profiles`. RLS: read for members with task visibility; write for managers with `task_creation:create`.
- Child table `recurring_rule_assignees (rule_id, user_id)` if assignees are normalised.
- Routes:
  - `GET /api/v1/tasks/recurring` returns `{ rules: [...] }`.
  - `POST /api/v1/tasks/recurring` takes the rule and returns 201.
  - `PATCH /api/v1/tasks/recurring/:id` takes `{ active }` for pause and resume, and may take other fields.
  - `DELETE /api/v1/tasks/recurring/:id` returns `{ ok: true }`. It does not change tasks already created.
- Scheduler: a server job, run at least hourly, that for each active rule creates one task per occurrence up to `end_date`. It uses the rule's timezone, creates tasks with `POST`-equivalent logic (including assignee rows), and records `last_generated_on` so a run is not repeated. Missed runs after downtime are created once each, not in bulk.
- Timezone rules: occurrences are computed in the rule's IANA timezone. The stored `timezone` is the browser's at creation time. Daylight-saving transitions must not skip or duplicate a date. Monthly rules use day 1 to 28 only.
- Until these exist, the Recurring tab shows "not available" and disables saving.

### 4.2 Realtime
- Enable the Supabase Realtime publication for `messages` and `notifications`.
- The browser needs a Realtime token. The session is an HttpOnly cookie, so the server must issue a short-lived token, for example `GET /api/v1/realtime/token`.
- Then wire `options.transport` in messages, and a notifications transport.

### 4.3 Messaging: only existing capabilities are implemented
Existing message routes, checked in `server/routes/messages.js`: `GET /messages/conversations`, `POST /messages/conversations`, `GET /messages/conversations/:id/messages`, `POST /messages/conversations/:id/messages`, `POST /messages/conversations/:id/read`. Nothing else exists.
- **Attachments: not supported.** The `messages` table has no attachment column, and no upload route exists. Needed: a `message_attachments` table, a private storage bucket with RLS, `POST /api/v1/messages/conversations/:id/attachments`, and a signed download route.
- **Group member management: not supported.** The conversation response returns only a count. Needed: `GET /api/v1/messages/conversations/:id/members`, `POST` and `DELETE` on the same path, and group rename.
- **Read receipts for other people: not supported.** `message_reads` RLS allows a user to read only their own rows, so senders cannot see who has read a message. Needed only if policy is changed: a read policy for members of the same conversation.

### 4.4 Team
- **Department rename: not supported.** Needed: `PATCH /api/v1/workspace/departments/:id` with `{ name }`. The existing routes are create and delete only.
- **Custom role templates: not supported.** No tables or routes exist. Needed: `roles` (per workspace, with name and display title) and `role_permissions` (role, permission key, level, scope), plus CRUD routes and an assignment route. The current model is per-person grants only.
- **Grant row deletion: not supported.** Revocation uses level `none` (section 2). Needed only if a true delete is wanted: `DELETE /api/v1/workspace/grants` with `{ userId, permission, scope, departmentId }`.
- **Permission catalogue:** `GET /api/v1/permissions/catalog` is not present. The Team page copies the key list from `PERMISSION_KEYS` in `server/routes/workspace.js`.

### 4.5 Organization hierarchy
- Not implemented. The database has no manager or reporting-line field on memberships. Needed: a `manager_id` column (or equivalent), a route to set it, and a department-leader field returned by `GET /workspace/directory`. The Team page already sets department leader, but the directory does not return it.

### 4.6 Account and preferences
- **Account deletion: not supported.** The `account_deletion_requests` table exists, but no route uses it. Needed: `POST /api/v1/profile/delete-request` and a status route. Expected behaviour is a request record, not immediate deletion.
- **Timezone: not supported as a user preference.** A `timezone` column exists in the migration at about line 151 (table not confirmed from the grep). No route updates it. Needed: a route to read and write the user's timezone, and confirmation of which table holds the column.
- **Language: not supported.** No table or route exists. Needed: a `user_preferences` table (or column) and a route.
- **Notification preferences: supported and integrated.** `GET/PUT /notifications/preferences` exist and are used by the notifications page.

### 4.7 Health and errors
- `GET /api/v1/health` returns 2xx when v1 is mounted.
- Unregistered `/api/v1` routes return HTTP 404 with `{"error":{"code":"ROUTE_NOT_FOUND"}}`.

### 4.8 Analytics
- No backend change needed. `GET /analytics` already accepts `department` and `priority`.

### 4.9 Dashboard widget permission
- Dashboard saving currently requires `analytics:view` in two places: the route `PUT /workspace/dashboards/:name` and `GET /workspace/dashboards` in `server/routes/workspace.js`, and the RLS policy on `saved_dashboards` (migration around line 970). The dashboard permission key `dashboard` already exists in `PERMISSION_KEYS`.
- Needed (Part 1): change both routes and that policy to check the `dashboard` permission at `view` for reads and `edit` for writes, or define the level Part 1 chooses. Until then, users without analytics access cannot save layouts, and the UI says so.

## 5. Not implemented (backend does not support them)
- Recurring tasks: backend (section 4.1).
- Realtime delivery (section 4.2).
- Messaging attachments, member management, and read receipts (section 4.3).
- Department rename, custom role templates, and grant row deletion (section 4.4).
- Organization reporting lines and department leaders in the directory (section 4.5).
- Account deletion, timezone, and language preferences (section 4.6).
- Notifications page is not wired to `js/features/notifications/notifications.js`. That is a frontend gap, not a backend one, and is not part of this pass.
- Legacy `task.html` was not replaced.

## 6. Assumptions and risks
- Response shapes come from reading route code, not from a Part 1 contract. Confirm each before release.
- The `transition_assignment` function and review rules are the source of truth. The UI mirrors them only to hide buttons.
- Date inputs send `YYYY-MM-DD`. Empty strings become `null`.
- The recurring frontend assumes the contract in section 4.1 exactly. Any change needs a matching edit in `recurring.js`.
- The Organization "Structure" tab is always shown; its content is limited to what the user's permissions allow.
