// Rebuilds only an explicitly approved LOCAL TEST PostgreSQL database from all current migrations.
// This script is destructive by design and refuses to run without multiple independent safety checks.
'use strict';
const fs = require('fs');
const path = require('path');
const { assertSafeTestDatabase, APP_DB_KEYS } = require('./db-reset-safety');

function readAppDatabaseUrls() {
  const values = APP_DB_KEYS.map((key) => process.env[key]).filter(Boolean);
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match && APP_DB_KEYS.includes(match[1]) && match[2]) {
        values.push(match[2].replace(/^(["'])(.*)\1$/, '$2'));
      }
    }
  }
  return values;
}

async function resetTestDatabase(url = process.env.TEST_DATABASE_URL) {
  assertSafeTestDatabase({
    url,
    allowReset: process.env.E2M_TEST_DB_ALLOW_RESET,
    nodeEnv: process.env.NODE_ENV,
    applicationDatabaseUrls: readAppDatabaseUrls(),
  });

  // Load pg only after the safety gate so an unsafe invocation never opens a DB connection.
  const { Client } = require('pg');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('drop schema if exists public cascade; create schema public; grant all on schema public to public;');
    await client.query('drop schema if exists auth cascade; create extension if not exists pgcrypto;');

    const supabaseRoot = path.join(__dirname, '..', 'supabase');
    const files = [
      path.join(supabaseRoot, 'tests', 'local-supabase-shim.sql'),
      path.join(supabaseRoot, 'migrations', '001_init.sql'),
      path.join(supabaseRoot, 'migrations', '002_multi_tenant.sql'),
      path.join(supabaseRoot, 'migrations', '003_v1_api_extensions.sql'),
      path.join(supabaseRoot, 'policies', 'storage.sql'),
      path.join(supabaseRoot, 'policies', 'storage-conversations.sql'),
      path.join(supabaseRoot, 'migrations', '004_security_hardening.sql'),
    ];
    for (const file of files) {
      await client.query(fs.readFileSync(file, 'utf8'));
    }
  } finally {
    await client.end();
  }
}

module.exports = { resetTestDatabase, readAppDatabaseUrls };

if (require.main === module) {
  resetTestDatabase(process.env.TEST_DATABASE_URL)
    .then(() => console.log('Local test database rebuilt from all migrations and storage policies.'))
    .catch((error) => { console.error(error.message); process.exit(1); });
}
