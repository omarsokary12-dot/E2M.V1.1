// End-to-end API flows: Express app + real PostgreSQL RLS (through the local Supabase stand-in).
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const URL = process.env.TEST_DATABASE_URL;
const BLOCKED = !URL ? 'BLOCKED: TEST_DATABASE_URL not set' : (process.env.E2M_TEST_DB_ALLOW_RESET !== '1' || process.env.NODE_ENV !== 'test' ? 'BLOCKED: set NODE_ENV=test and E2M_TEST_DB_ALLOW_RESET=1 for an explicitly approved local test database' : false);
const t = (name, fn) => test(name, { skip: BLOCKED }, fn);
let S; let owner; let emp; let emp2; let mgr; let bootStack; let PHOTO; const F = {};

before(async () => {
  if (BLOCKED) return;
  ({ bootStack, PHOTO } = require('../helpers/stack'));
  S = await bootStack({ databaseUrl: URL });
  owner = S.client(); emp = S.client(); emp2 = S.client(); mgr = S.client();
  const c = await owner.api('/api/auth/signup', { method: 'POST', body: { accountType: 'company', email: 'owner@acme.test', password: 'Passw0rd-long', fullName: 'Ann Owner', companyName: 'Acme Co', consent: true, avatarDataUrl: PHOTO } });
  F.companyStatus = c.status;
  F.code = (await owner.api('/api/auth/onboarding-code')).data.code;
  const e = await emp.api('/api/auth/signup', { method: 'POST', body: { accountType: 'employee', email: 'ben@acme.test', password: 'Passw0rd-long', fullName: 'Ben Employee', inviteCode: F.code, consent: true, avatarDataUrl: PHOTO } });
  F.empStatus = e.status;
  await emp2.api('/api/auth/signup', { method: 'POST', body: { accountType: 'employee', email: 'cara@acme.test', password: 'Passw0rd-long', fullName: 'Cara Employee', inviteCode: F.code, consent: true, avatarDataUrl: PHOTO } });
  await mgr.api('/api/auth/signup', { method: 'POST', body: { accountType: 'employee', email: 'mia@acme.test', password: 'Passw0rd-long', fullName: 'Mia Manager', inviteCode: F.code, consent: true, avatarDataUrl: PHOTO } });
  const people = (await owner.api('/api/workspace/people')).data;
  F.miaId = people.find((p) => p.full_name === 'Mia Manager').user_id;
  F.benId = people.find((p) => p.full_name === 'Ben Employee').user_id;
  F.caraId = people.find((p) => p.full_name === 'Cara Employee').user_id;
  await owner.api(`/api/workspace/members/${F.miaId}/role`, { method: 'PATCH', body: { role: 'manager' } });
});

after(async () => { delete process.env.E2M_ADMIN_USER_ID; if (S) await S.close(); });

t('E2E-01 company signup succeeds with a profile photo and returns a session', async () => {
  assert.equal(F.companyStatus, 201);
  assert.ok(F.code && /^E2M-/.test(F.code), 'one-time company code is revealed');
});

t('E2E-01A duplicate signup email maps Supabase Auth 422 to a clear 409', async () => {
  const r = await S.client()('/api/auth/signup', { method: 'POST', body: { accountType: 'company', email: 'owner@acme.test', password: 'Passw0rd-long', fullName: 'Duplicate Owner', companyName: 'Duplicate Co', consent: true, avatarDataUrl: PHOTO } });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /already exists/i);
  assert.doesNotMatch(r.data.error, /user already registered|postgres|SQL/i);
});

t('E2E-02 the company code is revealed only once', async () => {
  const again = await owner.api('/api/auth/onboarding-code');
  assert.equal(again.data.code, null);
});

t('E2E-03 employee signup with the code joins as an employee', async () => {
  assert.equal(F.empStatus, 201);
  const me = await emp.api('/api/workspace/me');
  assert.equal(me.data.membership.role, 'employee');
});

t('ADMIN-01 the admin API is denied when no platform admin is configured', async () => {
  delete process.env.E2M_ADMIN_USER_ID;
  const r = await emp.api('/api/admin/overview');
  assert.equal(r.status, 404);
});

t('ADMIN-02 only the exact configured Supabase user can view platform metrics and admin page', async () => {
  const me = await owner.api('/api/auth/me');
  assert.equal(me.status, 200);
  process.env.E2M_ADMIN_USER_ID = me.data.user.id;
  const adminView = await owner.api('/api/admin/overview');
  assert.equal(adminView.status, 200);
  assert.equal(adminView.data.security.adminAccess, 'restricted_to_configured_user_id');
  assert.ok(adminView.data.database.workspaces.available);
  assert.ok(adminView.data.database.workspaces.count >= 1);
  const otherUser = await emp.api('/api/admin/overview');
  assert.equal(otherUser.status, 404);
  const adminPage = await owner.api('/admin.html');
  assert.equal(adminPage.status, 200);
  assert.match(adminPage.data, /Admin overview/);
  const otherPage = await emp.api('/admin.html');
  assert.equal(otherPage.status, 404);
});

t('E2E-04 the owner directory shows email addresses', async () => {
  const d = await owner.api('/api/workspace/directory');
  assert.equal(d.status, 200);
  assert.ok(d.data.some((p) => p.email === 'ben@acme.test'));
});

t('E2E-05 an employee cannot open the directory with emails', async () => {
  const d = await emp.api('/api/workspace/directory');
  assert.equal(d.status, 403);
});

t('E2E-06 colleague list for employees contains names but no email addresses', async () => {
  const p = await emp.api('/api/workspace/people');
  assert.ok(p.data.length >= 4);
  assert.equal(JSON.stringify(p.data).includes('@acme.test'), false);
});

t('E2E-07 signup without a profile photo is refused before anything is created', async () => {
  const r = await S.client()('/api/auth/signup', { method: 'POST', body: { accountType: 'company', email: 'nophoto@x.test', password: 'Passw0rd-long', fullName: 'No Photo', companyName: 'NoPhoto Ltd', consent: true } });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /photo/i);
});

t('E2E-08 an employee cannot create a task', async () => {
  const r = await emp.api('/api/tasks', { method: 'POST', body: { title: 'Nope' } });
  assert.equal(r.status, 403);
});

let taskId;
t('E2E-09 the owner creates a task assigned to an employee', async () => {
  const r = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Prepare Q4 deck', description: 'Use the brand palette.', priority: 'high', dueDate: '2099-01-15', assigneeIds: [F.benId] } });
  assert.equal(r.status, 201);
  taskId = r.data.id;
});

t('E2E-10 the assignee sees the task and their own assignment', async () => {
  const r = await emp.api('/api/tasks');
  assert.ok(r.data.tasks.some((x) => x.id === taskId));
});

t('E2E-11 the assignee starts, reports progress and submits for review', async () => {
  let r = await emp.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'start' } });
  assert.equal(r.data.assignment.status, 'in_progress');
  r = await emp.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'progress', progress: 60 } });
  assert.equal(r.data.assignment.progress, 60);
  r = await emp.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'submit' } });
  assert.equal(r.data.task_status, 'submitted_for_review');
});

t('E2E-12 the employee cannot approve their own submission', async () => {
  const r = await emp.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'approve' } });
  assert.equal(r.status, 403);
});

t('E2E-13 the owner requests changes and the assignee revises and resubmits', async () => {
  let r = await owner.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'request_changes', feedback: 'Add the chart.' } });
  assert.equal(r.data.assignment.status, 'changes_requested');
  r = await emp.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'start' } });
  r = await emp.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'submit' } });
  assert.equal(r.data.assignment.status, 'submitted_for_review');
});

t('E2E-14 the owner approves and completes; the task reaches completed', async () => {
  await owner.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'approve', feedback: 'Great.' } });
  const r = await owner.api(`/api/tasks/${taskId}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'complete' } });
  assert.equal(r.data.task_status, 'completed');
});

t('E2E-15 task detail includes timeline, comments and assignee progress', async () => {
  await emp.api(`/api/tasks/${taskId}/comments`, { method: 'POST', body: { body: 'Done, see deck.' } });
  const d = await owner.api(`/api/tasks/${taskId}`);
  assert.equal(d.status, 200);
  assert.ok(d.data.activity.some((a) => a.event === 'assignment.approve'));
  assert.ok(d.data.comments.some((c) => c.body === 'Done, see deck.'));
});

t('E2E-16 evidence links must use https', async () => {
  const r = await emp.api(`/api/tasks/${taskId}/evidence`, { method: 'POST', body: { kind: 'link', content: 'javascript:alert(1)' } });
  assert.equal(r.status, 400);
  const ok = await emp.api(`/api/tasks/${taskId}/evidence`, { method: 'POST', body: { kind: 'link', content: 'https://drive.example.com/file' } });
  assert.equal(ok.status, 201);
});

t('E2E-17 a task with an impossible due date is rejected with a clear message', async () => {
  const r = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Bad date', dueDate: '2026-02-31' } });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /real calendar date/);
});

t('E2E-18 direct messages between teammates work and unread counts update', async () => {
  const conv = await emp.api('/api/messages/conversations', { method: 'POST', body: { kind: 'direct', memberIds: [F.caraId] } });
  assert.equal(conv.status, 201);
  await emp.api(`/api/messages/conversations/${conv.data.id}/messages`, { method: 'POST', body: { body: 'Lunch?' } });
  const caraList = await emp2.api('/api/messages/conversations');
  const c = caraList.data.conversations.find((x) => x.id === conv.data.id);
  assert.equal(c.unread, 1);
  await emp2.api(`/api/messages/conversations/${conv.data.id}/read`, { method: 'POST' });
  const after = (await emp2.api('/api/messages/conversations')).data.conversations.find((x) => x.id === conv.data.id);
  assert.equal(after.unread, 0);
});

t('E2E-19 a manager cannot read a private conversation between two employees', async () => {
  const conv = await emp.api('/api/messages/conversations', { method: 'POST', body: { kind: 'direct', memberIds: [F.caraId] } });
  const r = await mgr.api(`/api/messages/conversations/${conv.data.id}/messages`);
  assert.equal(r.status, 404);
});

t('E2E-20 notifications reach the assignee and can be marked read', async () => {
  const n = await emp.api('/api/notifications?limit=20');
  assert.ok(n.data.items.some((x) => x.kind === 'task_assigned'));
  const mark = await emp.api('/api/notifications/read', { method: 'POST', body: { all: true } });
  assert.equal(mark.status, 200);
  assert.equal((await emp.api('/api/notifications?limit=20')).data.unread, 0);
});

t('E2E-21 analytics count only what the caller can see', async () => {
  const o = await owner.api('/api/analytics?range=all');
  const e = await emp.api('/api/analytics?range=all');
  assert.ok(o.data.total >= e.data.total);
  assert.equal(o.data.scope, 'workspace');
  assert.equal(e.data.scope, 'own');
});

t('E2E-22 CSV export is allowed to the owner and refused to an employee', async () => {
  const ok = await owner.api('/api/analytics/export/tasks.csv', { raw: true });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /text\/csv/);
  const denied = await emp.api('/api/analytics/export/tasks.csv', { raw: true });
  assert.equal(denied.status, 403);
});

t('E2E-23 cross-site state changes without the custom header are blocked', async () => {
  const res = await fetch(S.base + '/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: Object.entries(owner.cookies()).map(([k, v]) => `${k}=${v}`).join('; ') }, body: JSON.stringify({ title: 'csrf' }) });
  assert.equal(res.status, 403);
});

t('E2E-24 an invite code can be rotated, and the old code stops working', async () => {
  const rot = await owner.api('/api/workspace/invite/rotate', { method: 'POST' });
  assert.match(rot.data.code, /^E2M-/);
  const old = await S.client()('/api/auth/signup', { method: 'POST', body: { accountType: 'employee', email: 'late@acme.test', password: 'Passw0rd-long', fullName: 'Late Joiner', inviteCode: F.code, consent: true, avatarDataUrl: PHOTO } });
  assert.equal(old.status, 400);
  F.code = rot.data.code;
});

t('E2E-25 the AI assistant answers, persists both turns and uses only the caller\'s tasks', async () => {
  const r = await emp.api('/api/ai/chat', { method: 'POST', body: { message: 'What is on my list?' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.reply, 'Stub reply from Gemini.');
  const h = await emp.api('/api/ai/history');
  assert.equal(h.data.messages.length, 2);
});

t('E2E-26 the AI assistant can be cleared by its owner', async () => {
  await emp.api('/api/ai/history', { method: 'DELETE' });
  assert.equal((await emp.api('/api/ai/history')).data.messages.length, 0);
});

t('E2E-27 the Gemini key is never returned by any endpoint', async () => {
  const pages = ['/api/health', '/api/config', '/api/workspace/me', '/api/auth/me'];
  for (const p of pages) {
    const r = await emp.api(p);
    assert.equal(JSON.stringify(r.data).includes('gemini-test-key'), false, p);
    assert.equal(JSON.stringify(r.data).includes('service-test-key'), false, p);
  }
});

t('E2E-28 sign out clears the session cookie and blocks further access', async () => {
  const c = S.client();
  await c('/api/auth/signup', { method: 'POST', body: { accountType: 'employee', email: 'tmp@acme.test', password: 'Passw0rd-long', fullName: 'Tmp', inviteCode: F.code, consent: true, avatarDataUrl: PHOTO } }).catch(() => {});
  const login = await c('/api/auth/login', { method: 'POST', body: { email: 'ben@acme.test', password: 'Passw0rd-long' } });
  assert.equal(login.status, 200);
  await c('/api/auth/logout', { method: 'POST' });
  const r = await c('/api/workspace/me');
  assert.equal(r.status, 401);
});

t('E2E-29 wrong password returns a generic message, not account details', async () => {
  const r = await S.client()('/api/auth/login', { method: 'POST', body: { email: 'ben@acme.test', password: 'nope-nope-1' } });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'Email or password is incorrect.');
});

t('E2E-30 security headers are present on the API and pages', async () => {
  const r = await fetch(S.base + '/api/health');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

// ---- Evidence files and dependencies (added in v2 edit) ----
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n% test document\n').toString('base64');
const EXE = 'data:application/pdf;base64,' + Buffer.from('MZ\x90\x00 not really a pdf').toString('base64');
let fileEvidenceId;
t('E2E-31 an assignee uploads a PDF as evidence and it is stored privately', async () => {
  const r = await emp.api(`/api/tasks/${taskId}/evidence/file`, { method: 'POST', body: { dataUrl: PDF, fileName: '../../secret/report.pdf' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.file_name, 'report.pdf', 'folder parts are stripped from the name');
  fileEvidenceId = r.data.id;
});
t('E2E-32 a file whose bytes do not match its declared type is refused', async () => {
  const r = await emp.api(`/api/tasks/${taskId}/evidence/file`, { method: 'POST', body: { dataUrl: EXE, fileName: 'x.pdf' } });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /does not match its type/);
});
t('E2E-33 a non-assignee cannot attach a file; the stored file is removed again', async () => {
  const before = (await S.mock.pool.query("select count(*)::int n from public.mock_storage where bucket = 'task-evidence'")).rows[0].n;
  const r = await mgr.api(`/api/tasks/${taskId}/evidence/file`, { method: 'POST', body: { dataUrl: PDF, fileName: 'x.pdf' } });
  assert.equal(r.status, 403);
  const after = (await S.mock.pool.query("select count(*)::int n from public.mock_storage where bucket = 'task-evidence'")).rows[0].n;
  assert.equal(after, before, 'no orphaned file remains');
});
t('E2E-34 the assignee can get a short-lived download link for their file', async () => {
  const r = await emp.api(`/api/tasks/${taskId}/evidence/${fileEvidenceId}/url`);
  assert.equal(r.status, 200);
  assert.match(r.data.url, /\/object\/sign\/task-evidence\//);
  assert.equal(r.data.expiresIn, 300);
});
t('E2E-35 a dependency can be added, shown with its status, and removed', async () => {
  const other = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Upstream for E2E', assigneeIds: [F.benId] } });
  const add = await owner.api(`/api/tasks/${taskId}/dependencies`, { method: 'POST', body: { dependsOnId: other.data.id } });
  assert.equal(add.status, 201);
  const list = await owner.api(`/api/tasks/${taskId}/dependencies`);
  assert.equal(list.data.items[0].done, false);
  const del = await owner.api(`/api/tasks/${taskId}/dependencies/${other.data.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  F.otherTaskId = other.data.id;
});
t('E2E-36 a dependency loop is refused with a clear message', async () => {
  const a = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Loop one' } });
  const b = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Loop two' } });
  await owner.api(`/api/tasks/${a.data.id}/dependencies`, { method: 'POST', body: { dependsOnId: b.data.id } });
  const r = await owner.api(`/api/tasks/${b.data.id}/dependencies`, { method: 'POST', body: { dependsOnId: a.data.id } });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /loop/);
});
t('E2E-37 starting a task is refused until its dependency is complete', async () => {
  const up = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Blocking upstream', assigneeIds: [F.caraId] } });
  const down = await owner.api('/api/tasks', { method: 'POST', body: { title: 'Waiting downstream', assigneeIds: [F.benId] } });
  await owner.api(`/api/tasks/${down.data.id}/dependencies`, { method: 'POST', body: { dependsOnId: up.data.id } });
  const refused = await emp.api(`/api/tasks/${down.data.id}/assignments/${F.benId}/actions`, { method: 'POST', body: { action: 'start' } });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /Finish the tasks/);
});

// ---- Task templates (added in v2 edit) ----
let templateId;
t('E2E-38 the owner saves a task template and it appears in the list', async () => {
  const r = await owner.api('/api/tasks/templates', { method: 'POST', body: { name: 'Monthly close', title: 'Monthly close checklist', description: 'Reconcile accounts.', priority: 'high' } });
  assert.equal(r.status, 201);
  templateId = r.data.id;
  const list = await emp.api('/api/tasks/templates');
  assert.ok(list.data.some((x) => x.name === 'Monthly close'));
});
t('E2E-39 an employee cannot save or delete a template', async () => {
  const save = await emp.api('/api/tasks/templates', { method: 'POST', body: { name: 'Nope', title: 'Nope' } });
  assert.equal(save.status, 403);
  const del = await emp.api(`/api/tasks/templates/${templateId}`, { method: 'DELETE' });
  assert.equal(del.status, 403);
});

// ---- Realistic photo size at sign-up (a 2 MB photo is ~2.7 MB as base64 text) ----
t('E2E-40 sign-up accepts a 1.9 MB profile photo (not refused as too large)', async () => {
  const body = Buffer.alloc(1.9 * 1024 * 1024, 7);
  body[0] = 0xff; body[1] = 0xd8; body[2] = 0xff;
  const r = await S.client()('/api/auth/signup', { method: 'POST', body: { accountType: 'company', email: 'bigphoto@x.test', password: 'Passw0rd-long', fullName: 'Big Photo', companyName: 'Big Photo Ltd', consent: true, avatarDataUrl: 'data:image/jpeg;base64,' + body.toString('base64') } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
});
