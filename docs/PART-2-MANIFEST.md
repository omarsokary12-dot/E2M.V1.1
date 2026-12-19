# PART 2 MANIFEST: Design system, motion, shared frontend, and public/auth pages

Employee 2 Manager (E2M). This document is the integration contract for Part 3 (authenticated pages) and Part 1 (backend). Read it before writing any page.

Status (revision 2): all files are written and have passed static consistency checks: script and stylesheet references resolve, no inline scripts, no third-party hosts, no browser-side token handling, and every element ID used by a page script exists. **Nothing has been run in a browser and no runtime verification has been performed.** Treat the first integrated run as the first real test.

Architecture decisions in force (final): HttpOnly cookie sessions only; `/api/v1` is the frontend contract and `/api/*` stays as it is; no browser-side Supabase client; no CDN scripts; permissions come only from the canonical catalog supplied by Part 1.

---

## 1. Files delivered

All paths are relative to the archive root. Only Part 2 scope is included. Server code, database migrations and Part 3 feature pages are not part of this archive.

### Public marketing and utility pages
| File | Purpose | Indexable |
|---|---|---|
| `public/index.html` | Homepage: hero with product composition, four-step workflow, feature rows, permissions, AI assistance, final CTA | Yes |
| `public/security.html` | Security overview (no certifications claimed) | Yes |
| `public/terms.html`, `privacy.html`, `cookies.html`, `acceptable-use.html`, `dpa.html`, `copyright.html` | Legal pages (template text, see section 9) | Yes |

### Authentication and onboarding pages (all `noindex,nofollow`)
| File | Purpose |
|---|---|
| `public/login.html` | Sign-in. Shows `?expired=1` and `?reset=1` notices. Honours `?next=` (same-origin paths only). |
| `public/signup.html` | Registration: owner or employee, shared fields, required photo, legal acceptance, real upload progress. Supports `?as=employee`. |
| `public/forgot-password.html` | Recovery request. Always shows the same confirmation message. |
| `public/reset-password.html` | Sets a new password after the emailed link creates a recovery session. |
| `public/onboarding.html` | Completes setup for signed-in users who have not finished onboarding. |

### Static assets
| File | Note |
|---|---|
| `public/assets/e2m-logo.png` | Official logo, unmodified (1254 x 1254 RGB PNG). Used for favicon, header and footer. Displayed clipped to a circle (CSS only) because the file has no transparency. |
| `public/assets/og-image-1200x630.png` | Open Graph and Twitter preview, 1200 x 630. Built from the official emblem, cropped above the wordmark and placed unaltered on a white tile over the brand navy. |

### Styles (`public/styles/`), load order matters
| File | Contents |
|---|---|
| `tokens.css` | All design tokens (colour, text, space, radius, elevation, motion, layering, widths, chart palette, gradients) and the dark theme overrides |
| `reset.css` | Minimal reset |
| `base.css` | Element defaults, typography utilities, global focus ring, skip link, `.sr-only`, `.code` |
| `layout.css` | Primitives (`.container`, `.stack`, `.cluster`, `.split`, `.grid-*`), public site shell, legal layout, auth split layout, authenticated app shell, marketing blocks |
| `components.css` | Buttons, fields, alerts, badges, avatars, cards, progress, tables, lists, timeline, tabs, segmented control, upload, toast, modal, drawer, menu, tooltip, skeleton, states, code box |
| `motion.css` | Keyframes, reveal and stagger, chart entrances, overlay enter and exit, toast, menu, accordion, shake, reduced-motion overrides |
| `responsive.css` | Breakpoints and mobile rules (1180, 1100, 900, 600 px, plus landscape short-height rule) |

### Shared JavaScript (`public/shared/`), classic scripts, no inline code
| File | Exposes |
|---|---|
| `core.js` | `window.E2M`, `E2M.config`, `E2M.events`, `E2M.utils`, `E2M.theme`, `E2M.prefersReducedMotion()`, `E2M.version` |
| `motion.js` | `E2M.motion` (reveal, stagger, progress, chart draw, value tween, accordion, tab indicator, page navigation helper) |
| `api.js` | `E2M.api`, `E2M.ApiError` |
| `auth.js` | `E2M.auth` (cookie-session sign-in, sign-up, sign-out, session probe, permission catalog and UI helpers) |
| `ui.js` | `E2M.ui` (toast, confirm, modal, drawer, loading, states, form feedback, tabs, menus, accordions, tooltips) |
| `app-shell.js` | `E2M.mountAppShell` |
| `pages/form-common.js` | `E2M.forms` (auth form helpers) |
| `pages/login.js`, `signup.js`, `forgot.js`, `reset.js`, `onboarding.js` | Page controllers for the auth pages above |

Total shared and page JavaScript: about 150 KB unminified. No third-party script is loaded.

---

## 2. Load order for any E2M page

Every page must load these in this order, with `defer`, and must not use inline `<script>` or inline event handler attributes (the server CSP blocks them):

```html
<link rel="stylesheet" href="/styles/tokens.css" />
<link rel="stylesheet" href="/styles/reset.css" />
<link rel="stylesheet" href="/styles/base.css" />
<link rel="stylesheet" href="/styles/layout.css" />
<link rel="stylesheet" href="/styles/components.css" />
<link rel="stylesheet" href="/styles/motion.css" />
<link rel="stylesheet" href="/styles/responsive.css" />
<script src="/shared/core.js" defer></script>
<script src="/shared/motion.js" defer></script>
<script src="/shared/api.js" defer></script>
<script src="/shared/auth.js" defer></script>
<script src="/shared/ui.js" defer></script>
<script src="/shared/app-shell.js" defer></script>
<script src="/your-page-module.js" defer></script>   <!-- Part 3 feature module -->
```

Authenticated pages need `api.js` and `auth.js` (both are required by `app-shell.js` at runtime). Public marketing pages need only `core`, `motion` and `ui`.

---

## 3. Authenticated page markup contract

Part 3 pages use exactly this structure. Only the `<div id="e2m-app">` root and the feature module are written by Part 3; everything else is created by `E2M.mountAppShell`.

```html
<!doctype html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Tasks · E2M</title>
  <!-- stylesheets and scripts in the order given in section 2 -->
  <script src="/js/tasks.page.js" defer></script>   <!-- Part 3 -->
</head>
<body>
  <div id="e2m-app"></div>
</body>
</html>
```

Part 3 feature module:

```js
(async () => {
  const shell = await E2M.mountAppShell({
    activePage: "tasks",                    // must match a nav key (section 5)
    title: "Tasks",
    breadcrumbs: [{ label: "Work" }, { label: "Tasks" }],   // optional; last item is the current page
  });
  shell.setLoading(true);
  E2M.ui.showSkeleton(shell.main, { variant: "list", rows: 4 });
  try {
    const { data } = await E2M.api.get("/tasks", { status: "in_progress" });
    // render data into shell.main using textContent or E2M.utils.escapeHTML
  } catch (err) {
    E2M.ui.showErrorState(shell.main, { error: err, onRetry: () => location.reload() });
  } finally {
    shell.setLoading(false);
  }
})();
```

**Important:** `mountAppShell` must be called from a page that has `#e2m-app`. It redirects to `/login.html` when there is no session and to `/onboarding.html` when the user has no membership.

---

## 4. `window.E2M` interfaces

### 4.1 `E2M.config`
- `apiBase`: `"/api/v1"`.
- `load()`: calls `GET /api/v1/public/config` once. Keeps only the whitelisted, non-secret keys `appOrigin`, `aiEnabled` and `supabaseReady`. Any other key is discarded. The browser never receives Supabase keys, service-role keys or the Gemini key.
- `get(key)`: returns a loaded value.

### 4.2 `E2M.api` (cookie-session client)
- Methods: `get(path, query?, options?)`, `post(path, body?, options?)`, `patch`, `put`, `del(path, options?)`, `request(method, path, options)`, `upload(path, payload, { method?, onProgress?, silentAuth?, timeout? })`, `applyFieldErrors(form, fieldErrors)`, `ApiError`.
- Every request uses `credentials: 'same-origin'`, `cache: 'no-store'` and `X-E2M-Request: 1`. The last header satisfies the server's CSRF guard on state-changing requests. There is **no** `Authorization` header. JavaScript never reads, stores or forwards a token.
- `upload` accepts a plain object (sent as JSON) or `FormData`. Sign-up and onboarding use the JSON form, which carries the photo as `avatarDataUrl`. `onProgress` reports real upload percentage through XHR.
- Success resolves `{ data, meta }`. Failure throws `E2M.ApiError` with `status`, `code`, `message`, `details`, `fieldErrors`.
- **401 handling.** The server already attempts a transparent refresh with the HttpOnly refresh cookie before it returns 401. If a 401 still arrives, the client calls `E2M.auth.handleExpired()`, which redirects to `/login.html?expired=1&next=...`. A request with `silentAuth: true` never redirects. Session probes use it.
- Error codes the client maps: `network_error`, `timeout`, `rate_limited`, `payload_too_large`, `request_blocked`, `server_error`, `request_failed`, plus any `code` the server returns.

### 4.3 `E2M.auth` (cookie-session model)
The server owns the Supabase session and sets it in HttpOnly cookies. `E2M.auth` asks the server who the user is and sends credentials. It never handles tokens.
- `loadMe(force?)`: `GET /api/v1/auth/me`, cached per page. Rejects on error.
- `probe(force?)`: as `loadMe`, but resolves `null` on 401 instead of throwing. Use it for "is anyone signed in?" checks.
- `requireSession()`: resolves the me payload. With no session, redirects to `/login.html?next=<path>` and never resolves.
- `getSession()`: alias of `probe()`.
- `signIn(email, password)`: `POST /api/v1/auth/login`. The server sets cookies; the page then calls `loadMe(true)`.
- `signUp(payload, { onProgress })`: `POST /api/v1/auth/signup` (section 6.3). Resolves `{ signedIn, redirect?, needsConfirmation?, email? }`.
- `requestPasswordReset(email)`: `POST /api/v1/auth/password/reset`. Always the same answer.
- `updatePassword(password)`: `POST /api/v1/auth/password/update`. Requires the session the reset link created on the server.
- `signOut({ next? })`: `POST /api/v1/auth/logout`, clears the local cache, then navigates to `next` (default `/login.html`).
- `handleExpired()`: see 4.2.
- `loadPermissionCatalog()`: `GET /api/v1/permissions/catalog`, cached. Resolves `{ version, permissions: [{ key, label, description, group }], keys }`.
- `getPermissionCatalog()`: the cached catalog, or `null`.
- `hasPermission(key)`: UI helper. Returns `true` only when the key is in the loaded catalog **and** in `me.permissions`. It is not a security control. The server checks every request.
- `getCurrentUser()`, `getCurrentMembership()`.
- Event: `auth:changed` with detail `{ event: 'SIGNED_IN' | 'SIGNED_OUT' }`.
- **Removed:** `getAccessToken()`, the Supabase browser client and all token handling. No replacement exists.

### 4.4 `E2M.ui`
- `toast(message, type, { duration?, action?: { label, onClick } })`. Types: `ok`, `error`, `warn`, `info`. Returns `{ dismiss() }`. Shows at most 4 at once. Errors stay for 6.5 s, other types for 4.5 s. Hover pauses the timer.
- `confirm({ title, message, confirmLabel, cancelLabel, danger })`: resolves `true` or `false`. Escape and backdrop click resolve `false`.
- `openModal({ title, body, actions, dismissible, onClose })` returns an entry with `close(result)`, `body`, `dialog` and `result` (a promise). Actions are `{ label, variant, onClick, result, dismiss }`. Body may be a string (set as text) or a DOM node.
- `closeModal(result?)`: closes the top modal.
- `openDrawer(options)` / `closeDrawer(result?)`: same options as the modal.
- Modals and drawers trap focus, close on Escape (when dismissible), lock page scroll, and restore focus to the trigger when closed.
- `setLoading(element, state)`: for buttons, wraps the label, adds a spinner, sets `aria-busy` and disables the button. For other elements, sets `aria-busy` and `.is-loading`.
- `showEmptyState(target, { icon?, title, description?, action?: { label, href } })`. `icon` is one of `inbox` (default), `alert`, `wifi`, `info`, `check`, `search`.
- `showErrorState(target, { title?, message?, error?, retryLabel?, onRetry? })`.
- `showSkeleton(target, { variant: 'list'|'cards'|'table'|'text', rows?, label? })`.
- `setFieldError(input, message)` / `clearFieldError(input)`: sets `aria-invalid`, `aria-describedby`, and a shake animation. Creates a `.field-error` element if one does not exist.
- `setAlert(element, message, type)`: `type` is `error`, `ok`, `info` or `warn`. An empty message hides the alert.
- `initAll(root)`, `initTabs(root)`, `initMenus(root)`, `initAccordions(root)`, `initTooltips(root)`. These run automatically on `DOMContentLoaded`, and `mountAppShell` calls `initAll` for its own content. Call them again for content inserted later.
- `iconSvg(name)`, `h(tag, attrs, children)`: safe DOM helpers. `h` sets text with `textContent`.

### 4.5 `E2M.utils`
`escapeHTML`, `formatDate(value, withTime?)`, `formatRelativeTime(value)`, `formatNumber(value, options?)`, `debounce(fn, ms)`, `throttle(fn, ms)`, `getInitials(name)`, `qs`, `qsa`, `uid(prefix)`, `clamp`, `sleep`, `safeUrl(url, fallback?)` (blocks `javascript:` and `data:`), `focusables(root)`.

### 4.6 `E2M.events`
- `on(name, handler, target?)` returns an unsubscribe function. `off(name, handler, target?)`. `emit(name, detail?, target?)`.
- Events are DOM `CustomEvent`s with the prefix `e2m:`. Default target is `document`.
- Events emitted by the shared modules: `auth:changed`, `shell:ready` (detail `{ activePage }`), `search:open`, `tab:change` (detail `{ tab, value }`).

### 4.7 `E2M.motion`
- `initReveal(root?)`: IntersectionObserver reveal for `.reveal` and `[data-stagger]`.
- `markStagger(group)`: sets `--i` on each child.
- `pageEnter(element)`: a one-shot page entrance.
- `measureProgress(root?)`: sets `--p` and ARIA values on `.progress[data-value]`.
- `drawChart(chartEl)`: adds `.is-drawn`. Call only after real data has been rendered.
- `prepareLine(pathEl)`: prepares an SVG path to draw in.
- `animateValue(el, from, to, ms?)`: tweens a number to a real value.
- `toggleAccordion(trigger, panel)`, `moveTabIndicator(tablist, tab)`, `pressFeedback(el)`, `navigate(href)`.
- Every helper checks `prefers-reduced-motion` and falls back to an instant change.

### 4.8 `E2M.mountAppShell(options)`
Options:
- `activePage` (string, required for highlighting; must match a nav key in section 5)
- `title` (string)
- `breadcrumbs` (array of `{ label, href? }`; the last item is the current page)
- `onSearch` (function; optional, replaces the default search action)

Returns a promise for:
| Property | Type | Meaning |
|---|---|---|
| `main` | HTMLElement (`#e2m-content`, `.app-content`, `tabindex=-1`) | The container Part 3 renders into |
| `root` | HTMLElement (`#e2m-app`) | The mount root |
| `sidebar` | HTMLElement (`aside.app-sidebar`) | Sidebar |
| `openNav()`, `closeNav(returnFocus?)` | functions | Mobile drawer control |
| `header` | HTMLElement (`header.app-topbar`) | Top header |
| `toastRoot`, `overlayRoot` | HTMLElement or null | Created on first use by `E2M.ui` |
| `user` | object | `me.user` |
| `membership` | object | `me.membership` |
| `permissions` | string[] | `me.permissions` |
| `navItems` | array | Navigation items visible to this user |
| `setTitle(title, breadcrumbs?)` | function | Updates the topbar title, breadcrumbs and `document.title` |
| `setLoading(state)` | function | Loading state on `main` |

The shell also creates: a skip link, a status bar for offline state (`#e2m-status-bar`), the search entry (desktop and mobile), a notifications link to `/notifications.html`, an account menu (profile, settings, sign out), and a mobile navigation drawer with a backdrop. It listens for `online` and `offline` and shows a warning toast.

---

## 5. Navigation and permission gating

| Key | Label | Href | Visibility |
|---|---|---|---|
| `dashboard` | Dashboard | `/dashboard.html` | Every member |
| `tasks` | Tasks | `/tasks.html` | Every member |
| `team` | Team | `/team.html` | Every member until a catalog key is set |
| `messages` | Messages | `/messages.html` | Every member |
| `reports` | Reports | `/reports.html` | Every member until a catalog key is set |
| `analytics` | Analytics | `/analytics.html` | Every member until a catalog key is set |
| `organization` | Organization | `/organization.html` | Every member until a catalog key is set |
| `notifications` | Notifications | `/notifications.html` | Every member |
| `settings` | Settings | `/settings.html` | Every member |
| `profile` | Profile | `/profile.html` | Every member |

Part 2 ships **no permission key names**. Each `NAV` item in `app-shell.js` has `permission: null`, so it is visible to every member, and the server decides what data each page receives. When Part 1 publishes the catalog, set `permission` to the exact catalog key for each gated item. An item then appears only when the key is in the loaded catalog **and** in `me.permissions`. A key missing from the catalog never appears. Hiding a link is a usability feature, not access control.

## 6. API contract used by the shared frontend

All paths are under `/api/v1`. Every endpoint below uses the HttpOnly session cookies. Part 1 must serve them, or `E2M.config.apiBase` in `core.js` must change and the pages must be re-checked. The existing `/api/*` routes stay in place. Where a `/api/v1` endpoint mirrors an existing route, its request and response shapes must match that route unless this section says otherwise.

### 6.1 Public
- `GET /api/v1/public/config`: `{ "data": { "appOrigin": "https://...", "aiEnabled": true, "supabaseReady": true } }`. No secrets.

### 6.2 Session and profile
- `GET /api/v1/auth/me`. Requires the session cookie; returns 401 with no valid session. Response `data`:
  ```json
  {
    "user": { "id": "uuid", "email": "name@company.example" },
    "profile": { "fullName": "...", "avatarUrl": "/api/v1/profile/avatar" },
    "membership": { "role": "owner|manager|employee", "workspace": { "id": "uuid", "name": "...", "status": "active" } },
    "permissions": ["<catalog key>"],
    "permissionCatalogVersion": "2026-12-01"
  }
  ```
  `membership` is `null` when the user has no workspace yet, and the frontend then routes to `/onboarding.html`. `avatarUrl` must be same-origin, or a short-lived signed URL. Storage bucket paths and object keys must not reach the browser.
  *Compatibility note.* The current `/api/auth/me` returns `workspace` as a flat object and `permissions` as an object map. The `/api/v1` shape above is canonical. Part 3's adapter reads it through `E2M.auth.loadMe()` and must not call endpoints directly.
- `GET /api/v1/permissions/catalog`: `{ "data": { "version": "...", "permissions": [{ "key", "label", "description", "group" }] } }`.

### 6.3 Authentication (cookie sessions)
- `POST /api/v1/auth/login`, body `{ email, password }`. Success sets the session cookies and returns `{ "data": { "ok": true, "user": { "id", "email" } } }`. Wrong credentials return 401 with a generic message; pending confirmation returns 403 with a "confirm your email" message. Rate limited.
- `POST /api/v1/auth/signup`, JSON body (up to 3 MB to allow the photo):
  ```json
  {
    "accountType": "company" | "employee",
    "email": "...", "password": "...", "fullName": "...", "consent": true,
    "companyName": "...", "website": "...", "industry": "...", "companySize": "...",
    "inviteCode": "E2M-XXXX-XXXX-XXXX",
    "avatarDataUrl": "data:image/jpeg;base64,..."
  }
  ```
  `companyName` is required for `company`. `inviteCode` is required for `employee`. `website`, `industry` and `companySize` are optional. **Part 1 must persist them or drop them.** If they are dropped, remove those fields from `signup.html` first. Password rule: 10 to 72 characters with at least one letter and one number. Responses: `{ "data": { "signedIn": true, "redirect": "/dashboard.html" } }` when the session is created, or `{ "data": { "signedIn": false, "needsConfirmation": true, "email": "..." } }`.
- `POST /api/v1/auth/logout`: clears the cookies. Returns `{ "data": { "ok": true } }`.
- `POST /api/v1/auth/password/reset`, body `{ email }`. Always returns the same neutral message.
- `POST /api/v1/auth/password/update`, body `{ password }`. Requires the recovery session created by the callback below.

**Required server callbacks (Part 1 must implement; the current implementation does not meet this).** The frontend must never receive a token in a URL fragment or query string.
- *Email confirmation.* Point the signup confirmation redirect at a server route, for example `GET /api/v1/auth/confirm?token_hash=...&type=signup`. The server verifies the token hash with Supabase, sets the HttpOnly cookies, and redirects to `/dashboard.html`, or to `/onboarding.html` when there is no membership.
- *Password recovery.* The reset email must link to `GET /api/v1/auth/password/callback?token_hash=...&type=recovery`. The server verifies the hash, sets the recovery session cookies, and redirects to `/reset-password.html` with no token in the URL.
- The current `/api/auth/password/recovery-session` route, which accepts tokens from the browser, must not be carried into the `/api/v1` surface.

**Cookie path.** The refresh cookie is currently scoped to `path=/api/auth`. It must also cover `/api/v1/auth`, for example by using `path=/`. Otherwise transparent refresh fails on the v1 surface.

### 6.4 Onboarding (signed-in users with no membership)
- `POST /api/v1/onboarding/owner`, body `{ consent: true, companyName, website?, industry?, companySize?, avatarDataUrl }`. Creates the workspace and returns `{ "data": { "ok": true, "redirect": "/dashboard.html" } }`.
- `POST /api/v1/onboarding/join`, body `{ consent: true, inviteCode, avatarDataUrl }`. Joins the workspace and returns the same shape.

The onboarding page reads `GET /api/v1/auth/me`. It does **not** use a separate status endpoint.

### 6.5 Errors
Every error uses `{ "error": { "code", "message", "details"?, "fieldErrors"? } }`. `message` is written for the user. `fieldErrors` is keyed by input `name`.

## 7. Design tokens and component classes (for Part 3)

### 7.1 Tokens
Colour: `--e2m-navy`, `--e2m-coral`, `--e2m-teal`, `--e2m-yellow`, `--e2m-orange`, `--e2m-bg`. Tints: `--navy-50/100/600/700`, `--teal-50/100/600/700`, `--coral-50/100/700`, `--yellow-50/100/700`, `--orange-50/100/700`. Surfaces and text: `--color-bg`, `--color-surface`, `--color-surface-2`, `--color-surface-3`, `--color-ink`, `--color-ink-soft`, `--color-muted`, `--color-subtle`, `--color-border`, `--color-border-strong`. Interaction: `--color-primary`, `--color-primary-hover`, `--color-primary-active`, `--color-accent`, `--color-accent-hover`, `--color-focus`, `--color-focus-ring`, `--color-selected`, `--color-disabled-bg`, `--color-disabled-ink`. Semantic: `--color-success|warning|danger|info` each with `-bg`, plus `--color-neutral-bg` and `--color-neutral-ink`. Charts: `--chart-1` to `--chart-6`. Gradients: `--gradient-brand`, `--gradient-warm` (use sparingly).

Type: `--font-sans`, `--font-mono`, `--text-xs` to `--text-4xl`, `--leading-tight|snug|body`, `--tracking-tight|wide`, `--weight-regular|medium|semibold|bold`.

Space: `--space-1` to `--space-20` (4 px base, not every step exists; see tokens.css). Radius: `--radius-xs|sm|lg|pill` and `--radius`. Elevation: `--shadow-0|1|2|3|focus-lift`.

Motion: durations `--dur-instant` (80 ms), `--dur-fast` (150 ms), `--dur` (240 ms), `--dur-slow` (420 ms), `--dur-stagger` (45 ms). Easings `--ease-out`, `--ease-in`, `--ease-in-out`, `--ease-spring`. Distance `--motion-distance`.

Layering: `--z-sticky` 20, `--z-dropdown` 30, `--z-drawer` 40, `--z-modal` 60, `--z-tooltip` 70, `--z-toast` 80.

Widths: `--content-max` 1240 px, `--content-narrow` 760 px, `--prose-max` 68ch, `--sidebar-w` 256 px, `--topbar-h` 64 px, `--touch-min` 44 px, `--control-h` 42 px (sm 34, lg 50).

Dark theme: `<html data-theme="dark">` redefines the same tokens. The toggle is any element with `data-theme-toggle`, and the choice is stored under `localStorage["e2m-theme"]`.

### 7.2 Layout and page classes
`.container`, `.container-narrow`, `.stack`, `.stack-lg`, `.cluster`, `.cluster-between`, `.split`, `.split-wide-left`, `.grid`, `.grid-2|3|4`, `.section`, `.section-tight`, `.section-head`, `.page-head`, `.toolbar`, `.toolbar-group`, `.page-hero`, `.legal`, `.legal-meta`, `.prose`, `.legal-layout`, `.legal-toc`, `.app-shell`, `.app-sidebar`, `.app-nav`, `.app-nav-label`, `.app-topbar`, `.topbar-title`, `.topbar-page-title`, `.breadcrumbs`, `.topbar-actions`, `.search-entry`, `.app-content`, `.app-status-bar`, `.workspace-chip`.

### 7.3 Components
- **Buttons:** `.btn` plus one variant: `.btn-accent` (teal), `.btn-coral`, `.btn-ghost`, `.btn-soft`, `.btn-danger`, `.btn-solid-danger`, `.btn-text`. Sizes: `.btn-sm`, `.btn-lg`. Modifiers: `.btn-block`, `.btn-icon`. Labels never wrap (`white-space: nowrap`). Default is navy.
- **Icon buttons:** `.icon-btn`, with `.icon`, `.icon-sm`, `.icon-lg` inside. Every icon-only button needs `aria-label`.
- **Fields:** `.field`, `.field-row` (two columns), `.input-group` (for an icon button beside an input), `.field-error`, `.hint`, `.strength` (with `data-level` 0–4), `.check` (checkbox row), `.choice-group` and `.choice` (radio cards), `.upload-zone`, `.upload-progress`. Invalid inputs use `aria-invalid="true"`.
- **Alerts:** `.alert` (hidden until `data-visible="true"` or `.is-visible`), plus `.alert-ok`, `.alert-info`, `.alert-warn`.
- **Badges:** `.badge`, plus `.badge-success|warning|danger|info|orange`, or `.badge-plain` (no dot). Task status: `data-status="draft|in_progress|submitted_for_review|done|overdue"`. Priority: `data-priority="urgent|high|normal|low"`. Role: `.badge-role`.
- **Avatars:** `.avatar` with `.avatar-sm`, `.avatar-lg`, `.avatar-xl`; `.avatar-stack`.
- **Cards:** `.card` (use sparingly), `.card-flat`, `.card-interactive`, `.card-accent-teal|coral|yellow|orange|navy`. Panels: `.panel`, `.panel-head`, `.panel-body`. Stats: `.stat`, `.stat-value`, `.stat-label`, `.stat-delta`.
- **Progress:** `.progress` with `data-value` (0–100 or 0–1) and optional `data-tone="warn|danger|navy"`. `.progress-lg`. `.progress-label`.
- **Tables and lists:** `.table-wrap` (the only element that scrolls horizontally), `.table`, `.table td.num`, `tr[aria-selected="true"]`. `.list`, `.list-item` with `.title`, `.meta`, `.grow`, `.is-unread`.
- **Timeline:** `.timeline`, `.timeline-item`, `time`.
- **Tabs:** `[role="tablist"]` containing `[role="tab"]` with `aria-controls` and `data-value`, and panels with matching ids. `.tab-indicator` is created automatically. Keyboard: arrows, Home and End.
- **Segmented control:** `.segmented` with buttons that carry `aria-pressed` or `aria-selected`.
- **Menus:** trigger `[data-menu-trigger]` with `aria-controls`, and a `.menu` with `[role="menuitem"]` children (`.menu-item`, `.menu-sep`, `.menu-head`, `.danger`).
- **Accordions:** trigger `[data-accordion-trigger]` with `aria-controls`, and a panel (`.accordion-panel`) with the same id. Use `.chev` inside the trigger for the rotating indicator.
- **Tooltips:** any element with `data-tooltip="text"`. Text only, never HTML.
- **States:** `.state` with `.state-icon`, `h3`, `p` and `.state-actions`. `.state-error` for errors. `.skeleton` with `.skeleton-line|title|block|circle`.
- **Code and IDs:** `.code` or `<code>`, `.code-box` for invitation codes (slashed zero is on).
- **Feature layouts (marketing):** `.hero`, `.hero-cta`, `.hero-visual`, `.mock` (with `.mock-bar|body|side|main|head|task|review|actions`), `.steps` and `.step`, `.feature-list`, `.feature-row` (`.is-reversed`), `.check-list`, `.cta-band`, `.auth-page`, `.auth-aside`, `.auth-main`, `.auth-card`, `.auth-form`, `.auth-foot`, `.auth-state`, `.auth-icon`, `.photo-field`, `.photo-slot`.
- **Overlays:** `.toast-root`, `.toast`, `.toast-ok|error|warn|info`, `.overlay-root`, `.modal`, `.modal-head`, `.modal-body`, `.modal-foot`, `.drawer`, `.drawer-head|body|foot`, `.tooltip`.
- **Typography:** `.lead`, `.muted`, `.subtle`, `.strong`, `.text-xs|sm|lg`, `.eyebrow` (available, do not use above every heading), `.truncate`, `.tabular`, `.nowrap`, `.kv` (definition list), `.divider`, `.sr-only`.

### 7.4 Motion classes
- `.page-enter` / `.page-leave`: page-level fade and lift.
- `.reveal` (with `.is-revealed` set by IntersectionObserver) and `[data-stagger]` with `--i` on children.
- Charts: `.bar-chart .bar` (scaleY on `.is-drawn`) and `.line-chart path.draw` (set `--len` through `E2M.motion.prepareLine`).
- `.attention`: a one-shot highlight for newly inserted content.
- `.value-changed`: a short background flash for a changed table value.
- `.skeleton`: shimmer, which is disabled under reduced motion.

Reduced motion (`prefers-reduced-motion: reduce`) shortens every animation and transition to 1 ms, removes transforms from reveals, and makes charts and progress show their final state immediately. Spinners keep spinning because they show that work is in progress.

---

## 8. Requirements for Part 3

- Get the current user only through `E2M.auth.requireSession()`, `E2M.auth.loadMe()` or `E2M.mountAppShell()`. Never read a cookie, token or Supabase value in JavaScript, and never call Supabase directly from a page.
- Send requests only through `E2M.api`. Do not use raw `fetch` for API calls, because it skips the credential and CSRF header that `api.js` sets.
- Use `E2M.auth.hasPermission(key)` only for presentation. Expect and handle 403 responses from the server on every protected action.
- Real-time updates (chat, notifications, review queues) must use a same-origin channel that the server authorises. Acceptable forms are a short-lived ticket obtained from the API followed by an SSE or WebSocket connection to the same origin, or polling. Do not place Supabase keys, service keys or long-lived credentials in the browser. Part 2 provides no real-time client.
- Escape or set as text all server data (`E2M.utils.escapeHTML` or `textContent`). Never concatenate it into `innerHTML`.
- Show `E2M.ui.showSkeleton` while loading, `showEmptyState` for empty lists and `showErrorState` with a retry for failures.
- Use `E2M.ui.confirm` before destructive actions.
- Keep button labels on one line. Wrap every table in `.table-wrap`. Do not scroll the page sideways.
- Call `E2M.motion.drawChart` only after real data has been rendered.
- Pages must not add inline `<script>` or inline event-handler attributes. Feature code goes in external files.
- Feature CSS goes in its own files so it does not override the shared layers. Part 3 must not edit `public/styles/**` or `public/shared/**`. Record any needed change in Part 3's notes for Part 2's owner.

## 9. Environment, deployment origin and metadata

### 9.1 `APP_BASE_URL` (exact configuration)
- Set `APP_BASE_URL` in the server environment to the production origin, with **no path and no trailing slash**, for example `APP_BASE_URL=https://app.example.com`.
- Production must use `https`. Local development uses `http://localhost:3000`, the value in `.env.example`.
- The server reads it in `server/config.js` (`appConfig().origin`), returns it from `/api/v1/public/config` as `appOrigin`, uses it for the cookie `secure` flag, and uses it in the CSRF origin check.
- Use the same value for the static-page substitution in section 9.2, so the two cannot drift.

### 9.2 Deployment placeholder substitution
Every absolute URL in the static pages uses the token `__APP_ORIGIN__`. Replace it at deployment with the value of `APP_BASE_URL`:
```
ORIGIN="$APP_BASE_URL"
grep -rl "__APP_ORIGIN__" public | xargs sed -i "s#__APP_ORIGIN__#${ORIGIN}#g"
```
Run this on a build copy, not on the source tree. Confirm with `grep -rl "__APP_ORIGIN__" public` that no occurrences remain. A page left unsubstituted has broken canonical and social-share URLs.

### 9.3 Open Graph and Twitter
- Image: `/assets/og-image-1200x630.png`, 1200 x 630. Declared with `og:image:width` 1200 and `og:image:height` 630. Twitter card: `summary_large_image`.
- The image uses the official emblem, cropped above the wordmark and unaltered, on a white tile over the brand navy, with the product name and tagline set in Inter.

### 9.4 Brand issues in the official logo (decision for the brand owner)
- **The wordmark is misspelled.** The logo file reads "Employe 2 manger". The product name is "Employee 2 Manager". Part 2 does not alter the artwork. The Open Graph image uses the emblem only. The site header and footer display the official file as supplied, so they show the misspelling. Supply a corrected logo file before launch.
- **Black corners.** The file has no transparency, so its corners are black. CSS clips `.brand-mark` to a circle, which hides them without editing the file. Any use outside this CSS must apply the same clip.

### 9.5 Robots and indexing
Public marketing and legal pages are `index,follow`. Login, signup, forgot-password, reset-password and onboarding are `noindex,nofollow`. Authenticated pages (Part 3) must also be `noindex,nofollow`.

### 9.6 Legal pages are templates
Every legal page starts with a visible warning: "Template, not legal advice. This page is template text for product review and must be reviewed by qualified legal counsel before it is published." Bracketed placeholders (for example `[legal contact email]`) must be completed. No certification, guarantee, regulatory approval or legal opinion is claimed. The security page states that no third-party certification is held.

## 10. Accessibility and responsiveness

- Semantic landmarks (`header`, `nav`, `main`, `footer`, `aside`), a skip link, and one `h1` per page.
- Visible focus ring (`:focus-visible`) on all interactive elements, using the teal focus colour.
- Forms use visible labels. Errors are linked with `aria-describedby` and `aria-invalid`. Status and error messages use `role="status"` or `role="alert"`.
- Modals and drawers trap focus, close on Escape, and restore focus. Menus support arrow keys and Escape. Tabs support arrow keys, Home and End.
- Colour is never the only signal. Badges carry text labels.
- Touch targets are at least 44 px on touch-sized controls. The `.btn` default is 42 px, which is acceptable for dense desktop toolbars. Use `.btn-lg` on mobile-first forms.
- Breakpoints: 1180 px, 1100 px, 900 px (sidebar becomes a drawer), 600 px (single-column forms and full-width buttons). `100svh` and `100dvh` are used for full-height mobile layouts, and `env(safe-area-inset-*)` is applied to fixed edges.
- Slashed zero is enabled on invitation codes and code-like identifiers.
- Dark theme tokens are defined. Dark theme has not been reviewed screen by screen.

---

## 11. Remaining integration dependencies and gaps

### 11.1 Content-Security-Policy
- **Part 2 requires no CSP change.** The current policy (`default-src 'self'`, `script-src 'self'`, `connect-src 'self'`, `img-src 'self' data: blob:` plus the Supabase origin, `object-src 'none'`, `frame-ancestors 'none'`) is compatible with every shared file.
- Do not add external script, style or connect hosts. In particular, do not add `cdn.jsdelivr.net`, and do not add the Supabase origin to `connect-src` for the browser, because the browser never calls Supabase.
- Do not add `'unsafe-inline'` to `script-src`. The shared frontend has no inline script. `style-src 'unsafe-inline'` remains only because the pages use inline `style` attributes.
- The Supabase origin in `img-src` is needed only while avatars load directly from storage. Remove it once photos are served through `/api/v1`.

### 11.2 Part 1 actions (required for the frontend to function)
1. Mount `/api/v1` with the endpoints in section 6. Keep `/api/*` as it is.
2. Point the email-confirmation and password-recovery links at the server callbacks in section 6.3. Keep the browser-side recovery-session route off the v1 surface.
3. Widen the refresh cookie path so it covers `/api/v1/auth` (section 6.3).
4. Publish the canonical permission catalog at `GET /api/v1/permissions/catalog`, and return `permissions` as an array of catalog keys from `/api/v1/auth/me`.
5. Return `avatarUrl` as a same-origin or short-lived signed path.
6. Persist or drop `website`, `industry` and `companySize`.
7. Keep the password rule (10 to 72 characters, a letter and a number) and the invite format (`E2M-XXXX-XXXX-XXXX`), which match the existing server.

### 11.3 Decisions in force
- Cookie-based sessions only. Tokens never reach JavaScript. The browser Supabase client has been removed.
- Sign-up is a single server request, matching the existing route, rather than a client-side Supabase account followed by a separate onboarding call.
- The onboarding page is kept for signed-in users with no membership.

### 11.4 Known gaps
- Nothing has been run in a browser or against a live server. The first integrated run should cover: sign-in; sign-up for both account types with a photo; email confirmation; password reset; onboarding for a user without a workspace; sign-out; the shell at 390 px; the mobile drawer; modal focus; reduced motion; and no sideways page scroll.
- Dark theme tokens are defined but have not been reviewed screen by screen.
- The official logo wordmark is misspelled (section 9.4).
- Legal text is template content (section 9.6).
- Old project files from the upload (`public/dashboard.html`, `public/css/`, `public/js/`, `public/legal.html`, `public/reset.html` and others) are not part of Part 2. Part 3 replaces the authenticated pages, after which the old `css/` and `js/` folders can be removed.

### 11.5 Security note on the uploaded project
The upload includes a `.env` file with Supabase and Gemini values. It was **not** copied into this deliverable. Treat those values as exposed: rotate the Supabase service-role key and the Gemini key, and keep `.env` out of version control.
