# E2M Bug and Fix Log — 2026-12-18

This log records source defects repaired in the isolated working copy and remaining issues observed during screenshot review. It does not claim live backend verification.

| ID | Severity | Finding | Source | Repair / status | Regression evidence |
|---|---|---|---|---|---|
| FIX-001 | High UX | Legacy reveal bridge added `.in` while shared motion CSS expects `.is-revealed`; content could remain transparent | `public/shared/compat.js`, `public/shared/motion.js`, `public/styles/motion.css` | Fixed by delegating compatibility reveal to shared motion initializer | UI test checks Dashboard root becomes visible; UI suite 200/200 |
| FIX-002 | Medium UX | Feature tabs overflowed at mobile width | `public/styles/features/features.css` | Added mobile wrapping and width constraints | UI responsive cases; 200/200 |
| FIX-003 | Medium UX | Settings generated invalid grid class combination and completion select overflowed | `public/js/page-settings.js` | Corrected grid classes and constrained select width | UI mobile case; 200/200 |
| FIX-004 | Medium accessibility | Signup profile photo was validated in JS but not marked required in HTML semantics | `public/signup.html` | Added `required` and `aria-required="true"` | UI auth/accessibility cases; 200/200 |
| FIX-005 | High runtime | Organization page read an unsupported nested session workspace property | `public/js/page-organization.js` | Uses actual E2M workspace context | Organization rendered without uncaught page error in browser run |
| FIX-006 | High authorization UX | Recurring action permission fell back to broad task management permission | `public/js/features/tasks/tasks.js` | Uses dedicated `canManageRecurring` capability only | Source repair; live permission behavior still needs backend integration tests |
| FIX-007 | High test safety | DB reset safety check was not sufficiently explicit for destructive reset | `scripts/db-reset.js`, `scripts/db-reset-safety.js` | Added explicit marker, `NODE_ENV=test`, localhost allowlist, test DB name, application DB target comparison | 12 unit safety cases pass; no DB reset executed |
| FIX-008 | High test completeness | Test DB reset omitted migration 003 and conversation storage policy setup | `scripts/db-reset.js` | Added full migration/storage setup sequence after inspecting current project files | Source inspection only; requires isolated local Supabase to verify |
| FIX-009 | Medium tooling | Project-check script referenced obsolete paths | `scripts/check-project.js` | Updated to `public/styles/`, `public/shared/`, migration 003 and storage policies | Not runnable because `dotenv` dependency unavailable |
| FIX-010 | Medium test tooling | UI had no browser suite | `tests/ui/` | Added 200 independent Playwright/Chromium cases with isolated API fixtures | 200/200 browser cases passed |
| TEST-001 | Medium test harness | Signup test expected old text | `tests/ui/test_ui_200.py` | Corrected assertion to match actual page copy | Included in 200 pass |
| TEST-002 | Medium test harness | Task table test assumed a wrapper class not present in source | `tests/ui/test_ui_200.py` | Changed assertion to verify real semantic table and responsive rules | Included in 200 pass |
| VIS-001 | Medium visual | Dashboard completion chart looks like oversized filled blocks | Dashboard/chart UI | Not yet repaired | Screenshot: `docs/qa/screenshots/dashboard-desktop.png` |
| VIS-002 | Medium visual | Task status and due dates wrap awkwardly in desktop table | Tasks CSS/layout | Not yet repaired | Screenshot: `docs/qa/screenshots/tasks-desktop.png` |
| VIS-003 | Low visual | Team directory is functional but visually plain | Team UI | Not yet repaired | Screenshot: `docs/qa/screenshots/team-desktop.png` |
| VIS-004 | Low visual | Sidebar logo/mark appears clipped | Shell/brand asset display | Not yet repaired | Inspect intrinsic asset padding, size and overflow |

## Important blockers

- `pg` missing prevents four test files from importing.
- `dotenv` missing prevents `npm run check` from starting.
- `npm ci` timed out.
- No local PostgreSQL / `TEST_DATABASE_URL`; RLS and migration integration remain unverified.
- No live Express/Supabase integration test ran.


## Security remediation pass — 2026-12-18

| ID | Severity | Finding | Repair / status | Verification |
|---|---|---|---|---|
| SEC-FIX-001 | Critical investigation | Broad `EXECUTE` grant on all public functions exposed internal helper RPC surface | Added `004_security_hardening.sql` to revoke broad grants and explicitly re-grant approved RLS/workflow functions; internal write helpers remain ungranted; SECURITY DEFINER search paths pinned; private inventory view added | Offline SQL source assertions pass; live ACL execution blocked |
| SEC-FIX-002 | High | Invite preflight directly callable from anon/authenticated and returned workspace name | Service-only RPC, returns only boolean, Express uses `rpcService` | Source regression passes; live PostgREST ACL blocked |
| SEC-FIX-003 | High | Direct raw Storage upload could bypass Express validation | Removed authenticated INSERT policies; upload paths now validate signatures and authorize before server-side service upload; metadata remains user-RLS scoped; cleanup on failure | Unit/source checks pass; real Storage tests blocked |
| SEC-FIX-004 | High | Malformed auth cookies, refresh path mismatch, concurrent refresh | Bounded parser and Express 4 rejection forwarding; refresh cookie `/api`; short single-flight rotation | Node regression tests pass |
| SEC-FIX-005 | High | CSRF and general limiter after request parsing | Moved before JSON parsing; bounded 64 KB defaults, 3 MB avatar, 7 MB base64 evidence envelopes | Node/source regression passes; live HTTP blocked |
| SEC-FIX-006 | High | Unsafe production origin/proxy defaults | Require canonical HTTPS app origin and HTTPS Supabase URL/keys in production; explicit proxy allowlist or hop count | Config unit tests pass |
| SEC-FIX-007 | High | Gemini key could be sent to arbitrary overridden host or redirected | Official Gemini origin only in production; local mock only in test; redirects rejected | Source regression passes; redirect canary blocked |
| SEC-FIX-008 | Medium | Raw upstream database/auth errors could leak to logs | Structured categories and safe error output; no raw DB messages or tokens | Source regression passes; live log capture not run |
| SEC-OPEN-009 | High | Unverified employee signups consume invitation usage and receive active membership at auth-user insertion | Not safely remediated without disposable Supabase validation; pending-onboarding trigger lifecycle remains open | Source confirmed; BLOCKED |
| SEC-OPEN-010 | High / deployment | Rate limiter uses per-process memory | Production startup guarded to single-instance acknowledgement; shared Redis/Postgres store not implemented | Source confirmed; unit checks pass for test scaling |

After these edits: focused offline Node run **131/131 pass**, full `npm test` **134 pass / 225 skipped / 0 fail**, and UI **200/200 pass**. No live PostgreSQL, Supabase or Gemini service was contacted.
