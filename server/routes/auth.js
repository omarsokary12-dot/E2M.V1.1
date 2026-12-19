const express = require('express');
const crypto = require('crypto');
const { auth, rest, storage, call, ApiError, DbError } = require('../supabase');
const { setSessionCookies, clearSessionCookies, requireSession } = require('../session');
const { supabaseConfig, appConfig } = require('../config');
const { loadContext } = require('../db');
const { wrap } = require('../utils/async');
const { isEmail, text, bad } = require('../validate');
const { limitMiddleware, LIMITS, ip } = require('../security/rate-limit');
const { parseAvatar, normalizeInvite, sha256Hex } = require('../avatar');
const { signupFailure } = require('../auth-errors');

const router = express.Router();

const PASSWORD_RULE = 'Password must be 10 to 72 characters and include a letter and a number.';

function checkPassword(p) {
  if (typeof p !== 'string' || p.length < 10 || p.length > 72) throw bad(PASSWORD_RULE);
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw bad(PASSWORD_RULE);
  return p;
}

// Create account -> store avatar -> link profile. Compensates (deletes the account) if a later step fails.
router.post('/signup', limitMiddleware(LIMITS.signup, ip), wrap(async (req, res) => {
  const b = req.body || {};
  if (!['company', 'employee'].includes(b.accountType)) throw bad('Choose Create a Company or Join a Company as an Employee.');
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!isEmail(email)) throw bad('Enter a valid email address.');
  const password = checkPassword(b.password);
  const fullName = text(b.fullName, { min: 2, max: 120, field: 'Full name' });
  if (b.consent !== true) throw bad('Please accept the Terms of Service and Privacy Policy to continue.');
  const avatar = parseAvatar(b.avatarDataUrl);

  const meta = { account_type: b.accountType, full_name: fullName };
  if (b.accountType === 'company') {
    meta.company_name = text(b.companyName, { min: 2, max: 120, field: 'Company name' });
  } else {
    const code = normalizeInvite(b.inviteCode);
    if (!/^E2M-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)) throw bad('Enter the company invitation code exactly as your manager sent it.');
    const check = await rest.rpcService('check_invite_code', { p_code: code });
    if (!check.valid) throw bad('That invitation code is not valid, has expired, or has been revoked.');
    meta.invite_code_hash = sha256Hex(code);
  }
  if (!supabaseConfig().serviceKey) {
    throw new ApiError(503, 'Sign-up needs SUPABASE_SERVICE_ROLE_KEY on the server to store your profile photo. See README.');
  }

  let created;
  try {
    created = await auth.signup({ email, password, data: meta });
  } catch (err) {
    const failure = signupFailure(err);
    throw new ApiError(failure.status, failure.message);
  }
  const userId = created.user ? created.user.id : created.id;
  const path = `${userId}/avatar-${crypto.randomBytes(8).toString('hex')}.${avatar.ext}`;
  try {
    await storage.upload(null, 'avatars', path, avatar.bytes, avatar.mime, true);
    try {
      await call(`/rest/v1/profiles?id=eq.${userId}`, { method: 'PATCH', service: true, body: { avatar_path: path }, prefer: 'return=minimal' });
    } catch (err) {
      await storage.remove(null, 'avatars', [path], true).catch(() => {});
      throw err;
    }
  } catch (err) {
    await call(`/auth/v1/admin/users/${userId}`, { method: 'DELETE', service: true }).catch(() => {});
    // Do not log upstream payloads, user identifiers, or uploaded-file details.
    throw new ApiError(502, 'We could not save your profile photo, so the account was not created. Please try again.');
  }

  if (created.access_token) {
    setSessionCookies(res, created);
    return res.status(201).json({ ok: true, signedIn: true, redirect: '/dashboard.html' });
  }
  res.status(201).json({ ok: true, signedIn: false, needsConfirmation: true, email });
}));

router.post('/login', limitMiddleware(LIMITS.login, (req) => `${ip(req)}|${String(req.body && req.body.email || '').toLowerCase()}`), wrap(async (req, res) => {
  const email = typeof (req.body || {}).email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof (req.body || {}).password === 'string' ? req.body.password : '';
  if (!isEmail(email) || !password || password.length > 200) throw bad('Enter your email and password.');
  let s;
  try {
    s = await auth.login(email, password);
  } catch (err) {
    if (err instanceof DbError && err.status === 400) {
      if (/confirm/i.test(err.dbMessage)) throw new ApiError(403, 'Please confirm your email address first. Check your inbox.');
      throw new ApiError(401, 'Email or password is incorrect.');
    }
    throw err;
  }
  setSessionCookies(res, s);
  res.json({ ok: true, user: { id: s.user.id, email: s.user.email } });
}));

router.post('/logout', wrap(async (req, res) => {
  const { parseCookies, AT } = require('../session');
  const token = parseCookies(req.get('cookie'))[AT];
  if (token) await auth.logout(token).catch(() => {});
  clearSessionCookies(res);
  res.json({ ok: true });
}));

router.get('/me', requireSession, wrap(async (req, res) => {
  const ctx = await loadContext(req);
  const profile = (await rest.get(req.session.token, `profiles?select=id,email,full_name,avatar_path&id=eq.${req.session.user.id}`))[0] || null;
  res.json({
    user: req.session.user,
    profile,
    workspace: ctx ? { id: ctx.workspaceId, name: ctx.me.name, role: ctx.me.role, status: ctx.me.status, jobTitle: ctx.me.job_title, department: ctx.me.department, isLeader: ctx.me.is_leader } : null,
    permissions: ctx ? ctx.perms : {},
  });
}));

// One-time reveal of the company code right after creating a company.
router.get('/onboarding-code', requireSession, wrap(async (req, res) => {
  const code = await rest.rpc(req.session.token, 'get_onboarding_code', {});
  res.json({ code: code || null });
}));

router.post('/password/reset', limitMiddleware(LIMITS.reset, ip), wrap(async (req, res) => {
  const email = typeof (req.body || {}).email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (isEmail(email)) {
    await auth.recover(email, `${appConfig().origin}/reset-password.html`).catch(() => {});
  }
  // Same answer whether or not the account exists.
  res.json({ ok: true, message: 'If an account exists for that email, a reset link is on its way.' });
}));

// The reset link returns tokens in the URL fragment. The page sends them here once and they become an HttpOnly session.
router.post('/password/recovery-session', wrap(async (req, res) => {
  const accessToken = (req.body || {}).accessToken;
  const refreshToken = (req.body || {}).refreshToken;
  if (typeof accessToken !== 'string' || accessToken.length > 4000) throw bad('This reset link is not valid. Request a new one.');
  let user;
  try { user = await auth.user(accessToken); } catch { throw new ApiError(401, 'This reset link has expired. Request a new one.'); }
  setSessionCookies(res, { access_token: accessToken, refresh_token: typeof refreshToken === 'string' ? refreshToken : null, expires_in: 900 });
  res.json({ ok: true, email: user.email });
}));

router.post('/password/update', requireSession, wrap(async (req, res) => {
  const password = checkPassword((req.body || {}).password);
  await auth.updatePassword(req.session.token, password);
  res.json({ ok: true });
}));

module.exports = router;
