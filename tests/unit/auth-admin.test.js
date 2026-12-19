'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { signupFailure } = require('../../server/auth-errors');
const { isPlatformAdmin } = require('../../server/admin-access');

test('signup duplicate email from Supabase Auth 422 is mapped to 409', () => {
  const result = signupFailure({ status: 422, dbCode: 'user_already_exists', dbMessage: 'User already registered' });
  assert.equal(result.status, 409);
  assert.match(result.message, /already exists/i);
});

test('signup duplicate email is detected from a message when Supabase sends no code', () => {
  const result = signupFailure({ status: 422, dbMessage: 'User already registered' });
  assert.equal(result.status, 409);
});

test('signup rate limit and weak password errors stay actionable', () => {
  assert.equal(signupFailure({ status: 429 }).status, 429);
  assert.equal(signupFailure({ dbCode: 'weak_password' }).status, 400);
});

test('unknown auth errors remain generic and do not expose upstream content', () => {
  const result = signupFailure({ status: 500, dbMessage: 'private postgres internals and SQL details' });
  assert.equal(result.status, 502);
  assert.doesNotMatch(result.message, /postgres|SQL|private/i);
});

test('admin access requires an exact configured Supabase user ID', () => {
  const id = '8ec1d6a2-91a7-4e00-a9b7-8c2c8e0f0d12';
  assert.equal(isPlatformAdmin({ user: { id } }, id), true);
  assert.equal(isPlatformAdmin({ user: { id: id.toUpperCase() } }, id), false);
  assert.equal(isPlatformAdmin({ user: { id: 'another-user' } }, id), false);
  assert.equal(isPlatformAdmin({ user: { id } }, ''), false);
  assert.equal(isPlatformAdmin({ user: { id } }, undefined), false);
  assert.equal(isPlatformAdmin(null, id), false);
});
