// Fixed-window in-memory limiter. This is per-process, not distributed. Production startup requires explicit
// single-instance acknowledgement until a shared Redis/Postgres store is configured.
'use strict';
const nodeEnv = (process.env.NODE_ENV || '').trim().toLowerCase();
const rawScale = process.env.E2M_RATE_LIMIT_SCALE;
if (rawScale && nodeEnv !== 'test') throw new Error('E2M_RATE_LIMIT_SCALE is accepted only when NODE_ENV=test.');
const parsedScale = rawScale === undefined || rawScale === '' ? 1 : Number(rawScale);
if (!Number.isFinite(parsedScale) || parsedScale <= 0 || parsedScale > 100) throw new Error('E2M_RATE_LIMIT_SCALE must be a positive finite number no greater than 100.');
const SCALE = parsedScale;

function createLimiter({ name, windowMs, max: baseMax }) {
  if (!name || !Number.isFinite(windowMs) || windowMs <= 0 || !Number.isFinite(baseMax) || baseMax < 1) throw new TypeError('Invalid rate limiter configuration.');
  const max = Math.max(1, Math.ceil(baseMax * SCALE));
  const hits = new Map();
  return {
    check(key) {
      const now = Date.now();
      const k = `${name}:${String(key || 'unknown').slice(0, 256)}`;
      let e = hits.get(k);
      if (!e || now - e.start >= windowMs) { e = { start: now, count: 0 }; hits.set(k, e); }
      e.count += 1;
      if (hits.size > 20000) {
        for (const [kk, v] of hits) if (now - v.start >= windowMs) hits.delete(kk);
        while (hits.size > 25000) hits.delete(hits.keys().next().value);
      }
      if (e.count <= max) return { ok: true };
      return { ok: false, retryAfter: Math.max(1, Math.ceil((windowMs - (now - e.start)) / 1000)) };
    },
  };
}

function limitMiddleware(limiter, keyFn) {
  return (req, res, next) => {
    const r = limiter.check(keyFn(req));
    if (!r.ok) {
      res.set('Retry-After', String(r.retryAfter));
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    next();
  };
}

// trust proxy is disabled by default in Express. Only explicitly configured trusted proxy hops/IPs affect req.ip.
const ip = (req) => (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 128);
const LIMITS = {
  login: createLimiter({ name: 'login', windowMs: 15 * 60 * 1000, max: 10 }),
  signup: createLimiter({ name: 'signup', windowMs: 60 * 60 * 1000, max: 5 }),
  inviteCheck: createLimiter({ name: 'invite', windowMs: 60 * 1000, max: 20 }),
  reset: createLimiter({ name: 'reset', windowMs: 60 * 60 * 1000, max: 5 }),
  message: createLimiter({ name: 'message', windowMs: 60 * 1000, max: 60 }),
  upload: createLimiter({ name: 'upload', windowMs: 60 * 60 * 1000, max: 10 }),
  aiMinute: createLimiter({ name: 'ai-min', windowMs: 60 * 1000, max: 12 }),
  aiDay: createLimiter({ name: 'ai-day', windowMs: 24 * 60 * 60 * 1000, max: 200 }),
  general: createLimiter({ name: 'api', windowMs: 60 * 1000, max: 240 }),
};

module.exports = { createLimiter, limitMiddleware, ip, LIMITS, SCALE };
