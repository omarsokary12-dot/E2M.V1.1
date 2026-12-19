// /api/v1 route table. Mounted at /api/v1 in server/app.js.
//
// Each route either forwards to an existing legacy route module (same guards, validation, SQL and RLS)
// or uses a v1 adapter when the legacy API has no equivalent. Legacy /api/* routes are unchanged.
// See docs/API-CONTRACT.md for the request/response contract and the compatibility rules.
const express = require('express');
const { requireSession } = require('../session');
const { requireWorkspace } = require('../middleware/workspace');
const { limitMiddleware, LIMITS } = require('../security/rate-limit');
const { wrap } = require('../utils/async');
const { forward } = require('./forward');
const A = require('./adapters');

const auth = require('../routes/auth');
const { router: system } = require('../routes/system');
const profile = require('../routes/profile');
const workspace = require('../routes/workspace');
const tasks = require('../routes/tasks');
const messages = require('../routes/messages');
const notifications = require('../routes/notifications');
const analytics = require('../routes/analytics');
const ai = require('../routes/ai');

const router = express.Router();
const session = [requireSession];
const scoped = [requireSession, requireWorkspace];
const byUser = (req) => req.session.user.id;

// ---- Public and account ----
router.get('/public/config', forward(system, { method: 'GET', to: '/config' }));
router.get('/health', forward(system, { method: 'GET', to: '/health' }));
router.get('/me', requireSession, wrap(A.currentUser));
// ---- Browser auth contract used by public/shared/auth.js (cookie session, no token in JS) ----
router.get('/auth/me', requireSession, wrap(A.currentUser));
router.post('/auth/signup', forward(auth, { method: 'POST', to: '/signup' }));
router.post('/auth/login', forward(auth, { method: 'POST', to: '/login' }));
router.post('/auth/logout', forward(auth, { method: 'POST', to: '/logout' }));
router.post('/auth/password/reset', forward(auth, { method: 'POST', to: '/password/reset' }));
router.post('/auth/password/recovery-session', forward(auth, { method: 'POST', to: '/password/recovery-session' }));
router.post('/auth/password/update', forward(auth, { method: 'POST', to: '/password/update' }));
router.patch('/me/profile', forward(profile, { method: 'PATCH', to: '/' }));
router.post('/me/avatar', forward(profile, { method: 'POST', to: '/avatar' }));
router.patch('/me/preferences', forward(notifications, { method: 'PUT', to: '/preferences' }));
router.post('/me/delete-request', ...session, wrap(A.requestAccountDeletion));
router.post('/legal/consent', forward(system, { method: 'POST', to: '/legal/accept' }));
router.get('/members/:memberId/avatar', forward(profile, { method: 'GET', to: '/avatar/:memberId' }));

// ---- Onboarding ----
router.get('/onboarding/status', ...session, wrap(A.onboardingStatus));
router.post('/onboarding/owner', ...session, wrap(A.completeOwnerOnboarding));
router.post('/onboarding/join', ...session, limitMiddleware(LIMITS.inviteCheck, byUser), wrap(A.joinWithCode));
router.get('/onboarding/owner-code', forward(auth, { method: 'GET', to: '/onboarding-code' }));

// ---- Workspace ----
router.get('/workspace', ...scoped, wrap(A.getWorkspace));
router.patch('/workspace', ...scoped, wrap(A.updateWorkspace));
router.get('/workspace/invitation', forward(workspace, { method: 'GET', to: '/invite' }));
router.post('/workspace/invitation/rotate', forward(workspace, { method: 'POST', to: '/invite/rotate' }));
router.post('/workspace/invitation/revoke', forward(workspace, { method: 'POST', to: '/invite/revoke' }));
router.get('/audit-log', forward(workspace, { method: 'GET', to: '/audit' }));

// ---- Members ----
router.get('/members', ...scoped, wrap(A.listMembers));
router.get('/members/:memberId', ...scoped, wrap(A.getMember));
router.patch('/members/:memberId', ...scoped, wrap(A.updateMember));
router.post('/members/:memberId/suspend', ...scoped, wrap(A.setStatus('suspended')));
router.post('/members/:memberId/restore', ...scoped, wrap(A.setStatus('active')));
router.put('/members/:memberId/custom-role', ...scoped, wrap(A.setCustomRole));
// The inner router replaces req.params while it matches, so the member id is kept in res.locals.
router.get('/members/:memberId/permissions', (req, res, next) => {
  res.locals.memberId = req.params.memberId;
  next();
}, forward(workspace, {
  method: 'GET', to: '/grants',
  shape: (body, req) => ({ data: body.filter((g) => g.user_id === req.res.locals.memberId) }),
}));
router.put('/members/:memberId/permissions/:permissionKey', forward(workspace, {
  method: 'POST', to: '/grants',
  body: (req) => ({
    userId: req.params.memberId,
    permission: req.params.permissionKey,
    level: (req.body || {}).level,
    scope: (req.body || {}).scope || 'workspace',
    departmentId: (req.body || {}).departmentId || null,
  }),
}));

// ---- Departments ----
router.get('/departments', forward(workspace, { method: 'GET', to: '/departments' }));
router.post('/departments', forward(workspace, { method: 'POST', to: '/departments' }));
router.patch('/departments/:departmentId', ...scoped, wrap(A.renameDepartment));
router.delete('/departments/:departmentId', forward(workspace, { method: 'DELETE', to: '/departments/:departmentId' }));

// ---- Roles and permissions ----
router.get('/permissions/catalog', ...scoped, wrap(A.permissionCatalog));
router.get('/roles', ...scoped, wrap(A.listRoles));
router.post('/roles', ...scoped, wrap(A.createRole));
router.patch('/roles/:roleId', ...scoped, wrap(A.updateRole));
router.delete('/roles/:roleId', ...scoped, wrap(A.deleteRole));
router.put('/roles/:roleId/permissions/:permissionKey', ...scoped, wrap(A.setRolePermission));

// ---- Tasks ----
router.get('/tasks', forward(tasks, {
  method: 'GET', to: '/',
  shape: (b) => ({ data: b.tasks, meta: { limit: b.limit, offset: b.offset } }),
}));
router.post('/tasks', forward(tasks, { method: 'POST', to: '/' }));
router.get('/reviews', forward(tasks, { method: 'GET', to: '/review-queue', shape: (b) => ({ data: b.items }) }));
router.get('/tasks/:taskId', forward(tasks, { method: 'GET', to: '/:taskId' }));
router.patch('/tasks/:taskId', forward(tasks, { method: 'PATCH', to: '/:taskId' }));
router.delete('/tasks/:taskId', forward(tasks, { method: 'DELETE', to: '/:taskId' }));
router.get('/tasks/:taskId/updates', ...scoped, wrap(A.listTaskUpdates));
router.post('/tasks/:taskId/updates', ...session, A.ownAssignment, A.progressBody,
  forward(tasks, { method: 'POST', to: '/:taskId/assignments/:memberId/actions' }));
router.post('/tasks/:taskId/assignees', ...scoped, wrap(A.addAssignees));
router.patch('/tasks/:taskId/assignees/:memberId', forward(tasks, {
  method: 'POST', to: '/:taskId/assignments/:memberId/actions',
}));
router.post('/tasks/:taskId/assignees/:memberId/review', A.reviewBody, forward(tasks, {
  method: 'POST', to: '/:taskId/assignments/:memberId/actions',
}));
router.get('/tasks/:taskId/comments', ...scoped, wrap(A.listComments));
router.post('/tasks/:taskId/comments', forward(tasks, { method: 'POST', to: '/:taskId/comments' }));
router.get('/tasks/:taskId/attachments', ...scoped, wrap(A.listAttachments));
// A body with dataUrl is a file upload; otherwise it is a note or https link.
const attachNote = forward(tasks, { method: 'POST', to: '/:taskId/evidence' });
const attachFile = forward(tasks, { method: 'POST', to: '/:taskId/evidence/file' });
router.post('/tasks/:taskId/attachments', (req, res, next) =>
  (req.body && req.body.dataUrl ? attachFile : attachNote)(req, res, next));
router.get('/tasks/:taskId/attachments/:attachmentId/url', forward(tasks, {
  method: 'GET', to: '/:taskId/evidence/:attachmentId/url',
}));
router.get('/tasks/:taskId/dependencies', forward(tasks, { method: 'GET', to: '/:taskId/dependencies' }));
router.post('/tasks/:taskId/dependencies', forward(tasks, { method: 'POST', to: '/:taskId/dependencies' }));
router.delete('/tasks/:taskId/dependencies/:dependsOnId', forward(tasks, {
  method: 'DELETE', to: '/:taskId/dependencies/:dependsOnId',
}));
router.get('/task-templates', forward(tasks, { method: 'GET', to: '/templates' }));
router.post('/task-templates', forward(tasks, { method: 'POST', to: '/templates' }));
router.delete('/task-templates/:templateId', forward(tasks, { method: 'DELETE', to: '/templates/:templateId' }));
router.get('/task-recurrence-rules', ...scoped, wrap(A.listRecurrence));
router.post('/task-recurrence-rules', ...scoped, wrap(A.createRecurrence));
router.patch('/task-recurrence-rules/:ruleId', ...scoped, wrap(A.updateRecurrence));
router.delete('/task-recurrence-rules/:ruleId', ...scoped, wrap(A.deleteRecurrence));

// ---- Dashboard, reports and analytics ----
router.get('/dashboard/summary', forward(analytics, { method: 'GET', to: '/' }));
router.get('/dashboard/widgets', forward(workspace, {
  method: 'GET', to: '/dashboards',
  shape: (list) => ({ data: ((list || []).find((d) => d.name === 'widgets') || { layout: [] }).layout }),
}));
router.put('/dashboard/widgets', forward(workspace, {
  method: 'PUT', to: '/dashboards/widgets', body: (req) => ({ layout: (req.body || {}).layout }),
}));
router.get('/analytics', forward(analytics, { method: 'GET', to: '/' }));
router.get('/analytics/departments', forward(analytics, { method: 'GET', to: '/departments' }));
router.get('/reports', ...scoped, wrap(A.reportCatalog));
router.get('/reports/tasks.csv', forward(analytics, { method: 'GET', to: '/export/tasks.csv' }));

// ---- Messaging ----
router.get('/conversations', forward(messages, {
  method: 'GET', to: '/conversations', shape: (b) => ({ data: b.conversations }),
}));
router.post('/conversations', forward(messages, { method: 'POST', to: '/conversations' }));
router.get('/conversations/:conversationId/messages', forward(messages, {
  method: 'GET', to: '/conversations/:conversationId/messages',
  shape: (b) => ({ data: b.messages, meta: { nextCursor: b.nextCursor } }),
}));
router.post('/conversations/:conversationId/messages', forward(messages, {
  method: 'POST', to: '/conversations/:conversationId/messages',
}));
router.post('/conversations/:conversationId/read', forward(messages, {
  method: 'POST', to: '/conversations/:conversationId/read',
}));
router.get('/conversations/:conversationId/members', ...scoped, wrap(A.listConversationMembers));
router.post('/conversations/:conversationId/members', ...scoped, wrap(A.addConversationMembers));
router.delete('/conversations/:conversationId/members/me', ...scoped, wrap(A.leaveConversation));
router.get('/conversations/:conversationId/attachments', ...scoped, wrap(A.listConversationAttachments));
router.post('/conversations/:conversationId/attachments', ...scoped,
  limitMiddleware(LIMITS.upload, byUser), wrap(A.uploadConversationAttachment));
router.get('/conversations/:conversationId/attachments/:attachmentId/url', ...scoped,
  wrap(A.conversationAttachmentUrl));

// ---- Notifications ----
router.get('/notifications', forward(notifications, { method: 'GET', to: '/' }));
router.patch('/notifications/:notificationId', A.requireReadTrue, forward(notifications, {
  method: 'POST', to: '/read', body: (req) => ({ ids: [req.params.notificationId] }),
}));
router.post('/notifications/read-all', forward(notifications, {
  method: 'POST', to: '/read', body: () => ({ all: true }),
}));

// ---- AI assistant (server-side Gemini; the legacy route applies its own rate limits) ----
router.post('/ai/chat', forward(ai, { method: 'POST', to: '/chat' }));
router.get('/ai/history', forward(ai, { method: 'GET', to: '/history' }));
router.delete('/ai/history', forward(ai, { method: 'DELETE', to: '/history' }));

// Unknown v1 path: enveloped by the v1 error wrapper.
router.use((req, res) => {
  res.locals.errorCode = 'ROUTE_NOT_FOUND';
  res.status(404).json({ error: 'Not found.' });
});

module.exports = { router };
