# E2M Navigation Loading Optimization

## Changes

- Removed the per-document `GET /api/v1/health` preflight from the feature API adapter. This app mounts `/api/v1`; feature calls now go directly there. The existing structured `ROUTE_NOT_FOUND` fallback to the legacy route remains.
- Fetch public client configuration and the authenticated session concurrently during shell startup.
- Avoid the protected permission-catalog request on every page when no navigation item requires a catalog key.
- Render dashboard data without waiting for the saved widget-layout request; saved preferences are applied when they arrive.
- Start the Tasks list request immediately and load people/departments in parallel for create/reassign controls.
- Render the Team directory as soon as the people response arrives; departments and job titles continue loading in the background.
- Do not wait for the non-critical message read-receipt update before starting live updates after the selected thread has loaded.
- Reduced the explicit page-leave transition wait from 150 ms to 80 ms.
- Prefetch a destination document only when a navigation link receives pointer or keyboard focus, rather than preloading every page.

## Validation

- Added seven source-level regression tests for navigation request sequencing and loading behavior.
- JavaScript syntax checks passed for every changed script.
- `npm test`: 144 passed, 0 failed, 228 skipped because `TEST_DATABASE_URL` is not configured. The skipped database-backed tests were not counted as passed.
- No real Supabase latency or end-to-end browser performance measurement was performed in this environment. Actual response times still depend on the network, Supabase region/health, and database query execution.

## Notes

No database migrations, RLS policies, account roles, session-cookie rules, API payload contracts, or privileged server keys were changed.
