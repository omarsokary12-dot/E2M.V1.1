'use strict';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const APP_DB_KEYS = ['DATABASE_URL', 'POSTGRES_URL', 'POSTGRESQL_URL', 'DB_URL', 'SUPABASE_DB_URL'];

function parsePostgresUrl(value, label) {
  let parsed;
  try { parsed = new URL(String(value || '')); }
  catch { throw new Error(`${label} must be a valid PostgreSQL URL.`); }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error(`${label} must use the postgres:// or postgresql:// protocol.`);
  }
  return parsed;
}

function sameDatabaseTarget(a, b) {
  return a.hostname.toLowerCase() === b.hostname.toLowerCase()
    && (a.port || '5432') === (b.port || '5432')
    && decodeURIComponent(a.pathname) === decodeURIComponent(b.pathname);
}

function assertSafeTestDatabase({ url, allowReset, nodeEnv, applicationDatabaseUrls = [] } = {}) {
  if (allowReset !== '1') {
    throw new Error('Refusing to reset: set E2M_TEST_DB_ALLOW_RESET=1 explicitly for an isolated test run.');
  }
  if (nodeEnv !== 'test') {
    throw new Error('Refusing to reset: NODE_ENV must be exactly "test".');
  }
  if (!url) throw new Error('Refusing to reset: TEST_DATABASE_URL is required.');

  const target = parsePostgresUrl(url, 'TEST_DATABASE_URL');
  if (!LOCAL_HOSTS.has(target.hostname.toLowerCase())) {
    throw new Error('Refusing to reset: TEST_DATABASE_URL must target localhost, 127.0.0.1, or ::1.');
  }
  const database = decodeURIComponent(target.pathname.replace(/^\/+/, ''));
  if (!database || !/(^|[_-])test([_-]|$)/i.test(database)) {
    throw new Error('Refusing to reset: the local database name must contain a standalone "test" segment (for example e2m_test).');
  }

  for (const candidate of applicationDatabaseUrls) {
    if (!candidate) continue;
    let appTarget;
    try { appTarget = parsePostgresUrl(candidate, 'Application database URL'); }
    catch { continue; }
    if (sameDatabaseTarget(target, appTarget)) {
      throw new Error('Refusing to reset: TEST_DATABASE_URL matches an application database target.');
    }
  }

  return Object.freeze({ host: target.hostname, port: target.port || '5432', database });
}

module.exports = { assertSafeTestDatabase, APP_DB_KEYS };
