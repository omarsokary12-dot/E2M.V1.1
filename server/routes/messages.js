const express = require('express');
const { rest, ApiError } = require('../supabase');
const { requireSession } = require('../session');
const { requireWorkspace } = require('../middleware/workspace');
const { wrap } = require('../utils/async');
const { text, bad, isUuid, uuidList } = require('../validate');
const { peopleMap } = require('../db');
const { limitMiddleware, LIMITS } = require('../security/rate-limit');

const router = express.Router();
router.use(requireSession, requireWorkspace);

router.get('/conversations', wrap(async (req, res) => {
  const me = req.session.user.id;
  const convs = await rest.get(req.session.token, `conversations?select=id,kind,title,created_at&order=created_at.desc&limit=200`);
  if (!convs.length) return res.json({ conversations: [] });
  const ids = convs.map((c) => c.id).join(',');
  const [members, recent, reads] = await Promise.all([
    rest.get(req.session.token, `conversation_members?select=conversation_id,user_id&conversation_id=in.(${ids})`),
    rest.get(req.session.token, `messages?select=id,conversation_id,sender_id,body,created_at&conversation_id=in.(${ids})&order=created_at.desc&limit=500`),
    rest.get(req.session.token, `message_reads?select=message_id&user_id=eq.${me}`),
  ]);
  const people = await peopleMap(req);
  const readSet = new Set(reads.map((r) => r.message_id));
  const out = convs.map((c) => {
    const mem = members.filter((m) => m.conversation_id === c.id).map((m) => m.user_id);
    const msgs = recent.filter((m) => m.conversation_id === c.id);
    const other = mem.filter((u) => u !== me);
    const label = c.kind === 'group' ? (c.title || 'Group') : (other[0] && people[other[0]] ? people[other[0]].full_name : 'Direct message');
    return {
      id: c.id, kind: c.kind, label, memberCount: mem.length, otherUserId: c.kind === 'direct' ? other[0] || null : null,
      lastMessage: msgs[0] ? { body: msgs[0].body, createdAt: msgs[0].created_at, mine: msgs[0].sender_id === me } : null,
      unread: msgs.filter((m) => m.sender_id !== me && !readSet.has(m.id)).length,
    };
  });
  res.json({ conversations: out });
}));

router.post('/conversations', wrap(async (req, res) => {
  const b = req.body || {};
  if (!['direct', 'group'].includes(b.kind)) throw bad('Choose a direct message or a group.');
  const members = uuidList(b.memberIds, 49);
  const title = b.kind === 'group' && b.title ? text(b.title, { max: 80, field: 'Group name' }) : null;
  const id = await rest.rpc(req.session.token, 'create_conversation', { p_ws: req.workspaceId, p_kind: b.kind, p_title: title, p_members: members });
  res.status(201).json({ id });
}));

async function ensureConversation(req, id) {
  if (!isUuid(id)) throw bad('Invalid conversation.');
  const row = (await rest.get(req.session.token, `conversations?select=id,workspace_id&id=eq.${id}`))[0];
  if (!row) throw new ApiError(404, 'That conversation could not be found.');
  return row;
}

router.get('/conversations/:id/messages', wrap(async (req, res) => {
  await ensureConversation(req, req.params.id);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const before = req.query.before && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(req.query.before) ? `&created_at=lt.${encodeURIComponent(req.query.before)}` : '';
  const rows = await rest.get(req.session.token, `messages?select=id,sender_id,body,created_at&conversation_id=eq.${req.params.id}${before}&order=created_at.desc&limit=${limit}`);
  const people = await peopleMap(req);
  res.json({
    messages: rows.reverse().map((m) => ({ ...m, senderName: people[m.sender_id] ? people[m.sender_id].full_name : 'Former member', mine: m.sender_id === req.session.user.id })),
    nextCursor: rows.length === limit ? rows[rows.length - 1].created_at : null,
  });
}));

router.post('/conversations/:id/messages', limitMiddleware(LIMITS.message, (req) => req.session.user.id), wrap(async (req, res) => {
  const conv = await ensureConversation(req, req.params.id);
  const body = text((req.body || {}).body, { min: 1, max: 2000, field: 'Message' });
  const rows = await rest.insert(req.session.token, 'messages', {
    conversation_id: conv.id, workspace_id: conv.workspace_id, sender_id: req.session.user.id, body,
  }, 'id,body,created_at');
  res.status(201).json(rows[0]);
}));

router.post('/conversations/:id/read', wrap(async (req, res) => {
  if (!isUuid(req.params.id)) throw bad('Invalid conversation.');
  const count = await rest.rpc(req.session.token, 'mark_conversation_read', { p_conv: req.params.id });
  res.json({ marked: count });
}));

module.exports = router;
