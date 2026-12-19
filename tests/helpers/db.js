// Helpers for running real SQL against a local PostgreSQL test database as a specific user.
const { Client } = require('pg');

const URL = process.env.TEST_DATABASE_URL;

async function connect() {
  const c = new Client({ connectionString: URL });
  await c.connect();
  return c;
}

// Admin (superuser) query. Used only to create fixtures, like Supabase's own service path.
async function admin(client, sql, params = []) {
  return (await client.query(sql, params)).rows;
}

// Runs SQL as an authenticated Supabase user: role = authenticated, JWT sub = userId, RLS applies.
async function as(client, userId, sql, params = []) {
  await client.query('begin');
  try {
    await client.query('set local role authenticated');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: 'authenticated' })]);
    const res = await client.query(sql, params);
    await client.query('commit');
    return res.rows;
  } catch (err) {
    await client.query('rollback');
    throw err;
  }
}

// Runs SQL as an anonymous visitor.
async function asAnon(client, sql, params = []) {
  await client.query('begin');
  try {
    await client.query('set local role anon');
    await client.query("select set_config('request.jwt.claims', '', true)");
    const res = await client.query(sql, params);
    await client.query('commit');
    return res.rows;
  } catch (err) {
    await client.query('rollback');
    throw err;
  }
}

// Returns { ok, error, rows } and never throws, so tests can assert on the failure reason.
async function attempt(fn) {
  try {
    return { ok: true, rows: await fn() };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code };
  }
}

async function createAccount(client, { email, fullName, meta }) {
  const rows = await admin(client,
    'insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id',
    [email, JSON.stringify({ full_name: fullName, ...meta })]);
  return rows[0].id;
}

module.exports = { connect, admin, as, asAnon, attempt, createAccount };
