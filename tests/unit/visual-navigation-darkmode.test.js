const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

function luminance(hex) {
  const values = hex.replace('#', '').match(/.{2}/g).map((part) => parseInt(part, 16) / 255);
  const linear = values.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrast(a, b) {
  const pair = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (pair[0] + 0.05) / (pair[1] + 0.05);
}

test('cross-document View Transitions are enabled with a reduced-motion fallback', () => {
  const css = read('public/styles/premium.css');
  assert.match(css, /@view-transition\s*\{\s*navigation:\s*auto;/);
  assert.match(css, /::view-transition-new\(e2m-page-content\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*?::view-transition-new\(root\)[\s\S]*?animation:\s*none\s*!important/);
});

test('authenticated navigation preloads route modules on intent without replacing the document', () => {
  const js = read('public/shared/router.js');
  assert.match(js, /function warmAnchor\(event\)/);
  assert.match(js, /document\.addEventListener\('pointerover', warmAnchor/);
  assert.match(js, /document\.addEventListener\('focusin', warmAnchor/);
  assert.match(js, /ensurePageAssets\(routeFor\(url\)\)/);
  assert.doesNotMatch(js, /DOMParser|fetchDocument|fetch\(/);
  assert.match(js, /history\.pushState/);
});

test('dark theme uses a readable primary button foreground/background pair', () => {
  const css = read('public/styles/premium.css');
  assert.match(css, /--color-primary:\s*#5968D8/);
  assert.match(css, /--color-on-navy:\s*#FFFFFF/);
  assert.ok(contrast('#FFFFFF', '#5968D8') >= 4.5, 'dark primary button contrast must meet WCAG AA for normal text');
});

test('dark theme explicitly styles controls, tables, statuses and admin surfaces', () => {
  const css = read('public/styles/premium.css');
  for (const selector of [
    '[data-theme="dark"] input:not',
    '[data-theme="dark"] .table th',
    '[data-theme="dark"] .badge.b-owner',
    '[data-theme="dark"] .admin-topbar',
    '[data-theme="dark"] .feat-tabs button[aria-selected="true"]',
    '[data-theme="dark"] .mobile-bottom-nav',
  ]) assert.ok(css.includes(selector), `missing dark-mode coverage: ${selector}`);
});

test('all authenticated app pages load the shared premium transition and theme layer', () => {
  const pages = ['dashboard','tasks','team','messages','reports','analytics','organization','notifications','settings','profile','task','review'];
  for (const page of pages) {
    const html = read(`public/${page}.html`);
    assert.match(html, /\/styles\/premium\.css/, `${page}.html must include premium.css`);
  }
});
