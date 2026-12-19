# PostgreSQL Function Privilege Inventory

**Scope:** functions created by the current source migrations and Storage policy SQL. This is a source-derived inventory. The live catalog view in `e2m_private.security_function_inventory` is the authoritative post-migration inventory once `004_security_hardening.sql` has been applied.

## Access model introduced by migration 004

- Revoke execution on all functions currently in schema `public` from `PUBLIC`, `anon`, `authenticated`, and `service_role`.
- Remove schema `CREATE` from `PUBLIC`, `anon`, and `authenticated`.
- Re-grant only caller-scoped RLS predicates and explicitly approved user-facing workflow RPCs to `authenticated`.
- Keep the invitation preflight RPC restricted to `service_role`.
- Keep internal write helpers and trigger-only functions unavailable as arbitrary client RPCs.
- Set all public-schema `SECURITY DEFINER` functions to `search_path = pg_catalog, public, extensions, pg_temp`.
- Apply default-privilege revocation for future functions created by the migration owner in `public`.

## Internal privileged write helpers — no direct client EXECUTE

| Function | Intended invocation | Reason it is internal |
|---|---|---|
| `store_invite_code(uuid,text,uuid,integer)` | owner-checked invite rotation wrapper / onboarding trigger | Mutates invitation records and accepts an actor ID; direct client invocation is not a supported API. |
| `seed_job_titles(uuid)` | owner onboarding trigger | Writes reference rows for a workspace. |
| `write_audit(uuid,uuid,uuid,text,jsonb)` | trusted workflow functions/triggers | Audit actor, target and metadata must not be user-forged through a direct RPC. |
| `notify(uuid,uuid,text,text,text,text)` | trusted workflow functions/triggers | Arbitrary-recipient notification insertion must not be directly exposed. |
| `log_task(uuid,text,jsonb)` | trusted task workflow/triggers | Task timeline entries must not be directly forgeable. |
| `generate_invite_code()` | invite creation/rotation internals | Generates sensitive invitation material. |
| `invite_hash(text)` | invite validation/onboarding internals | Hash helper, not a user-facing endpoint. |
| `normalize_invite(text)` | invite validation/onboarding internals | Input normalization helper, not a user-facing endpoint. |
| `recompute_task_status(uuid)` | assignment/task triggers and workflows | Maintains derived task state. |
| `dependencies_satisfied(uuid)` | task workflow/trigger | Internal consistency helper. |

## Trigger-only functions

`handle_new_user()`, `protect_profile()`, `tasks_guard()`, `tasks_check_department()`, `assignee_guard()`, `assignee_recompute()`, `comment_activity()`, `evidence_activity()`, `dependency_guard()`, `dependency_cycle_guard()`, `message_before_insert()`, `message_after_insert()`, `audit_immutable()`, and `touch_updated_at()` are database trigger entry points. They are not user-facing RPCs and should remain without direct client EXECUTE grants.

## RLS and authorization predicates

These functions are re-granted to `authenticated` because PostgREST queries or RLS policies need to evaluate them in the caller's context. The functions are designed to derive the acting identity from `auth.uid()` rather than accepting a caller-supplied actor identity:

- `level_rank(text)`
- `my_role(uuid)`
- `is_member(uuid)`
- `is_owner(uuid)`
- `perm_level(uuid,text)`
- `has_perm(uuid,text,text)`
- `is_dept_leader(uuid,uuid)`
- `has_dept_perm(uuid,text,text,uuid)`
- `is_conversation_member(uuid)`
- `can_see_task(uuid)`
- `can_manage_task(uuid)`
- `can_see_message(uuid)`
- `safe_uuid(text)`
- `is_admin()`
- `shares_workspace_with(uuid)`
- `can_upload_task_evidence(uuid)`
- `can_upload_conversation_attachment(uuid)`

The last two predicates are used by the server before a service-role Storage write. Their return value is scoped to the current authenticated caller and the requested task/conversation.

## Approved user-facing workflow RPCs

These are explicitly allow-listed in migration 004. They still require their own owner/manager/member/permission checks inside the function; EXECUTE privilege alone is not authorization.

- `get_onboarding_code()`
- `rotate_invite_code(uuid)`
- `revoke_invite_code(uuid)`
- `create_task(uuid,text,text,text,date,date,uuid,uuid[])`
- `transition_assignment(uuid,uuid,text,jsonb)`
- `create_conversation(uuid,text,text,uuid[])`
- `mark_conversation_read(uuid)`
- `grant_permission(uuid,uuid,text,text,text,uuid)`
- `set_member_role(uuid,uuid,text)`
- `transfer_ownership(uuid,uuid)`
- `set_job_title(uuid,uuid,uuid)`
- `set_member_department(uuid,uuid,uuid,boolean)`
- `set_member_status(uuid,uuid,text)`
- `team_directory(uuid)`
- `workspace_people(uuid)`
- `my_workspace()`
- `my_permissions(uuid)`
- `upsert_workspace_role(uuid,uuid,text,text)`
- `set_role_permission(uuid,uuid,text,text)`
- `delete_workspace_role(uuid,uuid)`
- `set_member_custom_role(uuid,uuid,uuid)`
- `rename_workspace(uuid,text)`
- `add_task_assignees(uuid,uuid[])`
- `add_conversation_member(uuid,uuid)`
- `leave_conversation(uuid)`
- `complete_company_onboarding(text)`
- `join_workspace_with_code(text)`

## Service-only RPC

- `check_invite_code(text)` returns only a boolean validity result and is granted to `service_role` only. The browser does not call this function directly; signup calls it through `rest.rpcService` on the Express server.

## Catalog verification

After applying all migrations and both Storage policy files, run the following with an administrative SQL session:

```sql
select * from e2m_private.security_function_inventory
order by security_definer desc, schema_name, function_name;
```

The automated assertions in `supabase/tests/security-function-privileges.sql` fail if the five internal write helpers or the invite preflight have unintended direct execution privileges, or if a public SECURITY DEFINER function lacks the required safe search path. This SQL has not been run against a real PostgreSQL database in this environment.
