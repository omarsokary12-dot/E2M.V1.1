// Server-managed HttpOnly sessions. Never expose access or refresh tokens to browser JavaScript.
'use strict';
const crypto = require('crypto');
const { auth, ApiError, DbError } = require('./supabase');
const { appConfig } = require('./config');

const AT = 'e2m_at';
const RT = 'e2m_rt';
const MAX_COOKIE_HEADER = 8192;
const MAX_TOKEN_LENGTH = 8192;
const REFRESH_REUSE_MS = 8000;
// Persistent sign-in: a refresh cookie survives browser restarts for up to 30 days.
// Supabase Auth session limits still apply; logout or server-side revocation ends it sooner.
const REFRESH_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const refreshFlights = new Map(); // key is a one-way token digest; raw refresh tokens are never map keys/logged.

function parseCookies(header = '') {
  if (header == null || header === '') return Object.create(null);
  if (typeof header !== 'string' || Buffer.byteLength(header, 'utf8') > MAX_COOKIE_HEADER) {
    throw new ApiError(400, 'Invalid session cookies. Please sign in again.');
  }
  const out = Object.create(null);
  const seenAuth = new Set();
  for (const rawPart of header.split(';')) {
    const part = rawPart.trim();
    if (!part) continue;
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (name !== AT && name !== RT) continue;
    if (seenAuth.has(name)) throw new ApiError(400, 'Conflicting session cookies. Please sign in again.');
    seenAuth.add(name);
    const rawValue = part.slice(i + 1).trim();
    if (!rawValue || rawValue.length > MAX_TOKEN_LENGTH) throw new ApiError(400, 'Invalid session cookies. Please sign in again.');
    let value;
    try { value = decodeURIComponent(rawValue); }
    catch { throw new ApiError(400, 'Invalid session cookies. Please sign in again.'); }
    if (!value || /[\u0000-\u001f\u007f]/.test(value)) throw new ApiError(400, 'Invalid session cookies. Please sign in again.');
    out[name] = value;
  }
  return out;
}

function baseOpts(extra = {}) {
  return { httpOnly: true, sameSite: 'strict', path: '/', secure: appConfig().secure, ...extra };
}

function setSessionCookies(res, session) {
  if (!session || typeof session.access_token !== 'string' || !session.access_token) {
    throw new ApiError(502, 'The authentication service returned an invalid session.');
  }
  res.cookie(AT, session.access_token, baseOpts({ maxAge: Math.max(1, Number(session.expires_in) || 3600) * 1000 }));
  if (typeof session.refresh_token === 'string' && session.refresh_token) {
    res.cookie(RT, session.refresh_token, baseOpts({ path: '/api', maxAge: REFRESH_COOKIE_MAX_AGE_MS }));
  } else {
    res.clearCookie(RT, baseOpts({ path: '/api' }));
  }
}

function clearSessionCookies(res) {
  res.clearCookie(AT, baseOpts({ path: '/' }));
  res.clearCookie(RT, baseOpts({ path: '/api' }));
}

function refreshOnce(token) {
  const digest = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  const now = Date.now();
  const existing = refreshFlights.get(digest);
  if (existing && existing.expiresAt > now) return existing.promise;
  const entry = { expiresAt: now + REFRESH_REUSE_MS, promise: auth.refresh(token) };
  refreshFlights.set(digest, entry);
  // Keep the completed result briefly so overlapping requests carrying the old cookie share the rotation.
  entry.promise.finally(() => {
    const timer = setTimeout(() => { if (refreshFlights.get(digest) === entry) refreshFlights.delete(digest); }, REFRESH_REUSE_MS);
    if (typeof timer.unref === 'function') timer.unref();
  }).catch(() => {
    refreshFlights.delete(digest);
  });
  if (refreshFlights.size > 1000) {
    for (const [key, value] of refreshFlights) if (value.expiresAt <= now) refreshFlights.delete(key);
  }
  return entry.promise;
}

// Do not expose a bare async Express 4 middleware: every rejection is forwarded to next(err).
function requireSession(req, res, next) {
  let cookies;
  try { cookies = parseCookies(req.get('cookie') || ''); }
  catch (err) { clearSessionCookies(res); return next(err); }

  (async () => {
    const at = cookies[AT];
    const rt = cookies[RT];
    if (!at && !rt) throw new ApiError(401, 'Sign in required.');

    if (at) {
      try {
        const user = await auth.user(at);
        req.session = { token: at, user: { id: user.id, email: user.email } };
        return;
      } catch (err) {
        if (!(err instanceof DbError) || err.status !== 401) throw err;
      }
    }

    if (!rt) throw new ApiError(401, 'Your session has expired. Please sign in again.');
    try {
      const session = await refreshOnce(rt);
      if (!session || !session.user || !session.user.id) throw new Error('invalid_refresh_response');
      setSessionCookies(res, session);
      req.session = { token: session.access_token, user: { id: session.user.id, email: session.user.email } };
    } catch {
      clearSessionCookies(res);
      throw new ApiError(401, 'Your session has expired. Please sign in again.');
    }
  })().then(() => next()).catch((err) => next(err));
}

module.exports = { AT, RT, REFRESH_COOKIE_MAX_AGE_MS, parseCookies, setSessionCookies, clearSessionCookies, requireSession, refreshOnce, refreshFlights };
