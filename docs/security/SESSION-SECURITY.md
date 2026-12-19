# Session and Cookie Security

## Session model

E2M keeps Supabase access and refresh tokens in server-managed HttpOnly cookies. Browser JavaScript does not receive the raw token values.

## Changes in this build

- Authentication cookie parsing is bounded to 8 KiB and rejects malformed URI encoding, malformed UTF-8, duplicate auth-cookie names, empty tokens, overlong tokens and control characters.
- The Express 4 middleware wraps the full async path and forwards rejected promises to `next(err)`.
- Access cookie path is `/`; refresh cookie path is `/api`, covering both legacy `/api/*` and versioned `/api/v1/*` routes.
- Cookie clearing uses matching path attributes.
- Both cookies are HttpOnly and SameSite Strict; Secure follows the validated canonical HTTPS origin.
- Multiple requests presenting the same old refresh token share one refresh operation for a short overlap window. The in-memory key is a SHA-256 digest, not the raw token.
- Failed refresh returns a generic 401 and clears both cookies.

## Configuration

Production requires an explicit canonical HTTPS `APP_BASE_URL`, a valid HTTPS `SUPABASE_URL`, the public Supabase key and a server-only service-role key. Local development may use localhost HTTP.

## Verification status

Malformed-cookie handling, path attributes, HttpOnly flags, refresh coalescing, config validation and CSRF logic passed deterministic Node unit checks. Actual browser cookie renewal against Supabase, secure cookie transport behind a real trusted proxy, concurrent Supabase refresh rotation and real logout invalidation were not executed here.
