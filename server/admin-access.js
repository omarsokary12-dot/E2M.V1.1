'use strict';

// Platform administration is opt-in and bound to one immutable Supabase Auth user ID.
// A normal workspace role, email, user metadata, or client-supplied flag never grants access.
function isPlatformAdmin(session, configuredUserId) {
  const authenticatedUserId = session && session.user && session.user.id;
  const expectedUserId = typeof configuredUserId === 'string' ? configuredUserId.trim() : '';
  return Boolean(
    expectedUserId &&
    typeof authenticatedUserId === 'string' &&
    authenticatedUserId.length > 0 &&
    authenticatedUserId === expectedUserId
  );
}

module.exports = { isPlatformAdmin };
