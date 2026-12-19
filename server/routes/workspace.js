const express = require('express');
const { rest, call, ApiError } = require('../supabase');
const { requireSession } = require('../session');
const { requireWorkspace, requirePerm } = require('../middleware/workspace');
const { wrap } = require('../utils/async');
const { text, bad, isUuid } = require('../validate');
const { limitMiddleware, LIMITS, ip } = require('../security/rate-limit');
const { loadContext, can } = require('../db');

const router = express.Router();
router.use(requireSession);

const PERMISSION_KEYS = ['dashboard', 'team_management', 'employee_profiles', 'task_management', 'task_creation', 'task_assignment',
  'task_approval', 'messages', 'reports', 'analytics', 'departments', 'organization', 'notifications', 'settings',
  'invitation_codes', 'permission_management', 'audit_log'];
const LEVELS = ['none', 'view', 'create', 'edit', 'manage'];

// Session context for the UI: company, my role, title, department and permission levels.
router.get('/me', wrap(async (req, res) => {
  const ctx = await loadContext(req);
  if (!ctx) return res.json({ workspace: null });
  const ws = (await rest.get(req.session.token, `workspaces?select=id,name,owner_id&id=eq.${ctx.workspaceId}`))[0];
  res.json({
    workspace: { id: ws.id, name: ws.name, isOwner: ctx.me.role === 'owner' },
    membership: { role: ctx.me.role, status: ctx.me.status, jobTitle: ctx.me.job_title, jobTitleId: ctx.me.job_title_id, department: ctx.me.department, departmentId: ctx.me.department_id, isLeader: ctx.me.is_leader, joinedAt: ctx.me.joined_at },
    permissions: ctx.perms,
    user: req.session.user,
  });
}));

router.use(requireWorkspace);

router.get('/settings', wrap(async (req, res) => {
  res.json((await rest.get(req.session.token, `workspace_settings?select=*&workspace_id=eq.${req.workspaceId}`))[0] || null);
}));

router.patch('/settings', requirePerm('settings', 'edit'), wrap(async (req, res) => {
  const rule = (req.body || {}).completionRule;
  if (!['all_assignees', 'any_assignee'].includes(rule)) throw bad('Choose a valid completion rule.');
  const rows = await rest.update(req.session.token, `workspace_settings?workspace_id=eq.${req.workspaceId}`, { completion_rule: rule });
  res.json(rows[0]);
}));

// Full directory with email addresses. Only for owners and viewers with team management view.
router.get('/directory', requirePerm('team_management', 'view'), wrap(async (req, res) => {
  const rows = await rest.rpc(req.session.token, 'team_directory', { p_ws: req.workspaceId });
  const people = await rest.rpc(req.session.token, 'workspace_people', { p_ws: req.workspaceId });
  const avatars = Object.fromEntries(people.map((p) => [p.user_id, !!p.avatar_path]));
  res.json(rows.map((r) => ({ ...r, hasAvatar: !!avatars[r.user_id] })));
}));

// Colleagues for messaging, assignment pickers and task cards. No emails, no roles.
router.get('/people', wrap(async (req, res) => {
  res.json(await rest.rpc(req.session.token, 'workspace_people', { p_ws: req.workspaceId }));
}));

router.get('/titles', wrap(async (req, res) => {
  res.json(await rest.get(req.session.token, `job_titles?select=id,name&workspace_id=eq.${req.workspaceId}&order=name.asc`));
}));

router.post('/titles', requirePerm('team_management', 'edit'), wrap(async (req, res) => {
  const name = text((req.body || {}).name, { min: 1, max: 80, field: 'Job title' });
  const rows = await rest.insert(req.session.token, 'job_titles', { workspace_id: req.workspaceId, name }, 'id,name');
  res.status(201).json(rows[0]);
}));

router.patch('/titles/:id', requirePerm('team_management', 'edit'), wrap(async (req, res) => {
  if (!isUuid(req.params.id)) throw bad('Invalid job title.');
  const name = text((req.body || {}).name, { min: 1, max: 80, field: 'Job title' });
  const rows = await rest.update(req.session.token, `job_titles?id=eq.${req.params.id}`, { name });
  if (!rows.length) throw new ApiError(404, 'Job title not found.');
  res.json(rows[0]);
}));

router.delete('/titles/:id', requirePerm('team_management', 'edit'), wrap(async (req, res) => {
  if (!isUuid(req.params.id)) throw bad('Invalid job title.');
  await rest.remove(req.session.token, `job_titles?id=eq.${req.params.id}`);
  res.json({ ok: true });
}));

router.patch('/members/:userId/title', wrap(async (req, res) => {
  if (!isUuid(req.params.userId)) throw bad('Invalid person.');
  const titleId = (req.body || {}).titleId || null;
  if (titleId !== null && !isUuid(titleId)) throw bad('Invalid job title.');
  await rest.rpc(req.session.token, 'set_job_title', { p_ws: req.workspaceId, p_user: req.params.userId, p_title: titleId });
  res.json({ ok: true });
}));

router.patch('/members/:userId/role', wrap(async (req, res) => {
  if (!isUuid(req.params.userId)) throw bad('Invalid person.');
  await rest.rpc(req.session.token, 'set_member_role', { p_ws: req.workspaceId, p_user: req.params.userId, p_role: (req.body || {}).role });
  res.json({ ok: true });
}));

router.patch('/members/:userId/status', wrap(async (req, res) => {
  if (!isUuid(req.params.userId)) throw bad('Invalid person.');
  await rest.rpc(req.session.token, 'set_member_status', { p_ws: req.workspaceId, p_user: req.params.userId, p_status: (req.body || {}).status });
  res.json({ ok: true });
}));

router.patch('/members/:userId/department', wrap(async (req, res) => {
  if (!isUuid(req.params.userId)) throw bad('Invalid person.');
  const dept = (req.body || {}).departmentId || null;
  if (dept !== null && !isUuid(dept)) throw bad('Invalid department.');
  await rest.rpc(req.session.token, 'set_member_department', { p_ws: req.workspaceId, p_user: req.params.userId, p_dept: dept, p_leader: !!(req.body || {}).leader });
  res.json({ ok: true });
}));

// Ownership transfer requires typing the company name, plus the explicit RPC rule.
router.post('/transfer-ownership', wrap(async (req, res) => {
  const { userId, confirm } = req.body || {};
  if (!isUuid(userId)) throw bad('Choose the new owner.');
  const ws = (await rest.get(req.session.token, `workspaces?select=name&id=eq.${req.workspaceId}`))[0];
  if (!ws || confirm !== ws.name) throw bad('Type the exact company name to confirm the ownership transfer.');
  await rest.rpc(req.session.token, 'transfer_ownership', { p_ws: req.workspaceId, p_user: userId });
  res.json({ ok: true });
}));

router.get('/departments', wrap(async (req, res) => {
  res.json(await rest.get(req.session.token, `departments?select=id,name&workspace_id=eq.${req.workspaceId}&order=name.asc`));
}));

router.post('/departments', requirePerm('departments', 'edit'), wrap(async (req, res) => {
  const name = text((req.body || {}).name, { min: 1, max: 80, field: 'Department name' });
  res.status(201).json((await rest.insert(req.session.token, 'departments', { workspace_id: req.workspaceId, name }, 'id,name'))[0]);
}));

router.delete('/departments/:id', requirePerm('departments', 'edit'), wrap(async (req, res) => {
  if (!isUuid(req.params.id)) throw bad('Invalid department.');
  await rest.remove(req.session.token, `departments?id=eq.${req.params.id}`);
  res.json({ ok: true });
}));

router.get('/grants', requirePerm('permission_management', 'view'), wrap(async (req, res) => {
  res.json(await rest.get(req.session.token, `membership_permissions?select=user_id,permission_key,level,scope,department_id,created_at&workspace_id=eq.${req.workspaceId}`));
}));

router.post('/grants', requirePerm('permission_management', 'manage'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!isUuid(b.userId)) throw bad('Choose a person.');
  if (!PERMISSION_KEYS.includes(b.permission)) throw bad('Choose a valid permission.');
  if (!LEVELS.includes(b.level)) throw bad('Choose a valid level.');
  const scope = b.scope === 'department' ? 'department' : 'workspace';
  if (scope === 'department' && !isUuid(b.departmentId)) throw bad('Choose a department.');
  const result = await rest.rpc(req.session.token, 'grant_permission', {
    p_ws: req.workspaceId, p_user: b.userId, p_key: b.permission, p_level: b.level, p_scope: scope,
    p_dept: scope === 'department' ? b.departmentId : null,
  });
  res.json(result);
}));

router.get('/invite', requirePerm('invitation_codes', 'view'), wrap(async (req, res) => {
  const rows = await rest.get(req.session.token, `invitation_codes?select=code_hint,created_at,expires_at,max_uses,uses_count,revoked_at&workspace_id=eq.${req.workspaceId}&revoked_at=is.null&order=created_at.desc&limit=1`);
  res.json(rows[0] || null);
}));

// The raw code is returned exactly once here. Only its hash is kept in the database.
router.post('/invite/rotate', limitMiddleware(LIMITS.signup, (req) => req.session.user.id), wrap(async (req, res) => {
  const code = await rest.rpc(req.session.token, 'rotate_invite_code', { p_ws: req.workspaceId });
  res.json({ code, hint: code.slice(-4), shownOnce: true });
}));

router.post('/invite/revoke', wrap(async (req, res) => {
  await rest.rpc(req.session.token, 'revoke_invite_code', { p_ws: req.workspaceId });
  res.json({ ok: true });
}));

router.get('/audit', requirePerm('audit_log', 'view'), wrap(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const before = req.query.before && /^\d+$/.test(req.query.before) ? `&id=lt.${req.query.before}` : '';
  const rows = await rest.get(req.session.token, `audit_logs?select=id,actor_id,target_id,event,meta,created_at&workspace_id=eq.${req.workspaceId}${before}&order=id.desc&limit=${limit}`);
  const people = Object.fromEntries((await rest.rpc(req.session.token, 'workspace_people', { p_ws: req.workspaceId })).map((p) => [p.user_id, p.full_name]));
  res.json(rows.map((r) => ({ ...r, actor_name: people[r.actor_id] || null, target_name: people[r.target_id] || null })));
}));

router.get('/dashboards', requirePerm('analytics', 'view'), wrap(async (req, res) => {
  res.json(await rest.get(req.session.token, `saved_dashboards?select=id,name,layout,updated_at&workspace_id=eq.${req.workspaceId}&order=name.asc`));
}));

router.put('/dashboards/:name', requirePerm('analytics', 'view'), wrap(async (req, res) => {
  const name = text(req.params.name, { min: 1, max: 80, field: 'Dashboard name' });
  const layout = (req.body || {}).layout;
  if (!Array.isArray(layout) || layout.length > 30) throw bad('Layout must be a list of up to 30 widgets.');
  const user = req.session.user.id;
  const body = JSON.stringify([{ workspace_id: req.workspaceId, user_id: user, name, layout }]);
  const rows = await call(`/rest/v1/saved_dashboards?on_conflict=workspace_id,user_id,name&select=id,name,layout`, {
    method: 'POST', token: req.session.token, body: JSON.parse(body),
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  res.json(rows[0]);
}));

module.exports = router;
