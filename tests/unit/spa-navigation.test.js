const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

const routes = ['dashboard','tasks','team','messages','reports','analytics','organization','notifications','settings','profile','task','review'];

test('authenticated navigation is routed in-app with browser history, not full document redirects', () => {
  const router = read('public/shared/router.js');
  assert.match(router, /history\.pushState/);
  assert.match(router, /addEventListener\('popstate'/);
  assert.match(router, /event\.preventDefault\(\);\s*visit\(url\.href\)/);
  assert.match(router, /mounted\.has\(key\)\s*&&\s*activateCached/);
  assert.doesNotMatch(router, /location\.(?:href|assign)\s*=/);
  assert.doesNotMatch(router, /DOMParser|fetchDocument|fetch\(/, 'route navigation must not fetch another HTML document');
  assert.match(router, /function loadScript\(src\)/, 'first-time route modules must have a working loader');
  assert.match(router, /script\.async = false/, 'route asset execution order must be preserved');
  assert.match(router, /scriptPromises/);
  assert.match(router, /assets:\s*\['\/js\/features\/api\/adapter\.js'/);
});

test('route views are retained in the shell and toggled without destroying DOM state', () => {
  const shell = read('public/shared/app-shell.js');
  assert.match(shell, /const pageViews = new Map\(\)/);
  assert.match(shell, /pageViews\.get\(key\)/);
  assert.match(shell, /candidate\.hidden = candidateKey !== key/);
  assert.match(shell, /pageViews: pageViews/);
  assert.match(shell, /route:deactivate/);
});

test('all authenticated sections have route modules and the shared router', () => {
  const router = read('public/shared/router.js');
  for (const route of routes) {
    assert.match(router, new RegExp("page: '" + route + "'"));
    const html = read(`public/${route}.html`);
    assert.match(html, /\/shared\/router\.js/);
    assert.match(html, /e2m-boot-skeleton/);
  }
});

test('first-time routes show a full content skeleton while assets and modules initialize', () => {
  const router = read('public/shared/router.js');
  const css = read('public/styles/premium.css');
  assert.match(router, /function pageSkeleton\(\)/);
  assert.match(router, /view\.innerHTML = pageSkeleton\(\)/);
  assert.match(css, /\.e2m-page-skeleton/);
  assert.match(css, /\.e2m-boot-skeleton/);
  assert.match(css, /\.e2m-boot-skeleton__stats/);
});

test('message conversation deep links receive their own cached view', () => {
  const router = read('public/shared/router.js');
  assert.match(router, /route\.page === 'messages'/);
  assert.match(router, /'messages:' \+ conversationId/);
  const team = read('public/js/features/team/team.js');
  assert.match(team, /E2MPageRouter\.navigate\(target\)/);
  const messages = read('public/js/features/messages/messages.js');
  const messageBoot = read('public/js/features/messages/boot.js');
  assert.match(messageBoot, /routeKey:\s*window\.E2MPageRouter\s*\?/);
  assert.match(messages, /route:deactivate/);
  assert.match(messages, /route:activate/);
  assert.match(messages, /routeIsActive = false/);
  assert.match(messages, /if \(!routeIsActive\) return/);
  assert.match(messages, /stopLive\(\)/);
});

test('the application navigation is a sticky full-width top rail on desktop and mobile', () => {
  const css = read('public/styles/premium.css');
  assert.match(css, /\.app-sidebar\s*\{[\s\S]*?position:\s*sticky[\s\S]*?width:\s*100%/);
  assert.match(css, /\.app-sidebar\s*\{[\s\S]*?transform:\s*none\s*!important/);
  assert.match(css, /@media\s*\(max-width:\s*900px\)[\s\S]*?\.app-sidebar\s*\{\s*position:\s*sticky/);
  assert.match(css, /\.mobile-bottom-nav\s*\{\s*display:\s*none\s*!important/);
});
