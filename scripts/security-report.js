// Runs the automated suites and writes SECURITY-TEST-REPORT.md from the actual results (PASS / FAIL / BLOCKED).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const files = ['tests/unit/csv-validate.test.js', 'tests/security/api-hardening.test.js', 'tests/security/db-rls.test.js',
  'tests/security/storage-policies.test.js', 'tests/e2e/flows.test.js'];
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: path.join(__dirname, '..'), encoding: 'utf8', env: process.env });
const out = run.stdout || '';
const rows = [];
for (const line of out.split(/\r?\n/)) {
  const m = /^(ok|not ok) \d+ - (.+?)(?: # (SKIP|TODO) ?(.*))?$/.exec(line);
  if (!m) continue;
  const id = (m[2].match(/^([A-Z]+(?:-[A-Z]+)*-\d+[a-z]?)/) || [])[1] || m[2].split(' ')[0];
  let status = m[1] === 'ok' ? 'PASS' : 'FAIL';
  let note = '';
  if (m[3] === 'SKIP') { status = 'BLOCKED'; note = m[4] || 'skipped'; }
  rows.push({ id, name: m[2], status, note });
}
const count = (s) => rows.filter((r) => r.status === s).length;
const groups = {};
for (const r of rows) { const g = r.id.split('-')[0]; (groups[g] = groups[g] || []).push(r); }
const esc = (s) => String(s).replace(/\|/g, '\\|');
const lines = [
  '# E2M Security and Functional Test Report', '',
  `Generated: ${new Date().toISOString()}`, '',
  '## Summary', '',
  `- Tests executed: **${rows.length}**`,
  `- PASS: **${count('PASS')}**`, `- FAIL: **${count('FAIL')}**`, `- BLOCKED: **${count('BLOCKED')}**`, '',
  '## What each status means', '',
  '- **PASS**: the test ran and the expected behaviour was observed.',
  '- **FAIL**: the test ran and found a defect. It must be fixed before release.',
  '- **BLOCKED**: the test could not run in this environment (usually no local PostgreSQL test database via `TEST_DATABASE_URL`). A blocked test is not a pass.', '',
  '## Test layers', '',
  '| Layer | Prefix | What it proves |', '|---|---|---|',
  '| Unit | DATE, EMAIL, UUID, TEXT, AVATAR, CSV | Validators and file/CSV handling, without a server |',
  '| Database RLS | SEC-*-DB, STO | Real PostgreSQL 16 with row-level security, run as real users |',
  '| API hardening | HARD, RL | Running Express app: headers, CSRF, input limits, secrets, AI boundaries |',
  '| End-to-end | E2E | Express + real database through a local Supabase stand-in (not live Supabase) |', '',
  '## Not covered by these automated tests', '',
  '- Live Supabase projects (real Auth emails, real Storage, real Realtime). Requires your credentials and a test project.',
  '- External penetration testing and load testing.',
  '- Browser visual review at every breakpoint (desktop smoke sweep only, see README).', '',
];
for (const g of Object.keys(groups)) {
  lines.push(`## ${g}`, '', '| ID | Test | Status | Note |', '|---|---|---|---|');
  for (const r of groups[g]) lines.push(`| ${esc(r.id)} | ${esc(r.name.replace(r.id, '').replace(/^\s*[-—:]?\s*/, ''))} | ${r.status} | ${esc(r.note)} |`);
  lines.push('');
}
fs.writeFileSync(path.join(__dirname, '..', 'SECURITY-TEST-REPORT.md'), lines.join('\n'));
console.log(`Report written: ${rows.length} tests, PASS ${count('PASS')}, FAIL ${count('FAIL')}, BLOCKED ${count('BLOCKED')}`);
process.exitCode = count('FAIL') ? 1 : 0;
