const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');

test('navigation uses the mounted v1 API directly without a per-page health probe', () => {
  const source = read('public/js/features/api/adapter.js');
  assert.match(source, /let mode = 'v1'/);
  const detect = source.match(/function detectMode\(\)\s*\{([\s\S]*?)\n  \}/);
  assert.ok(detect, 'detectMode exists');
  assert.match(detect[1], /Promise\.resolve\(mode\)/);
  assert.doesNotMatch(detect[1], /fetch\(/);
});

test('app config and the authenticated session are requested in parallel', () => {
  const source = read('public/shared/app-shell.js');
  assert.match(source, /Promise\.all\(\[E2M\.config\.load\(\),\s*E2M\.auth\.requireSession\(\)\]\)/);
});

test('permission catalog is not a blocking navigation request when no nav item needs it', () => {
  const source = read('public/shared/app-shell.js');
  assert.match(source, /NAV\.some\(function \(item\) \{ return !!item\.permission; \}\)/);
});

test('dashboard data renders without waiting for saved widget layout', () => {
  const source = read('public/js/features/dashboard/dashboard.js');
  assert.match(source, /refresh\(\);\s*loadLayout\(\)\.then\(\(\) => \{/);
});

test('tasks list starts independently of people and department lookups', () => {
  const source = read('public/js/features/tasks/tasks.js');
  assert.match(source, /const referencePromise = loadReference\(\);\s*loadList\(\);/);
  assert.doesNotMatch(source, /loadReference\(\)\.then\(loadList\)/);
});

test('team directory renders as soon as people data arrives', () => {
  const source = read('public/js/features/team/team.js');
  assert.match(source, /const people = await peoplePromise;[\s\S]*?onPeopleReady\(\);[\s\S]*?await metadataPromise/);
  assert.match(source, /loadCore\(\(\) => show\('directory'\)\)/);
});

test('message thread does not wait for the non-critical read receipt request', () => {
  const source = read('public/js/features/messages/messages.js');
  assert.match(source, /await loadThread\(\{ scroll: true \}\);\s*\/\/ Reading the thread is the critical path\.[\s\S]*?markRead\(\);/);
  assert.doesNotMatch(source, /await markRead\(\)/);
});
