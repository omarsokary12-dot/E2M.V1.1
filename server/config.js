// Environment configuration. Secret values are returned only to server-side callers and never in diagnostics.
'use strict';
const env = (name) => (process.env[name] || '').trim();
const isSet = (name) => env(name) !== '';
const isProduction = () => env('NODE_ENV').toLowerCase() === 'production';

function validateSupabaseUrl(raw, production = isProduction()) {
  if (!raw) return { ok: false, reason: 'missing' };
  let u;
  try { u = new URL(raw); } catch { return { ok: false, reason: 'not_a_url' }; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:' && !production)) return { ok: false, reason: production ? 'production_requires_https' : 'must_be_https_or_localhost_http' };
  if (u.username || u.password || u.search || u.hash) return { ok: false, reason: 'unexpected_parts' };
  if (u.pathname !== '/' && u.pathname !== '') return { ok: false, reason: 'path_not_allowed' };
  return { ok: true, origin: u.origin };
}

function validateAppBaseUrl(raw, production = isProduction()) {
  if (!raw) return production ? { ok: false, reason: 'missing' } : { ok: true, origin: 'http://localhost:3000', secure: false, defaulted: true };
  let u;
  try { u = new URL(raw); } catch { return { ok: false, reason: 'not_a_url' }; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (production && u.protocol !== 'https:') return { ok: false, reason: 'production_requires_https' };
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:' && !production)) return { ok: false, reason: 'must_be_https_or_localhost_http' };
  if (u.username || u.password || u.search || u.hash) return { ok: false, reason: 'unexpected_parts' };
  if (u.pathname !== '/' && u.pathname !== '') return { ok: false, reason: 'path_not_allowed' };
  return { ok: true, origin: u.origin, secure: u.protocol === 'https:', defaulted: false };
}

function parseTrustProxy(raw = env('E2M_TRUST_PROXY')) {
  if (!raw) return false;
  const value = raw.trim();
  if (/^(true|\*|yes)$/i.test(value)) throw new Error('E2M_TRUST_PROXY must not trust every proxy. Use a hop count or explicit proxy IP/CIDR list.');
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error('E2M_TRUST_PROXY must be between 1 and 5 when using a hop count.');
    return n;
  }
  const entries = value.split(',').map((s) => s.trim()).filter(Boolean);
  const valid = entries.length > 0 && entries.every((s) => /^[0-9a-fA-F:.]+(?:\/\d{1,3})?$/.test(s));
  if (!valid) throw new Error('E2M_TRUST_PROXY must contain only explicit IP addresses or CIDR ranges.');
  return entries;
}

function supabaseConfig() {
  const v = validateSupabaseUrl(env('SUPABASE_URL'));
  const anon = env('SUPABASE_ANON_KEY') || env('SUPABASE_PUBLISHABLE_KEY');
  return {
    url: v.ok ? v.origin : null,
    urlValid: v.ok,
    urlReason: v.ok ? null : v.reason,
    anonKey: anon,
    serviceKey: env('SUPABASE_SERVICE_ROLE_KEY'),
    configured: v.ok && anon !== '',
  };
}

function platformAdminConfig() {
  return { userId: env('E2M_ADMIN_USER_ID') };
}

function geminiConfig() {
  return { configured: isSet('GEMINI_API_KEY') && isSet('GEMINI_MODEL'), key: env('GEMINI_API_KEY'), model: env('GEMINI_MODEL') };
}

function appConfig() {
  const v = validateAppBaseUrl(env('APP_BASE_URL'));
  if (!v.ok) throw new Error(`Invalid APP_BASE_URL configuration (${v.reason}). Production requires one canonical HTTPS origin.`);
  return { origin: v.origin, secure: v.secure };
}

function validateStartupConfig() {
  appConfig();
  if (isProduction()) {
    const sb = supabaseConfig();
    if (!sb.urlValid || !sb.anonKey || !sb.serviceKey) throw new Error('Production requires a valid HTTPS SUPABASE_URL, SUPABASE_ANON_KEY, and server-only SUPABASE_SERVICE_ROLE_KEY.');
    if (isSet('E2M_RATE_LIMIT_SCALE')) throw new Error('E2M_RATE_LIMIT_SCALE is test-only and is not accepted in production.');
    if (env('E2M_RATE_LIMIT_MODE') !== 'single-instance' || env('E2M_SINGLE_INSTANCE_ACK') !== 'true') {
      throw new Error('This build uses an in-memory per-process rate limiter. Production startup requires E2M_RATE_LIMIT_MODE=single-instance and E2M_SINGLE_INSTANCE_ACK=true, and must run as one Node instance. A shared rate-limit backend is not configured.');
    }
  }
  parseTrustProxy();
  return true;
}

function diagnostics() {
  const s = supabaseConfig();
  const g = geminiConfig();
  const a = appConfig();
  return {
    status: 'ok', service: 'employee-2-manager', time: new Date().toISOString(),
    supabase: { configured: s.configured, urlValid: s.urlValid, urlProblem: s.urlReason, anonKeySet: s.anonKey !== '', serviceKeySet: s.serviceKey !== '' },
    gemini: { configured: g.configured, modelSet: g.model !== '', keySet: g.key !== '' },
    app: { origin: a.origin, secureCookies: a.secure },
  };
}

module.exports = { env, isSet, validateSupabaseUrl, validateAppBaseUrl, parseTrustProxy, supabaseConfig, platformAdminConfig, geminiConfig, appConfig, validateStartupConfig, diagnostics };
