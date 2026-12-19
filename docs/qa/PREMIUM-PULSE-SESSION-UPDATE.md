# Premium Pulse UI + Persistent Session Update

Date: 2026-12-18

## Scope

This update layers a refreshed visual system over the existing Employee 2 Manager project. Existing route contracts, server authorization, workspace permission checks, Supabase schema, and feature modules were not intentionally replaced.

### UI changes

- Added `public/styles/premium.css` and linked it from all 26 public HTML pages.
- Added `public/shared/design-elements.js` with dependency-free native Web Components: `e2m-icon` and `e2m-status`.
- Added `public/shared/i18n.js` with saved Arabic/English preference, document `lang`/`dir`, dynamic text translation for dictionary matches, and translation of common accessible attributes.
- Added Auto/Light/Dark theme preference. Auto follows `prefers-color-scheme`.
- Added a persistent desktop sidebar collapse preference and a compact five-item mobile navigation.
- Restyled login and sign-up with an immersive E2M brand stage and responsive form surface.
- Added dark-surface, RTL, keyboard-focus and reduced-motion styling.

### Persistent authentication

- Refresh token remains in an HttpOnly cookie scoped to `/api`; access token remains HttpOnly.
- Refresh cookie max-age is now 30 days. Secure is applied according to the app's canonical HTTPS configuration; SameSite remains Strict.
- Existing session is silently checked when opening Login or Sign Up. An authenticated user is redirected to dashboard or onboarding.
- No credentials or token values are stored in browser localStorage/sessionStorage.
- Logout clears both cookies. Supabase session policies/revocation still apply.

## Verification completed in the build environment

- `node --check` on all project JavaScript files: passed (0 syntax errors).
- `node --test tests/security/security-regressions.test.js tests/unit/session-persistence.test.js`: passed (69 tests).
- `node --test tests/unit/auth-admin.test.js tests/unit/csv-validate.test.js tests/unit/db-reset-safety.test.js`: passed (72 tests).
- `node scripts/check-project.js`: project structure and hygiene passed. Supabase and Gemini were unconfigured in this isolated build environment, as expected.
- `npm test`: 144 passed, 228 skipped, 0 failed. The skipped tests are gated on `TEST_DATABASE_URL` and explicit approval for a disposable local test database; they are not counted as passes.
- HTML structure checks: 26 public pages passed.
- CSS parser check: 12 stylesheets parsed with 0 top-level parse errors.
- ZIP integrity and `.env` exclusion were verified in the delivered archive.

## Not verified here

- No live Supabase credentials were available in this build environment; live sign-up, sign-in, email confirmation, Storage uploads and session refresh were not exercised against the user's project.
- PostgreSQL RLS/Storage integration suites require an explicitly approved local disposable test database. They were not run here.
- Chromium browser visual tests were not run in this environment. Review the UI in the user's browser at desktop and mobile widths before production.
- The Arabic dictionary covers shared navigation and common labels, not every page-specific sentence. Remaining untranslated copy stays readable in English while layout direction changes to RTL.
- `e2m-icon` uses an in-project Tabler-inspired subset of SVG line icons rather than bundling the full upstream Tabler icon library.
- Web Components are native in-project elements, not the full Web Awesome component package. This avoids a new external runtime/build dependency and preserves the plain HTML/CSS/Vanilla JS stack.

## Manual acceptance checklist

1. With a working Supabase project and valid `.env`, create an account with a unique email and a profile photo.
2. If email confirmation is enabled, confirm the email, then sign in once.
3. Close and reopen the browser, visit `/login.html`, and verify it redirects into the workspace while the session remains valid.
4. Visit `/signup.html` while signed in; verify it redirects rather than creating a second account.
5. Sign out; verify cookies are cleared and the next protected visit requires sign-in.
6. Switch Auto/Light/Dark; reload and verify the saved preference.
7. Switch English/Arabic; reload and verify `lang`, `dir`, common translations and layout direction.
8. Test desktop sidebar collapse, keyboard navigation, reduced-motion setting and mobile bottom navigation.
