const express = require('express');
const crypto = require('crypto');
const { rest, storage, ApiError } = require('../supabase');
const { requireSession } = require('../session');
const { wrap } = require('../utils/async');
const { text, bad, isUuid } = require('../validate');
const { parseAvatar } = require('../avatar');
const { limitMiddleware, LIMITS, ip } = require('../security/rate-limit');
const { loadContext } = require('../db');

const router = express.Router();
router.use(requireSession);

router.get('/', wrap(async (req, res) => {
  const rows = await rest.get(req.session.token, `profiles?select=id,email,full_name,avatar_path,created_at&id=eq.${req.session.user.id}`);
  res.json(rows[0] || null);
}));

router.patch('/', wrap(async (req, res) => {
  const fullName = text((req.body || {}).fullName, { min: 2, max: 120, field: 'Full name' });
  const rows = await rest.update(req.session.token, `profiles?id=eq.${req.session.user.id}`, { full_name: fullName });
  res.json(rows[0]);
}));

router.post('/avatar', limitMiddleware(LIMITS.upload, (req) => req.session ? req.session.user.id : ip(req)), wrap(async (req, res) => {
  const avatar = parseAvatar((req.body || {}).dataUrl);
  const uid = req.session.user.id;
  const path = `${uid}/avatar-${crypto.randomBytes(8).toString('hex')}.${avatar.ext}`;
  const current = (await rest.get(req.session.token, `profiles?select=avatar_path&id=eq.${uid}`))[0];
  await storage.upload(null, 'avatars', path, avatar.bytes, avatar.mime, true);
  try {
    await rest.update(req.session.token, `profiles?id=eq.${uid}`, { avatar_path: path });
  } catch (err) {
    await storage.remove(null, 'avatars', [path], true).catch(() => {});
    throw err;
  }
  if (current && current.avatar_path) await storage.remove(null, 'avatars', [current.avatar_path], true).catch(() => {});
  res.json({ ok: true, avatarPath: path });
}));

// Short-lived signed URL for a colleague's photo. Storage policy limits this to members of the same company.
router.get('/avatar/:userId', wrap(async (req, res) => {
  if (!isUuid(req.params.userId)) throw bad('Invalid person.');
  const ctx = await loadContext(req);
  if (!ctx) throw new ApiError(404, 'No photo found.');
  const person = (await rest.rpc(req.session.token, 'workspace_people', { p_ws: ctx.workspaceId })).find((p) => p.user_id === req.params.userId);
  if (!person || !person.avatar_path) throw new ApiError(404, 'No photo found.');
  const url = await storage.signedUrl(req.session.token, 'avatars', person.avatar_path, 300);
  if (!url) throw new ApiError(404, 'No photo found.');
  res.json({ url, expiresIn: 300 });
}));

module.exports = router;
