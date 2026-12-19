const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

test('All assignments has a clear management filter bar and live overview metrics', () => {
  const tasks = read('public/js/features/tasks/tasks.js');
  assert.match(tasks, /All assignments/);
  assert.match(tasks, /data-f="status"/);
  assert.match(tasks, /data-f="priority"/);
  assert.match(tasks, /feat-assignment-overview/);
  assert.match(tasks, /Awaiting review/);
  assert.match(tasks, /Overdue/);
});

test('Dashboard workload charts use the E2M multi-colour chart tokens', () => {
  const dashboard = read('public/js/features/dashboard/dashboard.js');
  const css = read('public/styles/premium.css');
  assert.match(dashboard, /--bar-fill:var\(--chart-/);
  assert.match(dashboard, /class="feat-col"/);
  assert.match(css, /\.feat-col \{ fill:var\(--bar-fill/);
});

test('Messages provide a richer management inbox without changing message API routes', () => {
  const messages = read('public/js/features/messages/messages.js');
  const css = read('public/styles/premium.css');
  assert.match(messages, /TEAM COMMUNICATION/);
  assert.match(messages, /data-unread-total/);
  assert.match(messages, /feat-msg-peer/);
  assert.match(css, /\.feat-msg-workspace-head/);
  assert.match(css, /\.feat-bubble-row\.is-mine/);
  assert.match(messages, /\/messages\/conversations\//);
});
