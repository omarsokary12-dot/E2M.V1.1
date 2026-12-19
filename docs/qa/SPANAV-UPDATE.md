# E2M SPA Navigation and Top Navigation Update

## Changes
- Replaced the vertical left rail with a sticky, full-width horizontal navigation bar at the top of authenticated pages.
- Kept a compact expandable navigation row on small screens; removed the old fixed mobile drawer and bottom navigation behavior.
- Added a client-side router for Dashboard, Tasks, Team, Messages, Reports, Analytics, Organization, Notifications, Settings, Profile, Task detail, and Review.
- Uses History API navigation and keeps initialized route views in memory. Returning to an already visited section reuses the same DOM view and event handlers.
- The router has an explicit per-route JavaScript asset manifest; it does not request or parse another page's HTML during navigation. First visits load only that section's JavaScript modules.
- Prefetches page feature scripts on hover, focus, or touch intent. First visits show a page skeleton while missing route code initializes.
- Added full-window skeleton markup for initial session restoration and a full content skeleton for first-time route initialization.
- Converted Team -> direct Message navigation to the router and gave direct-message deep links separate cached views.
- Replaced the basic file chooser appearance with a custom rounded native-input-backed control. The original file input remains the functional form control, preserving accept, multiple, form submission, and existing upload handlers.
- Updated the shared motion navigation helper to use the in-app router for authenticated app routes.

## File chooser choice
Reviewed Web Awesome, FilePond, Uppy, Dropzone, Vaadin Upload, DaisyUI, Flowbite, Bootstrap, Shoelace, and a native HTML file input with a custom Web Component-style button. The last approach was selected for E2M because it does not replace existing upload transport, file validation, or Supabase Storage logic.

## Verification
- `node --check` across all browser JavaScript files: passed.
- `npm test`: run after this update; see the final test summary from the build.
- Live Supabase auth, Storage, and RLS integration tests were not run in this offline source build.


## Top navigation and route lifecycle hardening

- The authenticated navigation remains a full-width top rail on desktop and mobile.
- SPA route changes use `history.pushState`; the router does not fetch another route HTML document.
- First visits load only that route's JavaScript assets (in dependency order) and show a full-content skeleton while the page mounts.
- Mounted route DOM is retained in the shared app shell; returning to a visited route restores its existing view without re-running the page initializer.
- The route asset loader uses a de-duplicated promise cache and supports retry after a failed script load.
- The shell emits `route:deactivate` when the visible view changes. The Messages polling loop pauses while its cached view is hidden and resumes when that view is restored.
- The custom rounded file chooser keeps the original native `input[type=file]`, preserving `accept`, `multiple`, `files`, form reset and existing upload handlers.

Verification performed for this update:
- All public JavaScript files passed `node --check`.
- Focused SPA and file chooser unit tests passed.
- Full `npm test` run: 164 passed, 228 skipped because `TEST_DATABASE_URL` is not configured, 0 failed. The skipped tests require an isolated database and were not run against the user's Supabase project.
- A real-browser interaction run and a live Supabase integration run were not performed in this environment.
