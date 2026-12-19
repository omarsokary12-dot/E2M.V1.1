const express = require('express');
const { rest } = require('../supabase');
const { requireSession } = require('../session');
const { requireWorkspace } = require('../middleware/workspace');
const { wrap } = require('../utils/async');
const { bad, isUuid } = require('../validate');

const router = express.Router();
router.use(requireSession, requireWorkspace);

router.get('/', wrap(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
  const items = await rest.get(req.session.token, `notifications?select=id,kind,title,body,link,read_at,created_at&order=created_at.desc&limit=${limit}`);
  const unread = items.filter((n) => !n.read_at).length;
  res.json({ items, unread });
}));

// Marks only the caller's notifications (recipient filter + RLS).
router.post('/read', wrap(async (req, res) => {
  const body = req.body || {};
  const now = new Date().toISOString();
  let path = `notifications?recipient_id=eq.${req.session.user.id}&read_at=is.null`;
  if (Array.isArray(body.ids)) {
    if (body.ids.length > 200 || !body.ids.every(isUuid)) throw bad('Invalid notification list.');
    if (!body.ids.length) return res.json({ marked: 0 });
    path += `&id=in.(${body.ids.join(',')})`;
  } else if (body.all !== true) {
    throw bad('Choose notifications to mark as read.');
  }
  const rows = await rest.update(req.session.token, path, { read_at: now });
  res.json({ marked: rows.length });
}));

router.get('/preferences', wrap(async (req, res) => {
  const rows = await rest.get(req.session.token, `notification_preferences?select=in_app,email&user_id=eq.${req.session.user.id}`);
  res.json(rows[0] || { in_app: true, email: false });
}));

router.put('/preferences', wrap(async (req, res) => {
  const b = req.body || {};
  const row = { user_id: req.session.user.id, in_app: b.inApp !== false, email: b.email === true, updated_at: new Date().toISOString() };
  const { call } = require('../supabase');
  const rows = await call('/rest/v1/notification_preferences?on_conflict=user_id&select=in_app,email', {
    method: 'POST', token: req.session.token, body: [row], prefer: 'resolution=merge-duplicates,return=representation',
  });
  res.json(rows[0]);
}));

module.exports = router;
