// Handlers for /api/v1 endpoints that have no legacy route. They do not add business rules:
// every change calls a SQL function the legacy API already uses (or a new one in migration 003),
// and every read goes through the caller's own RLS-protected token.
const crypto = require('crypto');
const { auth, rest, storage, ApiError } = require('../supabase');
const { loadContext, peopleMap, can } = require('../db');
const { text, bad, isUuid, uuidList, isRealDate } = require('../validate');
const { parseEvidence, safeFileName } = require('../avatar');

const LEVELS = ['none', 'view', 'create', 'edit', 'manage'];
const SCOPES = ['workspace', 'department'];
const CADENCES = ['daily', 'weekly', 'monthly'];
const COMPLETION = ['all_assignees', 'any_assignee'];
const MEMBER_ROLES = ['manager', 'employee'];
const MEMBER_STATUSES = ['active', 'suspended'];
const REQUIRED_LEGAL = ['terms', 'privacy'];
const INVITE_CODE = /^E2M-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const PERMISSION_KEY = /^[a-z_]{2,40}$/;
const MAX_PAGE = 100;
const MAX_CONVERSATION_FILE = 2 * 1024 * 1024;

const bodyOf = (req) => (req.body && typeof req.body === 'object' ? req.body : {});
const idOrThrow = (value, label) => {
  if (!isUuid(value)) throw bad(`${label} is invalid.`);
  return value;
};
const uidOf = (req) => req.session.user.id;

function page(req, fallback = 50) {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || fallback, 1), MAX_PAGE);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  return { limit, offset };
}

// Sends an array with pagination in meta. The envelope reads res.locals.v1Shape.
function sendList(res, items, meta = {}) {
  res.locals.v1Shape = () => ({ data: items, meta });
  res.json(items);
}

async function profileOf(req) {
  return (await rest.get(req.session.token, `profiles?select=full_name,avatar_path&id=eq.${uidOf(req)}`))[0] || null;
}

function requirePermissionManagement(req) {
  if (!can(req.ctx, 'permission_management', 'view')) throw new ApiError(403, 'You do not have permission to do that.');
}

// ---------------- Account and onboarding ----------------

async function requestAccountDeletion(req, res) {
  const token = req.session.token;
  const pending = await rest.get(token,
    `account_deletion_requests?select=id,requested_at,status&user_id=eq.${uidOf(req)}&status=eq.pending&limit=1`);
  if (pending.length) return res.json({ alreadyRequested: true, request: pending[0] });
  const rows = await rest.insert(token, 'account_deletion_requests', { user_id: uidOf(req) }, 'id,requested_at,status');
  res.status(201).json({ alreadyRequested: false, request: rows[0] });
}

async function onboardingStatus(req, res) {
  const token = req.session.token;
  const [account, profile, legal, ctx] = await Promise.all([
    auth.user(token),
    profileOf(req),
    rest.get(token, `legal_acceptances?select=document&user_id=eq.${uidOf(req)}`),
    loadContext(req),
  ]);
  const accepted = [...new Set(legal.map((row) => row.document))];
  const steps = {
    emailConfirmed: !!account.email_confirmed_at,
    photoUploaded: !!(profile && profile.avatar_path),
    legalAccepted: REQUIRED_LEGAL.every((doc) => accepted.includes(doc)),
    hasCompany: !!ctx,
  };
  let nextStep = 'complete';
  if (!steps.emailConfirmed) nextStep = 'confirm_email';
  else if (!steps.photoUploaded) nextStep = 'upload_photo';
  else if (!steps.legalAccepted) nextStep = 'accept_legal';
  else if (!steps.hasCompany) nextStep = 'create_or_join_company';
  res.json({
    steps, nextStep, legalDocuments: accepted,
    companyRole: ctx ? ctx.me.role : null,
    membershipStatus: ctx ? ctx.me.status : null,
  });
}

async function completeOwnerOnboarding(req, res) {
  const companyName = text(bodyOf(req).companyName, { min: 2, max: 120, field: 'Company name' });
  const profile = await profileOf(req);
  if (!profile || !profile.avatar_path) throw bad('Upload a profile photo before creating a company.');
  const workspaceId = await rest.rpc(req.session.token, 'complete_company_onboarding', { p_name: companyName });
  res.json({ workspaceId });
}

async function joinWithCode(req, res) {
  const code = String(bodyOf(req).inviteCode || '').replace(/\s+/g, '').toUpperCase();
  if (!INVITE_CODE.test(code)) throw bad('Enter the company invitation code exactly as your manager sent it.');
  const profile = await profileOf(req);
  if (!profile || !profile.avatar_path) throw bad('Upload a profile photo before joining a company.');
  const workspaceId = await rest.rpc(req.session.token, 'join_workspace_with_code', { p_code: code });
  res.json({ workspaceId, joined: true });
}

// ---------------- Workspace ----------------

async function getWorkspace(req, res) {
  const token = req.session.token;
  const [ws] = await rest.get(token, `workspaces?select=id,name,created_at&id=eq.${req.workspaceId}`);
  const [settings] = await rest.get(token,
    `workspace_settings?select=completion_rule,timezone&workspace_id=eq.${req.workspaceId}`);
  res.json({
    id: req.workspaceId,
    name: ws ? ws.name : null,
    createdAt: ws ? ws.created_at : null,
    completionRule: settings ? settings.completion_rule : null,
    timezone: settings ? settings.timezone : null,
    yourRole: req.ctx.me.role,
  });
}

async function updateWorkspace(req, res) {
  const b = bodyOf(req);
  if (b.name === undefined && b.completionRule === undefined) throw bad('Nothing to update.');
  const token = req.session.token;
  const applied = {};
  if (b.name !== undefined) {
    if (req.ctx.me.role !== 'owner') throw new ApiError(403, 'Only the workspace owner can rename the company.');
    applied.name = text(b.name, { min: 2, max: 120, field: 'Company name' });
    await rest.rpc(token, 'rename_workspace', { p_ws: req.workspaceId, p_name: applied.name });
  }
  if (b.completionRule !== undefined) {
    if (!COMPLETION.includes(b.completionRule)) throw bad('Choose a valid completion rule.');
    if (!can(req.ctx, 'settings', 'edit')) throw new ApiError(403, 'You do not have permission to do that.');
    const rows = await rest.update(token, `workspace_settings?workspace_id=eq.${req.workspaceId}`,
      { completion_rule: b.completionRule });
    if (!rows.length) throw new ApiError(403, 'You do not have permission to do that.');
    applied.completionRule = b.completionRule;
  }
  res.json(applied);
}

// ---------------- Members ----------------

async function listMembers(req, res) {
  const token = req.session.token;
  const people = await rest.rpc(token, 'workspace_people', { p_ws: req.workspaceId });
  const directory = can(req.ctx, 'team_management', 'view')
    ? await rest.rpc(token, 'team_directory', { p_ws: req.workspaceId }) : [];
  const emailBy = Object.fromEntries(directory.map((d) => [d.user_id, d.email]));
  const { limit, offset } = page(req);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 80) : '';
  const matching = people.filter((p) => !q || String(p.full_name || '').toLowerCase().includes(q));
  const items = matching.slice(offset, offset + limit).map((p) => ({
    memberId: p.user_id, name: p.full_name, hasPhoto: !!p.avatar_path, email: emailBy[p.user_id] ?? null,
  }));
  sendList(res, items, { total: matching.length, limit, offset });
}

// memberId is the person's account id (the same id legacy /members/:userId routes use).
async function loadMember(req, userId) {
  const token = req.session.token;
  const ws = req.workspaceId;
  const person = (await rest.rpc(token, 'workspace_people', { p_ws: ws })).find((p) => p.user_id === userId);
  if (!person) throw new ApiError(404, 'That person could not be found.');
  const dir = can(req.ctx, 'team_management', 'view')
    ? (await rest.rpc(token, 'team_directory', { p_ws: ws })).find((d) => d.user_id === userId) : null;
  // Membership rows are visible to team viewers only (RLS). Others see name and photo flag.
  const [m] = await rest.get(token,
    `workspace_members?select=security_role,status,job_title_id,joined_at&user_id=eq.${userId}&workspace_id=eq.${ws}`);
  const [dept] = await rest.get(token,
    `department_members?select=department_id,is_leader&user_id=eq.${userId}&workspace_id=eq.${ws}`);
  return {
    memberId: userId,
    name: person.full_name,
    hasPhoto: !!person.avatar_path,
    email: dir ? dir.email : null,
    role: m ? m.security_role : null,
    status: m ? m.status : null,
    jobTitleId: m ? m.job_title_id : null,
    joinedAt: m ? m.joined_at : null,
    departmentId: dept ? dept.department_id : null,
    isLeader: dept ? !!dept.is_leader : false,
  };
}

async function getMember(req, res) {
  res.json(await loadMember(req, idOrThrow(req.params.memberId, 'Person')));
}

// Same SQL functions the legacy /members/:userId/* routes call. Each field is optional.
async function updateMember(req, res) {
  const userId = idOrThrow(req.params.memberId, 'Person');
  const token = req.session.token;
  const ws = req.workspaceId;
  const b = bodyOf(req);
  const known = ['role', 'jobTitleId', 'departmentId', 'isLeader', 'status'];
  if (!known.some((k) => b[k] !== undefined)) throw bad('Nothing to update.');

  if (b.role !== undefined) {
    if (!MEMBER_ROLES.includes(b.role)) throw bad('Choose a valid role.');
    await rest.rpc(token, 'set_member_role', { p_ws: ws, p_user: userId, p_role: b.role });
  }
  if (b.jobTitleId !== undefined) {
    const title = b.jobTitleId === null ? null : idOrThrow(b.jobTitleId, 'Job title');
    await rest.rpc(token, 'set_job_title', { p_ws: ws, p_user: userId, p_title: title });
  }
  if (b.departmentId !== undefined || b.isLeader !== undefined) {
    const current = await loadMember(req, userId);
    const dept = b.departmentId !== undefined
      ? (b.departmentId === null ? null : idOrThrow(b.departmentId, 'Department')) : current.departmentId;
    const leader = b.isLeader !== undefined ? b.isLeader === true : current.isLeader;
    await rest.rpc(token, 'set_member_department', { p_ws: ws, p_user: userId, p_dept: dept, p_leader: leader });
  }
  if (b.status !== undefined) {
    if (!MEMBER_STATUSES.includes(b.status)) throw bad('Choose a valid status.');
    await rest.rpc(token, 'set_member_status', { p_ws: ws, p_user: userId, p_status: b.status });
  }
  res.json(await loadMember(req, userId));
}

const setStatus = (status) => async (req, res) => {
  const userId = idOrThrow(req.params.memberId, 'Person');
  await rest.rpc(req.session.token, 'set_member_status', { p_ws: req.workspaceId, p_user: userId, p_status: status });
  res.json(await loadMember(req, userId));
};

async function setCustomRole(req, res) {
  const userId = idOrThrow(req.params.memberId, 'Person');
  const roleId = bodyOf(req).roleId === undefined ? undefined : bodyOf(req).roleId;
  if (roleId === undefined) throw bad('Choose a role, or null to clear it.');
  if (roleId !== null) idOrThrow(roleId, 'Role');
  await rest.rpc(req.session.token, 'set_member_custom_role', { p_ws: req.workspaceId, p_user: userId, p_role: roleId });
  res.json({ ok: true, memberId: userId, roleId });
}

async function renameDepartment(req, res) {
  const id = idOrThrow(req.params.departmentId, 'Department');
  const name = text(bodyOf(req).name, { min: 1, max: 80, field: 'Department name' });
  const rows = await rest.update(req.session.token,
    `departments?id=eq.${id}&workspace_id=eq.${req.workspaceId}`, { name });
  if (!rows.length) throw new ApiError(403, 'You do not have permission to change this department.');
  res.json(rows[0]);
}

// ---------------- Roles and permissions ----------------

async function permissionCatalog(req, res) {
  const token = req.session.token;
  const [permissions, systemRoles] = await Promise.all([
    rest.get(token, 'permissions?select=key,category,label&order=category.asc,label.asc'),
    rest.get(token, 'roles?select=key,label'),
  ]);
  res.json({ permissions, levels: LEVELS, scopes: SCOPES, systemRoles, yourPermissions: req.ctx.perms });
}

async function listRoles(req, res) {
  requirePermissionManagement(req);
  const token = req.session.token;
  const ws = req.workspaceId;
  const [roles, grants] = await Promise.all([
    rest.get(token, `workspace_roles?select=id,name,description,created_at,updated_at&workspace_id=eq.${ws}&order=name.asc`),
    rest.get(token, `workspace_role_permissions?select=role_id,permission_key,level&workspace_id=eq.${ws}`),
  ]);
  const byRole = {};
  for (const g of grants) {
    if (!byRole[g.role_id]) byRole[g.role_id] = {};
    byRole[g.role_id][g.permission_key] = g.level;
  }
  res.json(roles.map((r) => ({ ...r, permissions: byRole[r.id] || {} })));
}

async function createRole(req, res) {
  const b = bodyOf(req);
  const name = text(b.name, { min: 2, max: 80, field: 'Role name' });
  const description = b.description ? text(b.description, { max: 500, field: 'Description' }) : '';
  const id = await rest.rpc(req.session.token, 'upsert_workspace_role',
    { p_ws: req.workspaceId, p_id: null, p_name: name, p_description: description });
  res.status(201).json({ id, name, description });
}

async function updateRole(req, res) {
  const id = idOrThrow(req.params.roleId, 'Role');
  const token = req.session.token;
  const b = bodyOf(req);
  const [current] = await rest.get(token,
    `workspace_roles?select=name,description&id=eq.${id}&workspace_id=eq.${req.workspaceId}`);
  if (!current) throw new ApiError(404, 'That role could not be found.');
  const name = b.name !== undefined ? text(b.name, { min: 2, max: 80, field: 'Role name' }) : current.name;
  const description = b.description !== undefined
    ? (b.description ? text(b.description, { max: 500, field: 'Description' }) : '') : current.description;
  await rest.rpc(token, 'upsert_workspace_role', { p_ws: req.workspaceId, p_id: id, p_name: name, p_description: description });
  res.json({ id, name, description });
}

async function deleteRole(req, res) {
  const id = idOrThrow(req.params.roleId, 'Role');
  await rest.rpc(req.session.token, 'delete_workspace_role', { p_ws: req.workspaceId, p_role: id });
  res.json({ ok: true });
}

async function setRolePermission(req, res) {
  const roleId = idOrThrow(req.params.roleId, 'Role');
  const key = req.params.permissionKey;
  if (!PERMISSION_KEY.test(key)) throw bad('Choose a valid permission.');
  const b = bodyOf(req);
  if (b.level === undefined) throw bad('Choose a level, or null to remove this permission from the role.');
  if (b.level !== null && !LEVELS.includes(b.level)) throw bad('Choose a valid level.');
  await rest.rpc(req.session.token, 'set_role_permission',
    { p_ws: req.workspaceId, p_role: roleId, p_key: key, p_level: b.level });
  res.json({ ok: true, permissionKey: key, level: b.level });
}

// ---------------- Tasks ----------------

async function listTaskUpdates(req, res) {
  const taskId = idOrThrow(req.params.taskId, 'Task');
  const { limit, offset } = page(req);
  const rows = await rest.get(req.session.token,
    `task_activity?select=id,actor_id,event,meta,created_at&task_id=eq.${taskId}&order=created_at.desc&limit=${limit}&offset=${offset}`);
  const people = await peopleMap(req);
  const items = rows.map((r) => ({
    ...r,
    actorName: r.actor_id ? (people[r.actor_id] ? people[r.actor_id].full_name : 'Former member') : 'System',
  }));
  sendList(res, items, { limit, offset });
}

async function listComments(req, res) {
  const taskId = idOrThrow(req.params.taskId, 'Task');
  const rows = await rest.get(req.session.token,
    `task_comments?select=id,author_id,body,created_at&task_id=eq.${taskId}&order=created_at.asc&limit=200`);
  const people = await peopleMap(req);
  sendList(res, rows.map((c) => ({
    ...c, authorName: people[c.author_id] ? people[c.author_id].full_name : 'Former member',
  })));
}

async function listAttachments(req, res) {
  const taskId = idOrThrow(req.params.taskId, 'Task');
  // storage_path is internal: the file is only reachable through a signed URL route.
  const rows = await rest.get(req.session.token,
    `task_evidence?select=id,kind,content,file_name,size_bytes,mime_type,uploaded_by,created_at&task_id=eq.${taskId}&order=created_at.asc&limit=200`);
  const people = await peopleMap(req);
  sendList(res, rows.map((e) => ({
    ...e, uploaderName: people[e.uploaded_by] ? people[e.uploaded_by].full_name : 'Former member',
  })));
}

async function addAssignees(req, res) {
  const taskId = idOrThrow(req.params.taskId, 'Task');
  const ids = uuidList(bodyOf(req).memberIds, 50);
  if (!ids.length) throw bad('Choose at least one person to assign.');
  const added = await rest.rpc(req.session.token, 'add_task_assignees', { p_task: taskId, p_users: ids });
  res.status(201).json({ added });
}

// Review decisions map onto the same transition function the legacy API uses.
function reviewBody(req, res, next) {
  const decision = bodyOf(req).decision;
  if (decision !== 'approve' && decision !== 'request_changes') {
    return next(bad('Choose approve or request changes.'));
  }
  const feedback = bodyOf(req).feedback;
  req.body = {
    action: decision,
    feedback: feedback === undefined ? undefined : String(feedback).slice(0, 2000),
  };
  next();
}

// A person updating their own progress: the caller's id becomes the assignment in the path.
function ownAssignment(req, res, next) {
  req.params.memberId = uidOf(req);
  next();
}
function progressBody(req, res, next) {
  req.body = { action: 'progress', progress: bodyOf(req).progress };
  next();
}

function requireReadTrue(req, res, next) {
  if (bodyOf(req).read !== true) return next(bad('Set read to true to mark a notification as read.'));
  next();
}

// ---------------- Recurring task rules ----------------

function ruleFields(b, partial) {
  const out = {};
  if (!partial || b.templateId !== undefined) out.template_id = idOrThrow(b.templateId, 'Template');
  if (!partial || b.cadence !== undefined) {
    if (!CADENCES.includes(b.cadence)) throw bad('Choose daily, weekly or monthly.');
    out.cadence = b.cadence;
  }
  if (!partial || b.nextRunOn !== undefined) {
    if (!isRealDate(b.nextRunOn)) throw bad('Next run date must be a real calendar date (YYYY-MM-DD).');
    out.next_run_on = b.nextRunOn;
  }
  if (!partial || b.active !== undefined) out.active = b.active !== false;
  return out;
}

const RULE_COLS = 'id,template_id,cadence,next_run_on,active,created_at,updated_at';

async function listRecurrence(req, res) {
  res.json(await rest.get(req.session.token,
    `task_recurrence_rules?select=${RULE_COLS}&workspace_id=eq.${req.workspaceId}&order=created_at.desc&limit=200`));
}

async function createRecurrence(req, res) {
  const fields = ruleFields(bodyOf(req), false);
  const rows = await rest.insert(req.session.token, 'task_recurrence_rules',
    { ...fields, workspace_id: req.workspaceId, created_by: uidOf(req) }, RULE_COLS);
  res.status(201).json(rows[0]);
}

async function updateRecurrence(req, res) {
  const id = idOrThrow(req.params.ruleId, 'Rule');
  const fields = ruleFields(bodyOf(req), true);
  if (!Object.keys(fields).length) throw bad('Nothing to update.');
  const rows = await rest.update(req.session.token,
    `task_recurrence_rules?id=eq.${id}&workspace_id=eq.${req.workspaceId}`,
    { ...fields, updated_at: new Date().toISOString() });
  if (!rows.length) throw new ApiError(404, 'That rule could not be found.');
  res.json(rows[0]);
}

async function deleteRecurrence(req, res) {
  const id = idOrThrow(req.params.ruleId, 'Rule');
  const rows = await rest.remove(req.session.token,
    `task_recurrence_rules?id=eq.${id}&workspace_id=eq.${req.workspaceId}&select=id`);
  if (!rows.length) throw new ApiError(404, 'That rule could not be found.');
  res.json({ ok: true });
}

// ---------------- Reports ----------------

async function reportCatalog(req, res) {
  const reports = [
    { id: 'tasks-csv', name: 'Tasks export (CSV)', href: '/api/v1/reports/tasks.csv', permission: 'reports', level: 'view' },
    { id: 'department-analytics', name: 'Department analytics', href: '/api/v1/analytics/departments', permission: 'analytics', level: 'view' },
  ].filter((r) => can(req.ctx, r.permission, r.level))
    .map(({ permission, level, ...r }) => r);
  res.json(reports);
}

// ---------------- Conversations ----------------

async function listConversationMembers(req, res) {
  const cid = idOrThrow(req.params.conversationId, 'Conversation');
  const rows = await rest.get(req.session.token, `conversation_members?select=user_id&conversation_id=eq.${cid}`);
  const people = await peopleMap(req);
  sendList(res, rows.map((r) => ({
    memberId: r.user_id, name: people[r.user_id] ? people[r.user_id].full_name : 'Former member',
  })));
}

async function addConversationMembers(req, res) {
  const cid = idOrThrow(req.params.conversationId, 'Conversation');
  const ids = uuidList(bodyOf(req).memberIds, 49);
  if (!ids.length) throw bad('Choose at least one person to add.');
  for (const userId of ids) {
    await rest.rpc(req.session.token, 'add_conversation_member', { p_conv: cid, p_user: userId });
  }
  res.json({ added: ids.length });
}

async function leaveConversation(req, res) {
  const cid = idOrThrow(req.params.conversationId, 'Conversation');
  await rest.rpc(req.session.token, 'leave_conversation', { p_conv: cid });
  res.json({ ok: true });
}

async function listConversationAttachments(req, res) {
  const cid = idOrThrow(req.params.conversationId, 'Conversation');
  const rows = await rest.get(req.session.token,
    `message_attachments?select=id,file_name,mime_type,size_bytes,uploaded_by,created_at&conversation_id=eq.${cid}&order=created_at.desc&limit=100`);
  const people = await peopleMap(req);
  sendList(res, rows.map((a) => ({
    ...a, uploaderName: people[a.uploaded_by] ? people[a.uploaded_by].full_name : 'Former member',
  })));
}

async function uploadConversationAttachment(req, res) {
  const cid = idOrThrow(req.params.conversationId, 'Conversation');
  const b = bodyOf(req);
  const file = parseEvidence(b.dataUrl);
  if (file.bytes.length > MAX_CONVERSATION_FILE) throw bad('Files must be 2 MB or smaller.');
  const name = safeFileName(b.fileName);
  const token = req.session.token;
  const allowed = await rest.rpc(token, 'can_upload_conversation_attachment', { p_conv: cid });
  if (!allowed) throw new ApiError(403, 'You do not have permission to add files to this conversation.');
  const path = `${cid}/${crypto.randomBytes(10).toString('hex')}.${file.ext}`;
  await storage.upload(null, 'conversation-files', path, file.bytes, file.mime, true);
  try {
    const rows = await rest.insert(token, 'message_attachments', {
      conversation_id: cid, workspace_id: req.workspaceId, uploaded_by: uidOf(req),
      storage_path: path, file_name: name, mime_type: file.mime, size_bytes: file.bytes.length,
    }, 'id,file_name,mime_type,size_bytes,created_at');
    res.status(201).json(rows[0]);
  } catch (err) {
    // Not allowed to attach here: do not leave an orphaned object behind.
    await storage.remove(null, 'conversation-files', [path], true).catch(() => {});
    throw err;
  }
}

async function conversationAttachmentUrl(req, res) {
  const cid = idOrThrow(req.params.conversationId, 'Conversation');
  const aid = idOrThrow(req.params.attachmentId, 'Attachment');
  const token = req.session.token;
  const [row] = await rest.get(token,
    `message_attachments?select=storage_path,file_name&id=eq.${aid}&conversation_id=eq.${cid}`);
  if (!row) throw new ApiError(404, 'That file could not be found.');
  const url = await storage.signedUrl(token, 'conversation-files', row.storage_path, 300);
  if (!url) throw new ApiError(404, 'That file could not be found.');
  res.json({ url, fileName: row.file_name, expiresIn: 300 });
}


// GET /api/v1/me and /api/v1/auth/me. Shape required by public/shared/app-shell.js and auth.js:
// { user, profile, membership, permissions }. membership is null when the account has no company yet,
// which sends the browser to onboarding. Same session, same context loader and same RLS-scoped profile
// read as the legacy /api/me route.
async function currentUser(req, res) {
  const { rest } = require('../supabase');
  const { loadContext } = require('../db');
  const ctx = await loadContext(req);
  const profile = (await rest.get(req.session.token, `profiles?select=id,email,full_name,avatar_path&id=eq.${req.session.user.id}`))[0] || null;
  const user = {
    id: req.session.user.id,
    email: req.session.user.email || (profile && profile.email) || '',
    fullName: profile ? profile.full_name : '',
  };
  res.json({
    user,
    profile,
    membership: ctx ? {
      role: ctx.me.role,
      status: ctx.me.status,
      jobTitle: ctx.me.job_title || null,
      department: ctx.me.department || null,
      departmentId: ctx.me.department_id || null,
      isLeader: !!ctx.me.is_leader,
      workspace: { id: ctx.workspaceId, name: ctx.me.name },
    } : null,
    permissions: ctx ? ctx.perms : {},
  });
}

module.exports = {
  currentUser,
  requestAccountDeletion, onboardingStatus, completeOwnerOnboarding, joinWithCode,
  getWorkspace, updateWorkspace,
  listMembers, getMember, updateMember, setStatus, setCustomRole, renameDepartment,
  permissionCatalog, listRoles, createRole, updateRole, deleteRole, setRolePermission,
  listTaskUpdates, listComments, listAttachments, addAssignees, reviewBody, ownAssignment, progressBody,
  requireReadTrue,
  listRecurrence, createRecurrence, updateRecurrence, deleteRecurrence,
  reportCatalog,
  listConversationMembers, addConversationMembers, leaveConversation,
  listConversationAttachments, uploadConversationAttachment, conversationAttachmentUrl,
};
