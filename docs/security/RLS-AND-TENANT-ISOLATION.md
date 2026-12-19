# RLS and Tenant Isolation Review

## Design constraints

The application uses separate workspaces and PostgreSQL RLS. Server routes pass the caller's HttpOnly-session access token to PostgREST for ordinary reads/writes. Server-only service-role calls are limited to tasks that require trusted file validation or invitation preflight.

The intended identity source is `auth.uid()`. Client-supplied actor IDs must not grant authority. Workspace membership, permission level, department and conversation membership are checked in RLS or guarded workflow RPCs.

## Source-reviewed table families

- Identity and tenancy: `profiles`, `workspaces`, `workspace_members`, `workspace_settings`, `invitation_codes`, `onboarding_reveals`.
- Organization and authorization: `departments`, `department_members`, `job_titles`, `roles`, `permissions`, `role_permissions`, `workspace_roles`, `workspace_role_permissions`, `membership_permissions`.
- Tasks: `tasks`, `task_assignees`, `task_comments`, `task_evidence`, `task_activity`, `task_handoffs`, `task_dependencies`, `task_templates`, `task_recurrence_rules`.
- Messaging: `conversations`, `conversation_members`, `messages`, `message_reads`, `message_attachments`.
- User-scoped data: `notifications`, `notification_preferences`, `saved_dashboards`, `audit_logs`, `legal_acceptances`, `ai_conversations`, `ai_messages`, `account_deletion_requests`.

## Controls present in source

- Workspace membership and permission helper functions form the main RLS boundary.
- Membership changes, task assignment/status transitions and role changes use guarded RPCs rather than direct table writes.
- Task visibility and task-management predicates are distinct.
- Message/conversation read access is membership-based; managers do not automatically gain access to private conversations.
- Notifications are recipient-scoped.
- AI conversation/message rows are user-scoped, and the AI route fetches task context through the session's user token.
- The new upload predicates align task evidence with assignment or task-management authority and conversation attachments with membership plus `messages:create`.

## Important unresolved verification

No disposable local PostgreSQL/Supabase service was available during this build. Therefore, no claim is made that RLS policies have been executed or that cross-workspace SELECT/INSERT/UPDATE/DELETE behavior passed. The current DB suites are preserved and explicitly skip unless a local test database is supplied.

The employee auth trigger in `002_multi_tenant.sql` creates active membership and increments invitation usage at auth-user insertion time. It does not wait for `email_confirmed_at`. A pending-onboarding lifecycle remains an open security issue for deployments that require email confirmation.

## Required local RLS acceptance run

1. Provision an isolated database named clearly as a test database on localhost.
2. Set `NODE_ENV=test`, `TEST_DATABASE_URL`, and `E2M_TEST_DB_ALLOW_RESET=1` only for that disposable database.
3. Run `npm run test:db` and the full `npm test`.
4. Confirm the reset script refuses any remote or configured application database.
5. Inspect `e2m_private.security_function_inventory` and archive the output with test evidence.
6. Run the onboarding-confirmation lifecycle test after that flow is implemented.

Do not use a production Supabase URL or real user records for these tests.
