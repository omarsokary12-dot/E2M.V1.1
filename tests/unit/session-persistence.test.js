'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { REFRESH_COOKIE_MAX_AGE_MS, setSessionCookies, RT } = require('../../server/session');

function mockRes() {
  const headers = [];
  return { headers, cookie(name, value, options) { headers.push({ kind: 'set', name, value, options }); }, clearCookie(name, options) { headers.push({ kind: 'clear', name, options }); } };
}

test('persistent session refresh cookie lasts 30 days and remains HttpOnly', () => {
  const res = mockRes();
  setSessionCookies(res, { access_token: 'access-token', refresh_token: 'refresh-token', expires_in: 3600 });
  const cookie = res.headers.find((item) => item.kind === 'set' && item.name === RT);
  assert.ok(cookie);
  assert.equal(cookie.options.maxAge, 30 * 24 * 60 * 60 * 1000);
  assert.equal(cookie.options.maxAge, REFRESH_COOKIE_MAX_AGE_MS);
  assert.equal(cookie.options.httpOnly, true);
  assert.equal(cookie.options.path, '/api');
  assert.equal(cookie.options.sameSite, 'strict');
});

test('login page silently restores an existing HttpOnly cookie session', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../public/shared/pages/login.js'), 'utf8');
  assert.match(source, /E2M\.auth\.probe\(true\)/);
  assert.match(source, /window\.location\.replace\(me\.membership/);
});

test('signup page redirects an already signed-in user rather than creating a duplicate account', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../public/shared/pages/signup.js'), 'utf8');
  assert.match(source, /E2M\.auth\.probe\(true\)/);
  assert.match(source, /window\.location\.replace\(me\.membership/);
});

test('session tokens are not persisted in browser storage', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../public/shared/auth.js'), 'utf8');
  assert.match(source, /HttpOnly cookies/);
  assert.doesNotMatch(source, /localStorage\.(?:setItem|getItem)\([^\n]*(?:access_token|refresh_token|password)/i);
});
