const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

test('custom chooser preserves the native file input and its browser file selection behavior', () => {
  const js = read('public/shared/file-picker.js');
  assert.match(js, /input\[type="file"\]/);
  assert.match(js, /wrapper\.appendChild\(input\)/);
  assert.match(js, /input\.addEventListener\('change'/);
  assert.match(js, /input\.files/);
  assert.match(js, /E2MFilePicker\.init/);
});

test('custom Choose File control is rounded, keyboard-focusable and theme-aware', () => {
  const css = read('public/styles/premium.css');
  assert.match(css, /\.e2m-file-picker__button[\s\S]*?border-radius:\s*11px/);
  assert.match(css, /\.e2m-file-picker:focus-within/);
  assert.match(css, /\[data-theme="dark"\] \.e2m-file-picker__button/);
});


test('Tasks assignment details explicitly initialise the chooser after dynamic rendering', () => {
  const tasks = read('public/js/features/tasks/tasks.js');
  assert.match(tasks, /E2MFilePicker\.init\(detail\)/);
  assert.match(tasks, /feat-evidence-upload/);
  assert.match(tasks, /Choose an image or PDF/);
});
