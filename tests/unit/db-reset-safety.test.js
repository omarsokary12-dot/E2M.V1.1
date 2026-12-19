'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { assertSafeTestDatabase } = require('../../scripts/db-reset-safety');

const valid = {
  url: 'postgresql://e2m_test_user:local-only@127.0.0.1:54322/e2m_test',
  allowReset: '1',
  nodeEnv: 'test',
  applicationDatabaseUrls: [],
};

test('DBSAFE-01 reset refuses without explicit allow-reset marker', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, allowReset: undefined }), /E2M_TEST_DB_ALLOW_RESET=1/);
});
test('DBSAFE-02 reset refuses outside NODE_ENV=test', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, nodeEnv: 'development' }), /NODE_ENV.*test/);
});
test('DBSAFE-03 reset refuses missing TEST_DATABASE_URL', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, url: '' }), /TEST_DATABASE_URL is required/);
});
test('DBSAFE-04 reset refuses malformed database URL', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, url: 'not-a-url' }), /valid PostgreSQL URL/);
});
test('DBSAFE-05 reset refuses non-PostgreSQL protocols', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, url: 'https://localhost/e2m_test' }), /postgres/);
});
test('DBSAFE-06 reset refuses remote database hosts', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, url: 'postgres://u:p@db.example.com/e2m_test' }), /localhost/);
});
test('DBSAFE-07 reset refuses local database names without a test segment', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, url: 'postgres://u:p@localhost/e2m_prod' }), /database name.*test/);
});
test('DBSAFE-08 reset accepts an explicitly approved local test database', () => {
  const result = assertSafeTestDatabase(valid);
  assert.deepEqual(result, { host: '127.0.0.1', port: '54322', database: 'e2m_test' });
});
test('DBSAFE-09 reset refuses the exact configured application database target', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, applicationDatabaseUrls: [valid.url] }), /matches an application database/);
});
test('DBSAFE-10 reset refuses the same application target even if credentials differ', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, applicationDatabaseUrls: ['postgres://other:secret@127.0.0.1:54322/e2m_test'] }), /matches an application database/);
});
test('DBSAFE-11 reset ignores non-Postgres application URLs when comparing DB targets', () => {
  assert.doesNotThrow(() => assertSafeTestDatabase({ ...valid, applicationDatabaseUrls: ['https://project.supabase.co'] }));
});
test('DBSAFE-12 reset refuses a marker value other than 1', () => {
  assert.throws(() => assertSafeTestDatabase({ ...valid, allowReset: 'true' }), /E2M_TEST_DB_ALLOW_RESET=1/);
});
