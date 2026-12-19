'use strict';

// Convert Supabase Auth errors into safe, stable messages without exposing upstream payloads.
function signupFailure(err) {
  const code = String((err && (err.dbCode || err.code)) || '').trim().toUpperCase();
  const message = [err && err.dbMessage, err && err.message]
    .filter((value) => typeof value === 'string')
    .join(' ')
    .toLowerCase();
  const status = Number(err && err.status) || 0;

  // Supabase Auth commonly returns HTTP 422 with msg/message "User already registered".
  if (
    ['USER_ALREADY_EXISTS', 'EMAIL_EXISTS', '23505'].includes(code) ||
    /\buser already registered\b|\balready registered\b|\bemail already exists\b/.test(message)
  ) {
    return { status: 409, message: 'An account with this email already exists. Sign in instead.' };
  }

  if (status === 429 || ['429', 'RATE_LIMITED'].includes(code) || /rate.?limit|too many requests/.test(message)) {
    return { status: 429, message: 'Too many sign-up attempts. Wait a few minutes and try again.' };
  }

  if (
    ['WEAK_PASSWORD', 'PASSWORD_TOO_SHORT'].includes(code) ||
    /password.{0,40}(too weak|too short|should be at least|does not meet)/.test(message)
  ) {
    return { status: 400, message: 'Choose a stronger password and try again.' };
  }

  return {
    status: 502,
    message: 'Your account could not be created right now. Check the server health and database migration status, then try again.',
  };
}

module.exports = { signupFailure };
