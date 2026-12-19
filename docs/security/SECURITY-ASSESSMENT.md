# E2M Security Assessment & Remediation Record

**Assessment build:** 2.1.0 (source-derived changes based on the `Employee-2-Manager-QA-UI-200-Fixed.zip` baseline)  
**Assessment date:** 2026-12-18  
**Scope:** local source review, local deterministic Node regressions, and browser UI regression using synthetic fixtures only.

## Executive result

This build contains substantive defensive changes, but it is **not yet security-certified or production-verified**. The source review identified several privilege and request-boundary risks. The changes below address the source-level issues that could be safely remediated without a live disposable PostgreSQL/Supabase environment. Database privilege behavior, RLS, Storage policy behavior, signup-confirmation lifecycle, and live Express/Supabase integration remain unverified here.

## Findings and remediation status

| ID | Severity | Source finding | Change in this build | Evidence/status |
|---|---|---|---|---|
| E2M-SEC-001 | Critical investigation | `002_multi_tenant.sql` grants `EXECUTE` on every public function to `authenticated`; internal SECURITY DEFINER write helpers have no direct caller authorization contract. | Added additive `004_security_hardening.sql`: revoke broad EXECUTE, grant only enumerated RLS/workflow RPCs, keep write helpers internal, pin SECURITY DEFINER search paths, add catalog inventory view and SQL assertions. | Source-confirmed exposure pattern; migration and SQL tests added; **not applied against a real PostgreSQL instance in this environment**. |
| E2M-SEC-002 | High | `check_invite_code(text)` was granted to `anon` and `authenticated` and returned a company name. | New migration returns only `{valid:boolean}` and grants execute to `service_role`; signup calls a server-only `rpcService` helper. | Source/code regression checks passed; real PostgREST privilege test blocked. |
| E2M-SEC-003 | High | Raw Storage INSERT could be broader than metadata authorization and bypass Express magic-byte checks. | Removed authenticated INSERT policies for avatar, task-evidence and conversation-file buckets; server routes validate bytes, authorize via user-scoped predicates, upload with server-only key, write metadata through RLS, and clean up failed objects. | Source/unit checks passed; PostgreSQL/Storage policy tests blocked. |
| E2M-SEC-004 | High | Cookie parser could throw on malformed percent-encoding; refresh cookie path did not cover v1 API routes. | Bounded parser rejects invalid/duplicate auth cookies; Express 4 middleware forwards rejections; refresh cookie uses `/api` and logout clears with same path; refresh requests share one rotation per old token for a short overlap window. | Deterministic Node regression tests passed; real browser cookie refresh against Supabase not run. |
| E2M-SEC-005 | High | Unsafe requests could reach body parsing before CSRF/origin and coarse API limits. | CSRF/origin and coarse API limiter now precede JSON parsing; request size is bounded; 5 MB base64 evidence receives a 7 MB bounded JSON envelope. | Static/middleware regression tests passed; live HTTP integration not run. |
| E2M-SEC-006 | High | Production could silently fall back to localhost/insecure cookies; proxy trust could be broad. | Strict HTTPS `APP_BASE_URL`; production HTTPS Supabase URL and keys required; explicit proxy IP/CIDR or bounded hop count only; test rate-scale rejected in production. | Configuration regression tests passed; production deployment not exercised. |
| E2M-SEC-007 | High | Gemini base override could direct the server key to an arbitrary target or follow redirects. | Production accepts only official Gemini origin, test-only localhost mock, and `redirect:'error'`. | Source regression checks passed; live network canary not run. |
| E2M-SEC-008 | Medium | Raw database/auth errors could be written to logs. | Signup and central error handling now log safe categories/codes only; no raw error message/body/token logging. | Source regression checks passed; logger integration capture not run. |
| E2M-SEC-009 | High / unresolved | The `auth.users` insert trigger in migration 002 increments invitation usage and creates active employee membership immediately; it does not defer those effects until email confirmation. | No lifecycle migration was applied because a pending-onboarding redesign cannot be safely validated without a disposable Supabase/PostgreSQL environment. | Source-confirmed behavior; **OPEN / BLOCKED**. Do not assume unverified signup is fixed. |
| E2M-SEC-010 | High / constrained | Rate limiter is an in-memory Map and is not shared between instances. | Kept local/test functionality; production startup requires explicit single-instance mode acknowledgement. | Source-confirmed limitation, explicitly guarded; shared Redis/Postgres limiter is not implemented. |

## Test evidence

The current local execution record is maintained in `docs/qa/QUALITY-ASSURANCE-REPORT.md` and `docs/qa/REMAINING-LIMITATIONS.md`.

- Node deterministic unit/security regressions: **131 passed, 0 failed** in the latest focused run.
- Browser UI suite: **200 passed** in Chromium with the actual local HTML/CSS/JavaScript and deterministic isolated API fixtures. This is not a live Express/Supabase integration test.
- Full `npm test`: includes database/Storage/e2e suites that are skipped when no explicitly approved local `TEST_DATABASE_URL` exists. Skips are not passes.
- PostgreSQL migrations, actual function ACLs, RLS, Storage RLS, real Auth confirmation, and real Supabase signed URLs were not executed here.
- The requested 200-case security suite has not been completed or passed. Its requested coverage is recorded in `docs/security/SECURITY-200-MATRIX.md`; integration cases are marked BLOCKED or NOT RUN honestly.

## Acceptance decision

**Not approved for production launch yet.** Before production use, apply migration 004 and both Storage policy files to a disposable Supabase clone, execute the database-backed security tests, implement and verify deferred invitation consumption on email confirmation, and configure the single-instance limiter restriction or implement a shared limiter. Then retest all role workflows and cookie refresh on a deployed HTTPS test environment.
