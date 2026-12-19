// Security headers, request IDs, strict same-origin checks and safe request logs.
'use strict';
const crypto = require('crypto');
const { appConfig, supabaseConfig } = require('../config');

function securityHeaders(req, res, next) {
  const app = appConfig();
  const sb = supabaseConfig().url || '';
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: ${sb}`, "font-src 'self' data:", "connect-src 'self'",
      "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  if (app.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  res.set('X-Request-Id', req.requestId);
  next();
}

function originFromReferer(value) {
  if (!value || value === 'null') return null;
  try { return new URL(value).origin; } catch { return null; }
}

function csrfGuard(req, res, next) {
  if (!req.path.startsWith('/api') || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-e2m-request') !== '1') return res.status(403).json({ error: 'Request blocked. Refresh the page and try again.' });
  const originHeader = req.get('origin');
  let origin;
  if (originHeader !== undefined) {
    if (!originHeader || originHeader === 'null') return res.status(403).json({ error: 'Request blocked from another site.' });
    try { origin = new URL(originHeader).origin; } catch { return res.status(403).json({ error: 'Request blocked from another site.' }); }
  } else {
    origin = originFromReferer(req.get('referer'));
  }
  if (!origin || origin !== appConfig().origin) return res.status(403).json({ error: 'Request blocked from another site.' });
  next();
}

function apiNoStore(req, res, next) {
  if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
  next();
}

function safeLogPath(pathname) {
  return String(pathname || '/')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/ig, ':id')
    .replace(/\b[a-z0-9_-]{32,}\b/ig, ':redacted')
    .slice(0, 180);
}

function requestLog(req, res, next) {
  const started = Date.now();
  res.on('finish', () => {
    if (process.env.E2M_QUIET !== '1') {
      console.log(JSON.stringify({ requestId: req.requestId, method: req.method, path: safeLogPath(req.path), status: res.statusCode, durationMs: Date.now() - started }));
    }
  });
  next();
}

module.exports = { securityHeaders, requestId, csrfGuard, apiNoStore, requestLog, safeLogPath, originFromReferer };
