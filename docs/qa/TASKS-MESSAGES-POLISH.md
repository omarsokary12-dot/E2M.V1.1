# E2M Tasks, Evidence Chooser, Dashboard Charts and Messages Polish

## Scope
- Refined the Tasks workspace and renamed its primary view to **All assignments**.
- Added a compact, data-derived assignment overview (total visible tasks, active work, awaiting review, and overdue).
- Replaced plain status/priority filter presentation with labeled custom select controls while preserving the existing native `<select>` elements and their `data-f` hooks.
- Explicitly initialised the branded file picker after task-detail rendering so the evidence upload chooser is present after opening an assignment in the retained SPA view.
- Styled the task evidence upload area as a clear attachment card; the original file input, form name, accept rules, upload API and validation are unchanged.
- Added a subtle E2M chart palette across status, priority, workload and completion trend bars using the existing server-provided values.
- Added management-oriented hierarchy to Messages: conversation/unread counts, conversation types, peer identity, stronger message bubbles and a clear composer.
- Reports page files and rendering were not changed.

## Data and security
All task counts are derived from the tasks already returned to the current user by the existing API. No new endpoints, schema changes, permission changes, seeded numbers, or cross-workspace data access were added. Messaging API routes and conversation membership checks remain unchanged.

## Validation
- `npm test`: 396 tests discovered; 168 passed, 228 skipped because `TEST_DATABASE_URL` is not configured, 0 failed.
- JavaScript syntax checked across the edited feature modules and shared file picker.
- CSS parsed with tinycss2: 0 parser errors in `premium.css`.
- `npm run check`: project structure and hygiene OK. Environment checks correctly reported no Supabase/Gemini credentials in this build workspace.
- No live Supabase integration or authenticated browser test was run in this environment.
