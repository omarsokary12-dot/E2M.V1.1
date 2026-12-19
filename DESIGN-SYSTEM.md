# E2M Design System

## Brand palette (canonical)

| Token | Value | Use |
|---|---|---|
| `--navy` | `#2B2D5D` | Primary: sidebar, primary buttons, headings |
| `--coral` | `#EF5B5B` | Alerts, overdue, urgent priority, sign-up accents |
| `--teal` | `#20B2A7` | Success, focus ring, active navigation highlights, charts |
| `--yellow` | `#F6B82F` | In progress, warnings, highlights |
| `--orange` | `#F47C5A` | Review and secondary chart colour |
| `--bg` | `#F3F6FF` | Page background |

Light tints (`--teal-50`, `--coral-50`, `--yellow-50`, `--orange-50`, `--navy-50`) are derived from these colours for badges, highlights and selected states. Text colours are tested for readable contrast on white. Dark theme overrides the same tokens (`[data-theme="dark"]`).

Defined in `public/css/tokens.css`. The logo at `public/assets/e2m-logo.png` is used unmodified.

## Type, space, radius, shadow, motion

- Font: system UI stack (Segoe UI Variable on Windows). Arabic fallback included. Scale: 0.875 / 1 / 1.125 / 1.375 / 1.75 / 2.25 rem.
- Spacing: 4 px base (`--space-1` to `--space-10`).
- Radius: 8 / 14 / 20 px and pill.
- Shadows: three levels, tinted with navy.
- Motion tokens: `--dur-fast` 150 ms, `--dur` 260 ms, `--dur-slow` 480 ms. Easing: `--ease-out`, `--ease-spring`.
- Preserved from the original site: fade-up, reveal on scroll, float, pop, and the animated navigation.
- Added: staggered reveal, toast, modal and menu transitions, skeleton loaders, count-up on real data, the View Transitions API with a plain fallback, and animated chart entrances after data arrives.
- Reduced motion: `prefers-reduced-motion: reduce` removes all animation and transitions.

## Components

Buttons (`.btn`, `-teal`, `-coral`, `-ghost`, `-soft`, `-danger`, `-sm`, loading state), form fields (`.field`, `.hint`, invalid state), alerts (error, ok, info), cards and stat cards (accent colours), badges (status, priority, role), avatars (photo or initials), progress bars, tables, lists, tabs with an animated indicator, modal dialogs with focus trap and Escape, toasts, dropdown menus, the app shell (sidebar, topbar, mobile drawer and tab bar), the Gemini assistant panel (floating on desktop, full-height sheet on mobile), empty states with an illustration, and code boxes.

## Responsive rules

- Breakpoints: 1100 px (two-column grids collapse), 900 px (sidebar becomes a drawer, bottom tab bar appears, grids stack).
- Touch targets are at least 44 px.
- Tables scroll horizontally inside their own container. The page never scrolls sideways.
- Logical CSS properties (`inset-inline-start`, `margin-inline`) keep right-to-left layouts correct when a right-to-left language is added.

## Accessibility

- Visible focus ring on every interactive element.
- Labelled form fields. Live regions for status and chat messages.
- Modals trap focus and close with Escape. The drawer closes with Escape.
- Icons are decorative; every icon-only button has an accessible name.
- Status is never conveyed by colour alone: badges carry text labels.

## Known gaps

- Arabic: the navigation, topbar and sidebar are translated and the layout is right-to-left. Page content is still English.
- Dark theme: implemented for tokens; not yet reviewed screen by screen.
- Mobile: checked for sideways overflow and page errors on the key pages at 390 px. Not visually reviewed screen by screen.
