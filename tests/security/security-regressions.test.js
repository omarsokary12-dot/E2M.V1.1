// Local security regressions. These tests are deterministic and do not contact Supabase or production services.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const { parseCookies, AT, RT, setSessionCookies, clearSessionCookies, refreshOnce } = require('../../server/session');
const { ApiError, auth } = require('../../server/supabase');
const { validateAppBaseUrl, validateSupabaseUrl, parseTrustProxy } = require('../../server/config');
const { csrfGuard, safeLogPath } = require('../../server/security/headers');
const { createLimiter } = require('../../server/security/rate-limit');

function mockRes() {
  return {
    headers: [], statusCode: 200,
    cookie(name, value, options) { this.headers.push({ kind: 'set', name, value, options }); },
    clearCookie(name, options) { this.headers.push({ kind: 'clear', name, options }); },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
function mockReq({ path = '/api/tasks', method = 'POST', headers = {} } = {}) {
  return { path, method, get(name) { return headers[name.toLowerCase()] ?? headers[name] ?? undefined; } };
}

// 1. Cookie parser rejects malformed percent sequences instead of throwing URIError outside middleware handling.
test('SEC-SESSION-01 malformed percent encoding is a controlled API error', () => {
  assert.throws(() => parseCookies('e2m_at=%ZZ'), (e) => e instanceof ApiError && e.status === 400);
});
test('SEC-SESSION-02 malformed UTF-8 percent encoding is a controlled API error', () => {
  assert.throws(() => parseCookies('e2m_at=%E0%A4%A'), (e) => e instanceof ApiError && e.status === 400);
});
test('SEC-SESSION-03 duplicate access-token cookie is rejected', () => {
  assert.throws(() => parseCookies('e2m_at=one; e2m_at=two'), (e) => e instanceof ApiError && /Conflicting/.test(e.message));
});
test('SEC-SESSION-04 duplicate refresh-token cookie is rejected', () => {
  assert.throws(() => parseCookies('e2m_rt=one; e2m_rt=two'), (e) => e instanceof ApiError && e.status === 400);
});
test('SEC-SESSION-05 oversized Cookie header is rejected', () => {
  assert.throws(() => parseCookies(`e2m_at=${'a'.repeat(9000)}`), (e) => e instanceof ApiError && e.status === 400);
});
test('SEC-SESSION-06 valid auth cookies are parsed without accepting arbitrary fields', () => {
  const parsed = parseCookies('theme=dark; e2m_at=abc%2Edef; e2m_rt=refresh');
  assert.equal(parsed[AT], 'abc.def'); assert.equal(parsed[RT], 'refresh');
  assert.equal(Object.keys(parsed).length, 2);
});
test('SEC-SESSION-07 empty authentication cookies are rejected', () => {
  assert.throws(() => parseCookies('e2m_at='), (e) => e instanceof ApiError && e.status === 400);
});
test('SEC-SESSION-08 token control characters are rejected', () => {
  assert.throws(() => parseCookies('e2m_at=bad%0Avalue'), (e) => e instanceof ApiError && e.status === 400);
});
test('SEC-SESSION-09 refresh cookie covers both legacy and versioned APIs', () => {
  const res = mockRes();
  setSessionCookies(res, { access_token: 'access', refresh_token: 'refresh', expires_in: 600 });
  const refresh = res.headers.find((h) => h.name === RT && h.kind === 'set');
  assert.equal(refresh.options.path, '/api');
  assert.equal(refresh.options.httpOnly, true);
  assert.equal(refresh.options.sameSite, 'strict');
});

test('SEC-SESSION-09A refresh cookie persists across browser restarts for 30 days', () => {
  const res = mockRes();
  setSessionCookies(res, { access_token: 'access', refresh_token: 'refresh', expires_in: 600 });
  const refresh = res.headers.find((h) => h.name === RT && h.kind === 'set');
  assert.equal(refresh.options.maxAge, 30 * 24 * 60 * 60 * 1000);
});
test('SEC-SESSION-10 logout clears refresh cookie using the same /api path', () => {
  const res = mockRes(); clearSessionCookies(res);
  const refresh = res.headers.find((h) => h.name === RT && h.kind === 'clear');
  assert.equal(refresh.options.path, '/api');
  assert.equal(refresh.options.httpOnly, true);
});
test('SEC-SESSION-11 access and refresh cookies are both HttpOnly', () => {
  const res = mockRes(); setSessionCookies(res, { access_token: 'a', refresh_token: 'r' });
  assert.equal(res.headers.filter((h) => h.kind === 'set').length, 2);
  assert.ok(res.headers.filter((h) => h.kind === 'set').every((h) => h.options.httpOnly));
});
test('SEC-SESSION-12 setting a session without a refresh token clears any stale refresh cookie', () => {
  const res = mockRes(); setSessionCookies(res, { access_token: 'a' });
  assert.ok(res.headers.some((h) => h.kind === 'clear' && h.name === RT && h.options.path === '/api'));
});

test('SEC-SESSION-13 concurrent refresh calls share one upstream token rotation', async () => {
  const original = auth.refresh;
  let calls = 0;
  auth.refresh = async () => { calls += 1; await new Promise((resolve) => setTimeout(resolve, 5)); return { access_token: 'new-a', refresh_token: 'new-r', user: { id: 'user-1', email: 'test@example.test' } }; };
  try {
    const sessions = await Promise.all(Array.from({ length: 12 }, () => refreshOnce('same-old-refresh-token')));
    assert.equal(calls, 1);
    assert.ok(sessions.every((s) => s.refresh_token === 'new-r'));
  } finally { auth.refresh = original; }
});

// 2. Canonical URL / proxy validation.
test('SEC-CONFIG-01 development defaults only to localhost', () => {
  assert.deepEqual(validateAppBaseUrl('', false), { ok: true, origin: 'http://localhost:3000', secure: false, defaulted: true });
});
test('SEC-CONFIG-02 production refuses missing APP_BASE_URL', () => {
  assert.equal(validateAppBaseUrl('', true).ok, false);
});
test('SEC-CONFIG-03 production refuses HTTP origins', () => {
  assert.equal(validateAppBaseUrl('http://e2m.example', true).reason, 'production_requires_https');
});
test('SEC-CONFIG-04 production accepts canonical HTTPS origin', () => {
  assert.deepEqual(validateAppBaseUrl('https://app.example.com', true), { ok: true, origin: 'https://app.example.com', secure: true, defaulted: false });
});
test('SEC-CONFIG-05 URL credentials, path, query, and fragment are refused', () => {
  for (const url of ['https://user:pass@app.example.com', 'https://app.example.com/path', 'https://app.example.com/?x=1', 'https://app.example.com/#x']) assert.equal(validateAppBaseUrl(url, true).ok, false, url);
});
test('SEC-CONFIG-06 localhost HTTP remains available in development', () => {
  assert.equal(validateAppBaseUrl('http://localhost:3000', false).ok, true);
});
test('SEC-CONFIG-07 trust proxy does not accept a blanket true value', () => {
  assert.throws(() => parseTrustProxy('true'), /must not trust every proxy/);
});
test('SEC-CONFIG-08 trust proxy accepts explicit hop count', () => {
  assert.equal(parseTrustProxy('1'), 1);
});
test('SEC-CONFIG-09 trust proxy rejects excessive hop count', () => {
  assert.throws(() => parseTrustProxy('99'));
});
test('SEC-CONFIG-10 trust proxy accepts explicit IP list only', () => {
  assert.deepEqual(parseTrustProxy('10.0.0.1,192.168.1.0/24'), ['10.0.0.1', '192.168.1.0/24']);
});
test('SEC-CONFIG-11 trust proxy rejects hostnames and arbitrary tokens', () => {
  assert.throws(() => parseTrustProxy('proxy.example.com'));
});

test('SEC-CONFIG-12 production requires HTTPS for Supabase URLs', () => {
  assert.equal(validateSupabaseUrl('http://localhost:54321', true).ok, false);
  assert.equal(validateSupabaseUrl('https://project.supabase.co', true).ok, true);
});
test('SEC-CONFIG-13 local Supabase HTTP remains available outside production', () => {
  assert.equal(validateSupabaseUrl('http://127.0.0.1:54321', false).ok, true);
});

// 3. CSRF and log hygiene.
test('SEC-CSRF-01 valid canonical Origin and custom header are accepted', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ headers: { 'x-e2m-request': '1', origin: 'http://localhost:3000' } });
  const res = mockRes(); let called = false;
  csrfGuard(req, res, () => { called = true; });
  assert.equal(called, true);
});
test('SEC-CSRF-02 missing custom header is refused', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ headers: { origin: 'http://localhost:3000' } });
  const res = mockRes(); csrfGuard(req, res, () => assert.fail('must reject'));
  assert.equal(res.statusCode, 403);
});
test('SEC-CSRF-03 foreign Origin is refused', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ headers: { 'x-e2m-request': '1', origin: 'https://attacker.example' } });
  const res = mockRes(); csrfGuard(req, res, () => assert.fail('must reject'));
  assert.equal(res.statusCode, 403);
});
test('SEC-CSRF-04 Origin null is refused', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ headers: { 'x-e2m-request': '1', origin: 'null' } });
  const res = mockRes(); csrfGuard(req, res, () => assert.fail('must reject'));
  assert.equal(res.statusCode, 403);
});
test('SEC-CSRF-05 missing Origin and Referer is refused', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ headers: { 'x-e2m-request': '1' } });
  const res = mockRes(); csrfGuard(req, res, () => assert.fail('must reject'));
  assert.equal(res.statusCode, 403);
});
test('SEC-CSRF-06 same-origin Referer is accepted only as fallback', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ headers: { 'x-e2m-request': '1', referer: 'http://localhost:3000/tasks.html' } });
  const res = mockRes(); let called = false;
  csrfGuard(req, res, () => { called = true; });
  assert.equal(called, true);
});
test('SEC-CSRF-07 unsafe methods are protected while safe reads pass', () => {
  process.env.APP_BASE_URL = 'http://localhost:3000';
  const req = mockReq({ method: 'GET', headers: {} });
  let called = false; csrfGuard(req, mockRes(), () => { called = true; });
  assert.equal(called, true);
});
test('SEC-LOG-01 log path redacts UUIDs and long tokens', () => {
  const clean = safeLogPath('/api/tasks/123e4567-e89b-12d3-a456-426614174000/evidence/abcdefghijklmnopqrstuvwxyz0123456789');
  assert.equal(clean.includes('123e4567-e89b-12d3-a456-426614174000'), false);
  assert.equal(clean.includes('abcdefghijklmnopqrstuvwxyz0123456789'), false);
});
test('SEC-LOG-02 signup code no longer logs raw auth/database messages', () => {
  const authRoute = read('server/routes/auth.js');
  assert.doesNotMatch(authRoute, /console\.error\([^\n]*(dbMessage|err\.message)/);
});
test('SEC-LOG-03 central logger never prints err.message or raw DB payload', () => {
  const errors = read('server/errors.js');
  assert.doesNotMatch(errors, /err\.dbMessage\s*\)/);
  assert.doesNotMatch(errors, /err\s*&&\s*err\.message/);
});

// 4. Middleware and upload architecture regression checks.
test('SEC-HTTP-01 CSRF and general API limiter run before JSON body parser', () => {
  const app = read('server/app.js');
  assert.ok(app.indexOf('app.use(csrfGuard)') < app.indexOf('express.json'));
  assert.ok(app.indexOf('app.use(\'/api\', limitMiddleware(LIMITS.general, ip))') < app.indexOf('express.json'));
});
test('SEC-HTTP-02 static files ignore dotfiles', () => {
  assert.match(read('server/app.js'), /dotfiles:\s*'ignore'/);
});
test('SEC-HTTP-03 production startup validates canonical configuration', () => {
  assert.match(read('server.js'), /validateStartupConfig\(\)/);
});
test('SEC-HTTP-04 evidence JSON parser allows encoded 5 MB evidence within a bounded 7 MB request', () => {
  const app = read('server/app.js');
  assert.match(app, /const evidence = express\.json\(\{ limit: '7mb'/);
  assert.match(app, /isEvidence\(req\) \? evidence/);
});
test('SEC-RATE-01 test scale cannot be used outside NODE_ENV=test', () => {
  assert.match(read('server/security/rate-limit.js'), /rawScale && nodeEnv !== 'test'/);
});
test('SEC-RATE-02 in-memory limiter is clearly documented as process-local', () => {
  assert.match(read('server/security/rate-limit.js'), /per-process/);
});
test('SEC-UPLOAD-01 avatar uploads use server-only Storage credentials', () => {
  assert.match(read('server/routes/profile.js'), /storage\.upload\(null, 'avatars'.*true\)/);
});
test('SEC-UPLOAD-02 task evidence uploads use server-only Storage credentials', () => {
  assert.match(read('server/routes/tasks.js'), /storage\.upload\(null, 'task-evidence'.*true\)/);
});
test('SEC-UPLOAD-03 task evidence authorization runs before privileged upload', () => {
  const tasks = read('server/routes/tasks.js');
  assert.ok(tasks.indexOf('can_upload_task_evidence') < tasks.indexOf("storage.upload(null, 'task-evidence'"));
});
test('SEC-UPLOAD-04 conversation attachments use server-only Storage credentials', () => {
  assert.match(read('server/api-v1/adapters.js'), /storage\.upload\(null, 'conversation-files'.*true\)/);
});
test('SEC-UPLOAD-05 direct authenticated raw upload policies are removed', () => {
  assert.doesNotMatch(read('supabase/policies/storage.sql'), /create policy[\s\S]{0,140}for insert to authenticated/i);
  assert.doesNotMatch(read('supabase/policies/storage-conversations.sql'), /create policy[\s\S]{0,140}for insert to authenticated/i);
});
test('SEC-AI-01 Gemini requests reject redirects', () => {
  assert.match(read('server/routes/ai.js'), /redirect:\s*'error'/);
});
test('SEC-AI-02 Gemini production upstream is the official API origin', () => {
  const ai = read('server/routes/ai.js');
  assert.match(ai, /https:\/\/generativelanguage\.googleapis\.com/);
  assert.match(ai, /official && !localMock/);
});
test('SEC-AI-03 invite validation uses service-role RPC, not anonymous RPC', () => {
  const authRoute = read('server/routes/auth.js');
  assert.match(authRoute, /rest\.rpcService\('check_invite_code'/);
  assert.doesNotMatch(authRoute, /rest\.rpcAnon\('check_invite_code'/);
});
test('SEC-AI-04 Service Role key is referenced only in server source and env templates', () => {
  const publicDir = path.join(root, 'public');
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(js|html|css)$/.test(e.name)) files.push(f); } })(publicDir);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|x-goog-api-key/i, path.relative(root, f));
});

// 5. Database privilege and migration invariants, verified statically here and by SQL on a local DB separately.
test('SEC-DB-01 additive security migration exists and is included in local reset', () => {
  assert.ok(fs.existsSync(path.join(root, 'supabase/migrations/004_security_hardening.sql')));
  assert.match(read('scripts/db-reset.js'), /004_security_hardening\.sql/);
});
test('SEC-DB-02 migration revokes blanket function execution before allowlisting', () => {
  const sql = read('supabase/migrations/004_security_hardening.sql');
  assert.match(sql, /revoke all on routine %s from public, anon, authenticated, service_role/i);
  assert.ok(sql.indexOf('revoke all on routine %s') < sql.indexOf('grant execute on function public.rotate_invite_code'));
});
test('SEC-DB-03 privileged write helpers are not granted to authenticated', () => {
  const sql = read('supabase/migrations/004_security_hardening.sql');
  for (const name of ['store_invite_code', 'seed_job_titles', 'write_audit', 'notify', 'log_task']) {
    assert.match(sql, /revoke all on routine %s from public, anon, authenticated, service_role/i);
    assert.doesNotMatch(sql, new RegExp(`grant execute on function public\\.${name}\\(`));
  }
});
test('SEC-DB-04 invite validation is service-role-only', () => {
  const sql = read('supabase/migrations/004_security_hardening.sql');
  assert.match(sql, /revoke all on function public\.check_invite_code\(text\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.check_invite_code\(text\) to service_role/i);
});
test('SEC-DB-05 invite validation no longer returns a company name', () => {
  const sql = read('supabase/migrations/004_security_hardening.sql');
  assert.match(sql, /jsonb_build_object\('valid', coalesce\(valid_code, false\)\)/);
  assert.doesNotMatch(sql, /company_name/);
});
test('SEC-DB-06 all SECURITY DEFINER functions are assigned a pinned path', () => {
  assert.match(read('supabase/migrations/004_security_hardening.sql'), /alter routine %s set search_path = pg_catalog, public, extensions, pg_temp/i);
});
test('SEC-DB-07 internal security inventory is outside the exposed public schema', () => {
  const sql = read('supabase/migrations/004_security_hardening.sql');
  assert.match(sql, /create schema if not exists e2m_private/i);
  assert.match(sql, /create or replace view e2m_private\.security_function_inventory/i);
});
test('SEC-DB-08 SQL test asserts helper EXECUTE denial and approved wrapper access', () => {
  const sql = read('supabase/tests/security-function-privileges.sql');
  assert.match(sql, /store_invite_code/); assert.match(sql, /rotate_invite_code/);
  assert.match(sql, /authenticated.*EXECUTE|EXECUTE.*authenticated/i);
});
test('SEC-DB-09 Storage task authorization uses matching assignee-or-manager rule', () => {
  const sql = read('supabase/migrations/004_security_hardening.sql');
  assert.match(sql, /public\.can_manage_task\(t\.id\) or exists/);
  assert.match(sql, /ta\.user_id = auth\.uid\(\)/);
});
test('SEC-DB-10 local reset remains guarded before database client import', () => {
  const reset = read('scripts/db-reset.js');
  assert.ok(reset.indexOf('assertSafeTestDatabase') < reset.indexOf("require('pg')"));
});

test('SEC-PKG-01 no React/Next/TypeScript/Vite dependency was introduced', () => {
  const pkg = JSON.parse(read('package.json'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const k of ['react', 'react-dom', 'next', 'typescript', 'vite', '@types/react']) assert.equal(deps[k], undefined, k);
});
test('SEC-PKG-02 .env.example contains only blank credential placeholders', () => {
  const file = '.env.example';
  const lines = read(file).split(/\r?\n/).filter((line) => /^(SUPABASE_ANON_KEY|SUPABASE_PUBLISHABLE_KEY|SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY)=/.test(line));
  assert.ok(lines.length >= 3, file);
  assert.ok(lines.every((line) => line.endsWith('=')), file);
  // A developer may have a private local .env. Never read it in tests or require it in release builds.
});

test('SEC-UX-01 previously delivered 200 UI browser cases remain in the project', () => {
  const matrix = read('docs/qa/UI-200-MATRIX.md');
  assert.match(matrix, /200/);
  assert.ok(fs.existsSync(path.join(root, 'tests/ui/test_ui_200.py')));
});
