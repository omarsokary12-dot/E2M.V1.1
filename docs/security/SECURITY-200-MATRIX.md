# SEC-001–SEC-200 Security Test Matrix

This matrix records the requested security test scope without pretending that unavailable integration tests passed. The executable offline regression suite currently contains 61 named security-specific checks (plus validation and database-reset unit tests). The 200-case UI suite is separate and is not counted as security testing.

**Status key:**
- **PASS (unit/source):** deterministic local unit or source-regression check ran; not a PostgreSQL/network penetration test.
- **BLOCKED:** requires a disposable PostgreSQL/Supabase/Express environment not available in this run.
- **NOT RUN:** not implemented as an executable test case in the current build.

| IDs | Coverage | Status | Notes |
|---|---|---|---|
| SEC-001–SEC-025 | Session and authentication | PASS (unit/source) for malformed cookie parsing, duplicate/oversized cookie rejection, refresh path, HttpOnly, refresh coalescing and config checks; BLOCKED for real auth, confirmation, logout, session fixation and live HTTP behavior. | See `tests/security/security-regressions.test.js`; no real Supabase auth was used. |
| SEC-026–SEC-050 | Direct RPC and SECURITY DEFINER | PASS (source assertions) for additive migration, blanket revoke/allowlist and named helper non-grants; BLOCKED for live ACL inspection and actual `SET ROLE` calls. | SQL assertions in `supabase/tests/security-function-privileges.sql` are ready but unexecuted. |
| SEC-051–SEC-075 | Workspace, role and privilege security | BLOCKED. | Requires real Postgres users/workspaces and execution of guarded RPCs. |
| SEC-076–SEC-100 | RLS and tenant isolation | BLOCKED. | Existing `tests/security/db-rls.test.js` is preserved but skipped without `TEST_DATABASE_URL`. |
| SEC-101–SEC-120 | HTTP and request security | PASS (unit/source) for CSRF/origin guards, parser/limiter order, production config and dotfile settings; BLOCKED for real proxy/CORS/HTTP integration. | `SEC-CSRF-*`, `SEC-HTTP-*` in the offline suite. |
| SEC-121–SEC-140 | XSS, injection and unsafe rendering | NOT RUN as a complete independent 20-case security suite. | Existing CSV formula-neutralization tests are unit-tested; full XSS sinks and URL rendering require a dedicated browser-security suite. |
| SEC-141–SEC-160 | Storage and uploads | PASS (unit/source) for server-only upload architecture, parser checks, base64 and magic-byte validation, direct INSERT policy removal; BLOCKED for real Storage RLS, signed URLs and cleanup integration. | Storage database tests updated to deny direct client inserts, but not run. |
| SEC-161–SEC-180 | Rate limits, abuse and logging | PASS (unit/source) for per-key limiter behavior, test-only scale, process-local documentation, error sanitization and pre-parser coarse limiter; BLOCKED for multi-instance shared-store/IP/proxy integration. | A shared production limiter is not implemented; production is guarded to single instance with explicit acknowledgement. |
| SEC-181–SEC-200 | AI and external integration | PASS (source checks) for user-scoped DB fetch, server-only key references, official upstream allowlist and redirect refusal; BLOCKED for live local redirect canary, Gemini data-boundary integration and upstream timeouts. | No live Gemini call was made. |

## Honest count

This build **does not claim SEC-001–SEC-200 are all implemented or passed**. The requested exact 200 independent security test cases remain an outstanding engineering deliverable. The IDs above map the acceptance scope and status groups, not fabricated executable evidence.
