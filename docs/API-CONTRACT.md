# E2M API contract

Two route versions run side by side. Both are served by the same Express process.

| Version | Base path | Response shape | Status |
| --- | --- | --- | --- |
| Legacy | `/api/*` (for example `/api/tasks`, `/api/auth/me`) | Unchanged: `{ ...payload }` on success, `{ "error": "message" }` on failure | Kept for the current frontend. Not removed or renamed. |
| Versioned | `/api/v1/*` | `{ "data": ..., "meta": { "requestId": "...", ... } }` on success; `{ "error": { "code", "message", "details", "fieldErrors" } }` on failure | Integration surface for the new frontend. |

Both versions call the same route modules, so validation, permission checks, SQL functions and RLS are shared. A `/api/v1` route that exists in the legacy API is a forward: the request is handed to the legacy router with its URL rewritten, and only the response envelope differs. No business rule is written twice.

## Authentication and security (applies to both versions)

- **Session cookies, not browser-held tokens.** Sign-in sets HttpOnly session cookies. Browser JavaScript never sees the Supabase access or refresh token, so `/api/v1` does not accept a `Authorization: Bearer` header from the page. This keeps the existing protection in place. A Supabase browser client would put tokens in page JavaScript; that was not adopted.
- **CSRF header.** Every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) must send `X-E2M-Request: 1`. Requests from another origin are rejected.
- **Authorization order.** Session → active company membership → permission level → data scope. The database repeats the permission check in RLS and in the security definer functions.
- **Workspace is never client-supplied.** The company is resolved from the signed-in account's membership. Invitation codes are resolved server-side.
- **Caching.** All `/api` responses send `Cache-Control: no-store`.

## Envelope

Success:

```json
{ "data": { "...": "..." }, "meta": { "requestId": "9f2c...", "limit": 50, "offset": 0 } }
```

Lists return the array in `data`; pagination and totals go in `meta`.

Error:

```json
{ "error": { "code": "forbidden", "message": "You do not have permission to do that.", "details": null, "fieldErrors": null } }
```

| HTTP | `code` |
| --- | --- |
| 400 | `validation_error` |
| 401 | `unauthenticated` |
| 403 | `forbidden` |
| 404 | `not_found` |
| 409 | `conflict` |
| 413 | `payload_too_large` |
| 429 | `rate_limited` (with `Retry-After`) |
| 502 | `upstream_unavailable` |
| 503 | `service_unavailable` |
| 500 | `internal_error` (no internal detail is returned) |

`fieldErrors` is reserved and currently always `null`; validation messages name the field in plain text. Stack traces and secrets are never returned.

## Identifiers

- `memberId` in `/api/v1` is the person's **account id** (`auth.users.id`, also `user_id` in the database). It is the same id the legacy `/api/workspace/members/:userId/*` routes use. A `workspace_members.id` is not exposed.
- `taskId`, `conversationId`, `roleId`, `departmentId`, `attachmentId`, `notificationId` are UUIDs.

## Route map

Column "Served by" shows the implementation. **Forward** means the legacy handler runs unchanged; **v1 adapter** means the handler is new and calls the same SQL functions or RLS-protected tables.

### Public and account

| Method and path | Served by | Legacy equivalent |
| --- | --- | --- |
| `GET /api/v1/public/config` | Forward | `GET /api/config` (returns origin, AI and Supabase readiness flags only; no keys, no Supabase URL) |
| `GET /api/v1/health` | Forward | `GET /api/health` |
| `GET /api/v1/me` | Forward | `GET /api/auth/me` |
| `PATCH /api/v1/me/profile` `{ fullName }` | Forward | `PATCH /api/profile` |
| `POST /api/v1/me/avatar` `{ dataUrl }` | Forward | `POST /api/profile/avatar` |
| `GET /api/v1/members/:memberId/avatar` | Forward | `GET /api/profile/avatar/:userId` (signed URL, 300 s) |
| `PATCH /api/v1/me/preferences` `{ inApp, email }` | Forward | `PUT /api/notifications/preferences` (notification preferences; there are no other personal preference fields yet) |
| `POST /api/v1/me/delete-request` | v1 adapter | Writes `account_deletion_requests` under RLS. Returns the existing pending request if one exists. |
| `POST /api/v1/legal/consent` `{ document }` | Forward | `POST /api/legal/accept` |

### Onboarding

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/onboarding/status` | v1 adapter | Returns `steps` (`emailConfirmed`, `photoUploaded`, `legalAccepted`, `hasCompany`) and `nextStep` (`confirm_email`, `upload_photo`, `accept_legal`, `create_or_join_company`, `complete`). |
| `POST /api/v1/onboarding/owner` `{ companyName }` | v1 adapter | For a verified account with a photo and no company. Calls `complete_company_onboarding`. Idempotent: a retry returns the same company. Owner signup through `/api/auth/signup` still creates the company in the database trigger; this route covers accounts that exist without one. |
| `POST /api/v1/onboarding/join` `{ inviteCode }` | v1 adapter | Rate-limited (20 per minute per account). Validates the code on the server and joins the resolved company. Returns `{ workspaceId, joined }`. Joining a second company is refused with `already_in_company`. |
| `GET /api/v1/onboarding/owner-code` | Forward | `GET /api/auth/onboarding-code`. Returns the first invitation code once, then removes it. |

Email confirmation: every v1 onboarding write requires `auth.users.email_confirmed_at` to be set. Signup through `/api/auth/signup` stores the company or invitation in account metadata; the trigger creates the membership when the account is created. An unverified account cannot sign in, so it cannot reach these routes.

### Workspace

| Method and path | Served by | Legacy equivalent |
| --- | --- | --- |
| `GET /api/v1/workspace` | v1 adapter | `GET /api/workspace/me` and `/settings` combined |
| `PATCH /api/v1/workspace` `{ name?, completionRule? }` | v1 adapter | `name`: owner only, via `rename_workspace`. `completionRule`: needs settings edit, same as `PATCH /api/workspace/settings` |
| `GET /api/v1/workspace/invitation` | Forward | `GET /api/workspace/invite`. Shows metadata only (hint, expiry, uses). Never the code. |
| `POST /api/v1/workspace/invitation/rotate` | Forward | `POST /api/workspace/invite/rotate`. Returns the new code once. The old code stops working immediately. |
| `POST /api/v1/workspace/invitation/revoke` | Forward | `POST /api/workspace/invite/revoke` |
| `GET /api/v1/audit-log` | Forward | `GET /api/workspace/audit` (needs audit log view) |

### Members

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/members?q=&limit=&offset=` | v1 adapter | Everyone in the company. Emails are included only for people with team management view. |
| `GET /api/v1/members/:memberId` | v1 adapter | Role, status, job title and department are visible to team viewers; others get `null` for those fields. |
| `PATCH /api/v1/members/:memberId` | v1 adapter | Any of `role` (`manager`/`employee`), `jobTitleId`, `departmentId`, `isLeader`, `status`. Calls the same SQL functions as the legacy `/api/workspace/members/:userId/*` routes. |
| `POST /api/v1/members/:memberId/suspend` | v1 adapter | `set_member_status`. Owner cannot be suspended. |
| `POST /api/v1/members/:memberId/restore` | v1 adapter | `set_member_status` to active |
| `PUT /api/v1/members/:memberId/custom-role` `{ roleId }` | v1 adapter | Assigns a custom role to a delegated manager. `null` clears it. See Roles. |
| `GET /api/v1/members/:memberId/permissions` | Forward | `GET /api/workspace/grants`, filtered to this person |
| `PUT /api/v1/members/:memberId/permissions/:permissionKey` `{ level, scope, departmentId }` | Forward | `POST /api/workspace/grants`. `level: "none"` records an explicit denial. |

### Departments

| Method and path | Served by | Legacy equivalent |
| --- | --- | --- |
| `GET /api/v1/departments` | Forward | `GET /api/workspace/departments` |
| `POST /api/v1/departments` | Forward | `POST /api/workspace/departments` |
| `PATCH /api/v1/departments/:departmentId` `{ name }` | v1 adapter | Renames. Row-level security decides who may change it. |
| `DELETE /api/v1/departments/:departmentId` | Forward | `DELETE /api/workspace/departments/:id` |

### Roles and permissions

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/permissions/catalog` | v1 adapter | Permission keys, levels (`none`, `view`, `create`, `edit`, `manage`), scopes, system roles, and the caller's own levels (`yourPermissions`). Any member may read it. |
| `GET /api/v1/roles` | v1 adapter | Custom roles with their permission map. Needs permission management view. |
| `POST /api/v1/roles` `{ name, description? }` | v1 adapter | `upsert_workspace_role`. Needs permission management manage. |
| `PATCH /api/v1/roles/:roleId` `{ name?, description? }` | v1 adapter | Name and description only. Permissions use the next route. |
| `DELETE /api/v1/roles/:roleId` | v1 adapter | Members holding the role lose it; access falls back to their other grants and role defaults. |
| `PUT /api/v1/roles/:roleId/permissions/:permissionKey` `{ level }` | v1 adapter | `set_role_permission`. `level: null` removes the permission from the role. The caller must already hold the level being granted, so a manager cannot delegate more than they have. |

Custom roles apply only to delegated managers. The owner always has full access. System roles keep their defaults.

**Precedence (applied in the database):** owner > explicit per-person grant (including `none`) > custom role > system role default.

### Tasks

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/tasks?status=&priority=&limit=&offset=` | Forward | `data` is the task array; `meta` has `limit` and `offset` |
| `POST /api/v1/tasks` | Forward | Body as legacy (`title`, `description`, `priority`, `startDate`, `dueDate`, `departmentId`, `assigneeIds`) |
| `GET /api/v1/tasks/:taskId` | Forward | Task with assignees, comments, evidence, activity and handoffs |
| `PATCH /api/v1/tasks/:taskId` | Forward | Title, description, priority, dates, department |
| `DELETE /api/v1/tasks/:taskId` | Forward | |
| `POST /api/v1/tasks/:taskId/assignees` `{ memberIds }` | v1 adapter | Adds people to an existing task. Each one gets an independent assignment row. `add_task_assignees`. Up to 50 per task. |
| `PATCH /api/v1/tasks/:taskId/assignees/:memberId` `{ action, progress?, reason?, feedback?, newUser? }` | Forward | Workflow step for one person: `start`, `progress`, `block`, `unblock`, `submit`, `approve`, `request_changes`, `complete`, `reassign`. Enforced by `transition_assignment`. |
| `POST /api/v1/tasks/:taskId/assignees/:memberId/review` `{ decision: "approve" \| "request_changes", feedback? }` | v1 adapter, then forward | Review decision for one person. Maps to the same `approve` / `request_changes` action. Self-approval is refused in the database. |
| `POST /api/v1/tasks/:taskId/updates` `{ progress }` | v1 adapter, then forward | The caller updates their own progress on this task. |
| `GET /api/v1/tasks/:taskId/updates?limit=&offset=` | v1 adapter | Activity log (`task_activity`) with actor names |
| `GET /api/v1/tasks/:taskId/comments` | v1 adapter | |
| `POST /api/v1/tasks/:taskId/comments` `{ body }` | Forward | |
| `GET /api/v1/tasks/:taskId/attachments` | v1 adapter | Notes and links with uploader names. Storage paths are not returned. |
| `POST /api/v1/tasks/:taskId/attachments` | Forward | JSON `{ kind: "note" \| "link", content }`, or `{ dataUrl, fileName }` for a PDF/JPG/PNG/WebP up to 5 MB. Magic bytes are checked. |
| `GET /api/v1/tasks/:taskId/attachments/:attachmentId/url` | Forward | Signed download URL, 300 seconds. Files are private. |
| `GET /api/v1/tasks/:taskId/dependencies` | Forward | |
| `POST /api/v1/tasks/:taskId/dependencies` `{ dependsOnId }` | Forward | Cycles and cross-company links are refused by the database. |
| `DELETE /api/v1/tasks/:taskId/dependencies/:dependsOnId` | Forward | |
| `GET /api/v1/reviews` | Forward | Work waiting for review. Legacy: `GET /api/tasks/review-queue`. |
| `GET /api/v1/task-templates` / `POST` / `DELETE /:templateId` | Forward | Legacy: `/api/tasks/templates`. |
| `GET /api/v1/task-recurrence-rules` | v1 adapter | Recurring rule list |
| `POST /api/v1/task-recurrence-rules` `{ templateId, cadence, nextRunOn, active? }` | v1 adapter | `cadence`: `daily`, `weekly`, `monthly` |
| `PATCH` / `DELETE /api/v1/task-recurrence-rules/:ruleId` | v1 adapter | |

**Recurring rules are stored, not executed.** Part 1 creates the table, the rules, and the API. No scheduler generates tasks from them yet. Creating a rule has no effect on tasks until a scheduled job is added.

### Dashboard, reports and analytics

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/dashboard/summary?range=7d\|30d\|90d\|all` | Forward | Same computation as `GET /api/analytics` |
| `GET /api/v1/dashboard/widgets` | Forward | The saved layout named `widgets`, or `[]` |
| `PUT /api/v1/dashboard/widgets` `{ layout }` | Forward | Saves the widget layout for the signed-in user |
| `GET /api/v1/analytics` / `GET /api/v1/analytics/departments` | Forward | |
| `GET /api/v1/reports` | v1 adapter | Reports the caller may open |
| `GET /api/v1/reports/tasks.csv` | Forward | CSV export. The response is a file, not the JSON envelope. |

### Messaging

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/conversations` | Forward | |
| `POST /api/v1/conversations` `{ kind, memberIds, title? }` | Forward | Direct or group |
| `GET /api/v1/conversations/:conversationId/messages?before=&limit=` | Forward | `meta.nextCursor` for the next page |
| `POST /api/v1/conversations/:conversationId/messages` `{ body }` | Forward | Rate-limited |
| `POST /api/v1/conversations/:conversationId/read` | Forward | Read receipts |
| `GET /api/v1/conversations/:conversationId/members` | v1 adapter | |
| `POST /api/v1/conversations/:conversationId/members` `{ memberIds }` | v1 adapter | Group conversations only, up to 49 added people. `add_conversation_member`. |
| `DELETE /api/v1/conversations/:conversationId/members/me` | v1 adapter | Leave a group. Direct conversations cannot be left. |
| `GET /api/v1/conversations/:conversationId/attachments` | v1 adapter | |
| `POST /api/v1/conversations/:conversationId/attachments` `{ dataUrl, fileName }` | v1 adapter | PDF, JPG, PNG or WebP up to 2 MB. Stored in the private `conversation-files` bucket. |
| `GET /api/v1/conversations/:conversationId/attachments/:attachmentId/url` | v1 adapter | Signed URL, 300 seconds. Members only. |

Messages are visible only to conversation members, in the database and in storage.

### Notifications and AI

| Method and path | Served by | Notes |
| --- | --- | --- |
| `GET /api/v1/notifications?limit=` | Forward | `data` is `{ items, unread }` as in legacy |
| `PATCH /api/v1/notifications/:notificationId` `{ read: true }` | v1 adapter, then forward | Marks one notification read. Only the recipient's notifications change. |
| `POST /api/v1/notifications/read-all` | Forward | Marks all of the caller's unread notifications read |
| `POST /api/v1/ai/chat` `{ message, conversationId? }` | Forward | Gemini is called from the server only. Context is limited to what the caller can read. Rate-limited per minute and per day. Returns 503 when `GEMINI_API_KEY` or `GEMINI_MODEL` is not set. |
| `GET` / `DELETE /api/v1/ai/history` | Forward | |

### Audit

| Method and path | Served by |
| --- | --- |
| `GET /api/v1/audit-log` | Forward (see Workspace) |

## Pagination and filtering

- Tasks: `limit` (1 to 100, default 50), `offset`, `status`, `priority`
- Members: `limit` (1 to 100, default 50), `offset`, `q` (name contains)
- Activity and attachments: `limit`, `offset`
- Messages: `limit` (1 to 100), `before` (ISO timestamp). `meta.nextCursor` gives the next `before` value.

Pagination is offset-based for lists that are small, and cursor-based for messages.

## Compatibility rules

1. Nothing under `/api/*` (legacy) is removed, renamed or changed in behaviour by this release.
2. A `/api/v1` route forwards to the legacy handler wherever one exists. If a legacy route changes, the v1 route changes with it, so the two stay consistent.
3. The v1 envelope is applied only to `/api/v1`. Errors raised by shared middleware (rate limit, CSRF, body size, invalid JSON) are enveloped on `/api/v1` and left in the legacy shape on `/api`.
4. v1 adds fields to responses. It does not remove or rename fields that the frontend already uses.
5. Retiring `/api/*` is a separate decision and is not part of this release.
