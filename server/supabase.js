// Minimal Supabase REST client (Auth, PostgREST, RPC, Storage). Uses Node 18+ fetch; no SDK.
// Calls made with a user's token are subject to Row Level Security. Only the server holds the keys.
const { supabaseConfig } = require('./config');

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; this.expose = true; }
}

// Database / PostgREST error. The message is an internal code such as "forbidden", never shown raw.
class DbError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.dbCode = code; this.dbMessage = message; }
}

async function call(pathname, { method = 'GET', token, body, prefer, service = false, raw = false, headers: extra = {} } = {}) {
  const cfg = supabaseConfig();
  if (!cfg.configured) throw new ApiError(503, 'Supabase is not configured yet. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env, then restart.');
  const key = service ? cfg.serviceKey : cfg.anonKey;
  if (service && !key) throw new ApiError(503, 'This action needs SUPABASE_SERVICE_ROLE_KEY on the server.');
  const headers = { apikey: key, Authorization: `Bearer ${token || key}`, ...extra };
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  let res;
  try {
    res = await fetch(cfg.url + pathname, {
      method, headers,
      body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError(502, 'Could not reach Supabase. Check SUPABASE_URL and your internet connection.');
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const code = data && typeof data === 'object' ? (data.code || data.error_code || '') : '';
    const msg = data && typeof data === 'object' ? (data.message || data.msg || data.error_description || data.error || '') : '';
    if (res.status >= 500) throw new DbError(502, code, msg || 'upstream');
    throw new DbError(res.status, String(code), String(msg));
  }
  return data;
}


const SERVICE_COUNT_TABLES = new Set(['profiles', 'workspaces', 'workspace_members', 'tasks', 'messages', 'notifications', 'audit_logs']);

// Platform-admin dashboard helper. Fixed table allowlist + one-row range + count header only.
async function countService(table) {
  if (!SERVICE_COUNT_TABLES.has(table)) throw new Error('Unsupported service count table.');
  const cfg = supabaseConfig();
  if (!cfg.configured) throw new ApiError(503, 'Supabase is not configured.');
  if (!cfg.serviceKey) throw new ApiError(503, 'Server service credentials are not configured.');
  let res;
  try {
    res = await fetch(`${cfg.url}/rest/v1/${table}?select=id`, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        Prefer: 'count=exact',
        Range: '0-0',
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new ApiError(502, 'Could not reach the database service.');
  }
  const responseText = await res.text();
  if (!res.ok) {
    let data = null;
    try { data = responseText ? JSON.parse(responseText) : null; } catch { data = null; }
    const code = data && typeof data === 'object' ? (data.code || data.error_code || '') : '';
    const message = data && typeof data === 'object' ? (data.message || data.msg || '') : '';
    throw new DbError(res.status >= 500 ? 502 : res.status, String(code), String(message));
  }
  const range = res.headers.get('content-range') || '';
  const match = range.match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

const auth = {
  user: (token) => call('/auth/v1/user', { token }),
  signup: (body) => call('/auth/v1/signup', { method: 'POST', body }),
  login: (email, password) => call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }),
  refresh: (refreshToken) => call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }),
  logout: (token) => call('/auth/v1/logout', { method: 'POST', token }),
  recover: (email, redirectTo) => call(`/auth/v1/recover${redirectTo ? '?redirect_to=' + encodeURIComponent(redirectTo) : ''}`, { method: 'POST', body: { email } }),
  updatePassword: (token, password) => call('/auth/v1/user', { method: 'PUT', token, body: { password } }),
};

// PostgREST table access. path example: "tasks?select=*&order=created_at.desc"
const rest = {
  get: (token, path) => call(`/rest/v1/${path}`, { token }),
  insert: (token, table, rows, select = '*') => call(`/rest/v1/${table}?select=${select}`, { method: 'POST', token, body: rows, prefer: 'return=representation' }),
  update: (token, path, body) => call(`/rest/v1/${path}`, { method: 'PATCH', token, body, prefer: 'return=representation' }),
  remove: (token, path) => call(`/rest/v1/${path}`, { method: 'DELETE', token, prefer: 'return=representation' }),
  rpc: (token, fn, args = {}) => call(`/rest/v1/rpc/${fn}`, { method: 'POST', token, body: args }),
  rpcAnon: (fn, args = {}) => call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args }),
  // Use only for server-owned operations whose PostgreSQL RPC EXECUTE grant is service_role-only.
  rpcService: (fn, args = {}) => call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args, service: true }),
};

const storage = {
  upload: (token, bucket, path, bytes, contentType, service = false) => call(`/storage/v1/object/${bucket}/${path}`, {
    method: 'POST', token, body: bytes, raw: true, service, headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
  }),
  signedUrl: (token, bucket, path, expiresIn = 300) => call(`/storage/v1/object/sign/${bucket}/${path}`, { method: 'POST', token, body: { expiresIn } })
    .then((r) => (r.signedURL ? `${supabaseConfig().url}/storage/v1${r.signedURL}` : null)),
  remove: (token, bucket, paths, service = false) => call(`/storage/v1/object/${bucket}`, { method: 'DELETE', token, body: { prefixes: paths }, service }),
};

module.exports = { ApiError, DbError, auth, rest, storage, call, countService };
