// TEST-ONLY local stand-in for Supabase Auth, PostgREST, RPC and Storage, backed by a real PostgreSQL test database.
// Every table/RPC request runs as role `authenticated` with the caller's JWT claims, so the real RLS policies apply.
// It does NOT reproduce Supabase's edge cases exactly; live Supabase remains a separate, blocked test.
const http = require('http');
const crypto = require('crypto');
const { Pool } = require('pg');

const ID = /^[a-z_][a-z0-9_]*$/;
const TABLE_OK = (t) => ID.test(t);

function hash(pw) { return crypto.createHash('sha256').update('mock-salt:' + pw).digest('hex'); }
function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); }
function sqlErr(res, e) {
  const status = e.code === '42501' ? 403 : e.code === '23505' ? 409 : e.code === 'P0002' ? 404 : 400;
  json(res, status, { code: e.code || '', message: e.message, details: null, hint: null });
}

// PostgREST-style filter: returns { clauses, values }
function filtersFrom(params) {
  const clauses = []; const values = [];
  const push = (v) => { values.push(v); return `$${values.length}`; };
  const one = (col, expr) => {
    const dot = expr.indexOf('.');
    const op = expr.slice(0, dot); const val = expr.slice(dot + 1);
    if (op === 'is') { if (val !== 'null') throw new Error('bad is'); return `${col} is null`; }
    if (op === 'in') { const list = val.replace(/^\(|\)$/g, '').split(',').filter(Boolean); return `${col}::text = any(${push(list)}::text[])`; }
    const map = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
    if (!map[op]) throw new Error('bad op ' + op);
    return `${col} ${map[op]} ${push(val)}`;
  };
  const splitTop = (s) => { const out = []; let depth = 0; let cur = ''; for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; };
  const group = (s) => splitTop(s).map((item) => {
    const m = /^(and|or)\((.*)\)$/.exec(item);
    if (m) { const inner = group(m[2]); return `(${inner.join(m[1] === 'and' ? ' and ' : ' or ')})`; }
    const i = item.indexOf('.');
    return one(item.slice(0, i), item.slice(i + 1));
  });
  for (const [k, v] of Object.entries(params)) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    if (k === 'or') { const inner = group(v.replace(/^\(|\)$/g, '')); clauses.push(`(${inner.join(' or ')})`); continue; }
    if (!ID.test(k)) throw new Error('bad column ' + k);
    clauses.push(one(k, v));
  }
  return { clauses, values };
}

function colsFrom(select) {
  if (!select || select === '*') return '*';
  const cols = select.split(',').map((c) => c.trim()).filter(Boolean);
  for (const c of cols) if (!ID.test(c)) throw new Error('bad select column ' + c);
  return cols.join(', ');
}

function run(pool, role, claims, fn) {
  return (async () => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      if (role === 'authenticated') await client.query('set local role authenticated');
      if (role === 'anon') await client.query('set local role anon');
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims || {})]);
      const out = await fn(client);
      await client.query('commit');
      return out;
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    } finally { client.release(); }
  })();
}

async function startMockSupabase({ databaseUrl, anonKey, serviceKey, autoConfirm = true }) {
  const pool = new Pool({ connectionString: databaseUrl, max: 8 });
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const rawBuf = Buffer.concat(chunks);
    const raw = rawBuf.toString('utf8');
    const url = new URL(req.url, 'http://mock'); const path = url.pathname; const params = Object.fromEntries(url.searchParams);
    const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
    const apikey = req.headers.apikey || '';
    const body = raw && req.headers['content-type'] && req.headers['content-type'].includes('json') ? JSON.parse(raw) : raw;
    const isService = auth === serviceKey && apikey === serviceKey;
    try {
      // ---- Auth -----------------------------------------------------------
      if (path === '/auth/v1/signup' && req.method === 'POST') {
        const meta = body.data || {};
        const email = String(body.email).toLowerCase();
        const r = await run(pool, null, {}, async (c) => {
          const ins = await c.query('insert into auth.users (email, raw_user_meta_data, password_hash) values ($1, $2::jsonb, $3) returning id, email, raw_user_meta_data', [email, JSON.stringify(meta), hash(body.password)]);
          return ins.rows[0];
        }).catch((e) => ({ error: e }));
        if (r.error) {
          if (r.error.code === '23505') return json(res, 422, { code: 'user_already_exists', msg: 'User already registered' });
          return json(res, 500, { code: 'unexpected_failure', msg: 'Database error saving new user' });
        }
        const user = { id: r.id, email: r.email, user_metadata: r.raw_user_meta_data };
        if (!autoConfirm) return json(res, 200, user);
        const s = await newSession(pool, r.id);
        return json(res, 200, { ...s, user });
      }
      if (path === '/auth/v1/token' && req.method === 'POST') {
        const grant = params.grant_type;
        if (grant === 'refresh_token') {
          const rows = await pool.query('select s.user_id, u.email from public.mock_sessions s join auth.users u on u.id = s.user_id where s.refresh = $1', [body.refresh_token]);
          if (!rows.rows.length) return json(res, 400, { error: 'invalid_grant', msg: 'Invalid Refresh Token' });
          await pool.query('delete from public.mock_sessions where refresh = $1', [body.refresh_token]);
          const s = await newSession(pool, rows.rows[0].user_id);
          return json(res, 200, { ...s, user: { id: rows.rows[0].user_id, email: rows.rows[0].email } });
        }
        const u = (await pool.query('select id, email, password_hash, raw_user_meta_data from auth.users where email = $1', [String(body.email).toLowerCase()])).rows[0];
        if (!u || u.password_hash !== hash(body.password)) return json(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
        const s = await newSession(pool, u.id);
        return json(res, 200, { ...s, user: { id: u.id, email: u.email, user_metadata: u.raw_user_meta_data } });
      }
      if (path === '/auth/v1/user' && req.method === 'GET') {
        const u = await userFromToken(pool, auth);
        if (!u) return json(res, 401, { code: 401, msg: 'invalid JWT' });
        return json(res, 200, u);
      }
      if (path === '/auth/v1/user' && req.method === 'PUT') {
        const u = await userFromToken(pool, auth);
        if (!u) return json(res, 401, { msg: 'invalid JWT' });
        await pool.query('update auth.users set password_hash = $1 where id = $2', [hash(body.password), u.id]);
        return json(res, 200, u);
      }
      if (path === '/auth/v1/logout' && req.method === 'POST') {
        await pool.query('delete from public.mock_sessions where token = $1', [auth]);
        return json(res, 204);
      }
      if (path === '/auth/v1/recover' && req.method === 'POST') return json(res, 200, {});
      if (path.startsWith('/auth/v1/admin/users/') && req.method === 'DELETE') {
        if (!isService) return json(res, 401, { msg: 'not allowed' });
        await pool.query('delete from auth.users where id = $1', [path.split('/').pop()]);
        return json(res, 200, {});
      }

      // ---- RPC -------------------------------------------------------------
      if (path.startsWith('/rest/v1/rpc/')) {
        const fn = path.split('/').pop();
        if (!ID.test(fn)) return json(res, 404, { code: 'PGRST202', message: 'not found' });
        const args = body && typeof body === 'object' ? body : {};
        const names = Object.keys(args);
        for (const n of names) if (!ID.test(n)) return json(res, 400, { code: '22023', message: 'bad arg' });
        const role = roleFor(isService, auth, apikey, anonKey);
        const claims = claimsFor(role, auth, pool, isService);
        const resolved = role === 'service' ? null : await claims;
        const expr = names.map((n, i) => `${n} := $${i + 1}`).join(', ');
        const vals = names.map((n) => (Array.isArray(args[n]) ? args[n] : (args[n] !== null && typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n])));
        const meta = await pool.query('select p.proretset, t.typname from pg_proc p join pg_type t on t.oid = p.prorettype join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = $2 limit 1', ['public', fn]);
        if (!meta.rows.length) return json(res, 404, { code: 'PGRST202', message: 'function not found' });
        const sql = meta.rows[0].proretset ? `select * from public.${fn}(${expr})` : `select public.${fn}(${expr}) as r`;
        const rpcRole = role === 'service' ? null : role === 'anon' ? 'anon' : 'authenticated';
        const rows = await run(pool, rpcRole, resolved, (c) => c.query(sql, vals).then((r) => r.rows)).catch((e) => ({ error: e }));
        if (rows && rows.error) return sqlErr(res, rows.error);
        if (meta.rows[0].proretset) return json(res, 200, rows);
        const v = rows[0].r;
        return json(res, 200, v);
      }

      // ---- Storage ---------------------------------------------------------
      if (path.startsWith('/storage/v1/object/')) {
        const rest = path.slice('/storage/v1/object/'.length);
        if (req.method === 'GET' && rest.startsWith('sign/')) {
          const [bucket, ...name] = rest.slice(5).split('/');
          const row = (await pool.query('select bytes from public.mock_storage where bucket=$1 and name=$2', [bucket, name.join('/')])).rows[0];
          if (!row) return json(res, 404, { message: 'Object not found' });
          const nm = name.join('/'); const ct = nm.endsWith('.png') ? 'image/png' : nm.endsWith('.webp') ? 'image/webp' : nm.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
          res.writeHead(200, { 'Content-Type': ct }); return res.end(row.bytes);
        }
        if (rest.startsWith('sign/')) {
          const [bucket, ...name] = rest.slice(5).split('/');
          const exists = await pool.query('select 1 from public.mock_storage where bucket=$1 and name=$2', [bucket, name.join('/')]);
          if (!exists.rows.length) return json(res, 400, { message: 'Object not found' });
          return json(res, 200, { signedURL: `/object/sign/${bucket}/${name.join('/')}?token=${crypto.randomBytes(8).toString('hex')}` });
        }
        if (req.method === 'POST') {
          const [bucket, ...name] = rest.split('/');
          const type = req.headers['content-type'] || '';
          const bodyForJson = null; void bodyForJson;
          const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
          if (!allowed.some((t) => type.startsWith(t))) return json(res, 415, { message: 'mime type not allowed' });
          if (rawBuf.length > 5 * 1024 * 1024 + 1024) return json(res, 413, { message: 'Payload too large' });
          await pool.query('insert into public.mock_storage (bucket, name, bytes) values ($1, $2, $3)', [bucket, name.join('/'), rawBuf]);
          return json(res, 200, { Key: `${bucket}/${name.join('/')}` });
        }
        if (req.method === 'DELETE') {
          const bucket = rest;
          for (const p of (body && body.prefixes) || []) await pool.query('delete from public.mock_storage where bucket=$1 and name=$2', [bucket, p]);
          return json(res, 200, []);
        }
      }

      // ---- PostgREST tables -----------------------------------------------
      const m = /^\/rest\/v1\/([a-z_]+)$/.exec(path);
      if (m && TABLE_OK(m[1])) {
        const table = m[1];
        const role = roleFor(isService, auth, apikey, anonKey);
        const claims = role === 'service' ? null : await claimsFor(role, auth, pool, isService);
        const dbRole = role === 'service' ? null : role === 'anon' ? 'anon' : 'authenticated';
        const f = filtersFrom(params);
        const where = f.clauses.length ? ` where ${f.clauses.join(' and ')}` : '';
        const returning = /return=representation/.test(req.headers.prefer || '') ? ` returning ${colsFrom(params.select)}` : '';
        const ret = colsFrom(params.select);
        const prefer = req.headers.prefer || '';
        let result;
        if (req.method === 'GET') {
          let order = '';
          if (params.order) { const [c, dir] = params.order.split('.'); if (!ID.test(c)) throw new Error('bad order'); order = ` order by ${c} ${dir === 'desc' ? 'desc' : 'asc'}`; }
          const lim = params.limit ? ` limit ${parseInt(params.limit, 10)}` : ''; const off = params.offset ? ` offset ${parseInt(params.offset, 10)}` : '';
          result = await run(pool, dbRole, claims, (c) => c.query(`select ${ret} from public.${table}${where}${order}${lim}${off}`, f.values).then((r) => r.rows));
          if (/count=exact/.test(prefer)) {
            const total = result.length;
            const rangeMatch = /^(\d+)-(\d+)$/.exec(req.headers.range || '');
            const start = rangeMatch ? Number(rangeMatch[1]) : 0;
            const end = rangeMatch ? Number(rangeMatch[2]) : Math.max(0, total - 1);
            const page = result.slice(start, end + 1);
            const contentRange = total === 0 ? '*/0' : `${start}-${Math.max(start, start + page.length - 1)}/${total}`;
            res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Range': contentRange });
            return res.end(JSON.stringify(page));
          }
        } else if (req.method === 'POST') {
          const rows = Array.isArray(body) ? body : [body];
          const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
          for (const c of cols) if (!ID.test(c)) throw new Error('bad column');
          const vals = []; const tuples = rows.map((r) => `(${cols.map((c) => { vals.push(r[c] === undefined ? null : r[c]); return `$${vals.length}`; }).join(',')})`);
          let conflict = '';
          if (/merge-duplicates/.test(prefer) && params.on_conflict) {
            const keys = params.on_conflict.split(',');
            conflict = ` on conflict (${keys.join(',')}) do update set ${cols.filter((c) => !keys.includes(c)).map((c) => `${c} = excluded.${c}`).join(', ') || keys[0] + ' = excluded.' + keys[0]}`;
          }
          const sql = `insert into public.${table} (${cols.join(',')}) values ${tuples.join(',')}${conflict} returning ${ret}`;
          result = await run(pool, dbRole, claims, (c) => c.query(sql, vals).then((r) => r.rows));
        } else if (req.method === 'PATCH') {
          const sets = []; const vals = [...f.values];
          for (const [k, v] of Object.entries(body)) { if (!ID.test(k)) throw new Error('bad column'); vals.push(v); sets.push(`${k} = $${vals.length}`); }
          const shifted = where.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + 0}`);
          result = await run(pool, dbRole, claims, (c) => c.query(`update public.${table} set ${sets.join(', ')}${shifted ? shifted : ''}${returning || ` returning ${ret}`}`, vals).then((r) => r.rows));
        } else if (req.method === 'DELETE') {
          result = await run(pool, dbRole, claims, (c) => c.query(`delete from public.${table}${where} returning ${ret}`, f.values).then((r) => r.rows));
        } else return json(res, 405, { message: 'method' });
        return json(res, req.method === 'POST' ? 201 : 200, result);
      }
      return json(res, 404, { code: 'PGRST000', message: 'not mocked: ' + path });
    } catch (e) {
      if (e.code) return sqlErr(res, e);
      return json(res, 500, { code: 'mock', message: e.message });
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: async () => { server.close(); await pool.end(); },
    pool,
  };
}

function roleFor(isService, auth, apikey, anonKey) {
  if (isService) return 'service';
  if (auth && auth !== anonKey) return 'user';
  return 'anon';
}

async function claimsFor(role, auth, pool, isService) {
  if (role !== 'user') return {};
  const u = await userFromToken(pool, auth);
  return u ? { sub: u.id, role: 'authenticated' } : {};
}

async function userFromToken(pool, token) {
  if (!token) return null;
  const r = await pool.query('select u.id, u.email, u.raw_user_meta_data from public.mock_sessions s join auth.users u on u.id = s.user_id where s.token = $1 and s.expires_at > now()', [token]);
  if (!r.rows.length) return null;
  return { id: r.rows[0].id, email: r.rows[0].email, user_metadata: r.rows[0].raw_user_meta_data };
}

async function newSession(pool, userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const refresh = crypto.randomBytes(24).toString('hex');
  await pool.query('insert into public.mock_sessions (token, user_id, refresh, expires_at) values ($1, $2, $3, now() + interval \'1 hour\')', [token, userId, refresh]);
  return { access_token: token, refresh_token: refresh, expires_in: 3600, token_type: 'bearer' };
}

module.exports = { startMockSupabase, filtersFrom };
