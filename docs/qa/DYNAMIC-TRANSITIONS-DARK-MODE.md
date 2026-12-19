# E2M — Dynamic Page Transitions & Dark Mode Repair

## Changes

- Enabled same-origin cross-document View Transitions through `@view-transition { navigation: auto; }`.
- Added named transitions for the app sidebar, topbar, page content and mobile navigation.
- Added document enter/exit and content transition animations. Reduced-motion preferences disable the view-transition animations.
- Added intent-based prefetch for allow-listed internal app pages on pointer hover, keyboard focus and touch. Prefetch is same-origin and restricted to known application HTML routes.
- Rebuilt dark-theme semantic tokens: distinct surfaces, brighter readable text, clear borders, accessible primary/action colors and chart colors.
- Added dark-specific contrast treatments for form controls, buttons, selected tabs, badges, tables, modals, admin surfaces, messages, navigation, status labels, uploads and code blocks.
- Preserved ordinary navigation as the fallback for browsers that do not support cross-document View Transitions. No SPA router or backend/API contract was introduced.

## Verification

- Added five unit checks covering transition opt-in, reduced-motion fallback, same-origin intent prefetch, primary button contrast (4.78:1), dark control coverage and app page stylesheet inclusion.
- `npm test`: 384 tests discovered; 156 passed; 228 skipped because `TEST_DATABASE_URL` is not configured; 0 failed.
- `npm run check`: project structure and hygiene passed. The local check environment did not have dotenv installed and no Supabase URL configured, so this was source/project validation only.
- `tinycss2`: 277 CSS rules parsed; 0 parse errors.
- JavaScript syntax checks passed for modified shared navigation and the added test.

## Important runtime note

Cross-document View Transitions are supported in current Chromium browsers and activate when both pages on the same origin opt in. A page still performs its normal document navigation and API requests; the transition hides the abrupt visual cut, and intent-prefetch can reduce the wait. This is not an SPA router and cannot eliminate genuine network/database latency. Unsupported browsers keep normal navigation.
