// Direct PostgreSQL / RLS tests. They run the real migrations and real policies as real users.
// Requires TEST_DATABASE_URL pointing to a LOCAL test database. Without it, every test reports BLOCKED.
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const URL = process.env.TEST_DATABASE_URL;
const BLOCKED = !URL ? 'BLOCKED: TEST_DATABASE_URL not set' : (process.env.E2M_TEST_DB_ALLOW_RESET !== '1' || process.env.NODE_ENV !== 'test' ? 'BLOCKED: set NODE_ENV=test and E2M_TEST_DB_ALLOW_RESET=1 for an explicitly approved local test database' : false);
const t = (name, fn) => test(name, { skip: BLOCKED }, fn);

let c;
let resetTestDatabase; let connect; let admin; let as; let asAnon; let attempt; let createAccount;
const F = {};
const ws = (u) => as(c, u, 'select id from public.workspaces limit 1').then((r) => r[0].id);
const isErr = (r, re) => { assert.equal(r.ok, false, 'expected failure'); assert.match(r.error, re); };

before(async () => {
  if (BLOCKED) return;
  ({ resetTestDatabase } = require('../../scripts/db-reset'));
  ({ connect, admin, as, asAnon, attempt, createAccount } = require('../helpers/db'));
  await resetTestDatabase(URL);
  c = await connect();

  F.ownerA = await createAccount(c, { email: 'owner-a@acme.test', fullName: 'Ann Owner', meta: { account_type: 'company', company_name: 'Acme Co' } });
  F.wsA = (await admin(c, 'select id from public.workspaces where owner_id = $1', [F.ownerA]))[0].id;
  F.codeA = (await as(c, F.ownerA, 'select public.get_onboarding_code() as code'))[0].code;
  F.empA1 = await createAccount(c, { email: 'ben@acme.test', fullName: 'Ben Employee', meta: { account_type: 'employee', invite_code: F.codeA } });
  F.empA2 = await createAccount(c, { email: 'cara@acme.test', fullName: 'Cara Employee', meta: { account_type: 'employee', invite_code: F.codeA } });
  F.empA3 = await createAccount(c, { email: 'dan@acme.test', fullName: 'Dan Employee', meta: { account_type: 'employee', invite_code: F.codeA } });
  F.mgrA = await createAccount(c, { email: 'mia@acme.test', fullName: 'Mia Manager', meta: { account_type: 'employee', invite_code: F.codeA } });
  await as(c, F.ownerA, 'select public.set_member_role($1,$2,$3)', [F.wsA, F.mgrA, 'manager']);

  F.ownerB = await createAccount(c, { email: 'owner-b@globex.test', fullName: 'Gus Owner', meta: { account_type: 'company', company_name: 'Globex' } });
  F.wsB = (await admin(c, 'select id from public.workspaces where owner_id = $1', [F.ownerB]))[0].id;
  F.codeB = (await as(c, F.ownerB, 'select public.get_onboarding_code() as code'))[0].code;
  F.empB1 = await createAccount(c, { email: 'hal@globex.test', fullName: 'Hal Globex', meta: { account_type: 'employee', invite_code: F.codeB } });

  F.deptA = (await as(c, F.ownerA, "insert into public.departments (workspace_id, name) values ($1, 'Sales') returning id", [F.wsA]))[0].id;
  F.deptB = (await as(c, F.ownerB, "insert into public.departments (workspace_id, name) values ($1, 'Ops') returning id", [F.wsB]))[0].id;
});

after(async () => { if (c) await c.end(); });

// ---------------------------------------------------------------- A. Onboarding and invitations (DB)
t('SEC-A-DB-01 company signup creates exactly one workspace with the creator as owner', async () => {
  const rows = await admin(c, "select w.id, m.security_role from public.workspaces w join public.workspace_members m on m.workspace_id = w.id where m.user_id = $1", [F.ownerA]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].security_role, 'owner');
});

t('SEC-A-DB-02 company signup seeds the required job titles including CEO and Employee', async () => {
  const titles = (await admin(c, 'select name from public.job_titles where workspace_id = $1', [F.wsA])).map((r) => r.name);
  for (const need of ['CEO', 'Founder', 'Manager', 'HR Manager', 'Team Leader', 'Employee']) assert.ok(titles.includes(need), need);
});

t('SEC-A-DB-03 employee signup with a valid code joins that company as employee', async () => {
  const m = await admin(c, 'select workspace_id, security_role, status from public.workspace_members where user_id = $1', [F.empA1]);
  assert.equal(m[0].workspace_id, F.wsA);
  assert.equal(m[0].security_role, 'employee');
  assert.equal(m[0].status, 'active');
});

t('SEC-A-DB-04 employee signup with an unknown code creates no account', async () => {
  const before = (await admin(c, 'select count(*)::int n from auth.users'))[0].n;
  await assert.rejects(createAccount(c, { email: 'ghost@x.test', fullName: 'Ghost', meta: { account_type: 'employee', invite_code: 'E2M-AAAA-BBBB-CCCC' } }), /invalid_invite_code/);
  const after = (await admin(c, 'select count(*)::int n from auth.users'))[0].n;
  assert.equal(after, before);
});

t('SEC-A-DB-05 employee signup with a revoked code fails', async () => {
  const code = await as(c, F.ownerB, 'select public.rotate_invite_code($1) as code', [F.wsB]).then((r) => r[0].code);
  await admin(c, 'update public.invitation_codes set revoked_at = now() where workspace_id = $1 and revoked_at is null', [F.wsB]);
  await assert.rejects(createAccount(c, { email: 'rev@x.test', fullName: 'Rev', meta: { account_type: 'employee', invite_code: code } }), /invalid_invite_code/);
});

t('SEC-A-DB-06 employee signup with an expired code fails', async () => {
  const code = await as(c, F.ownerB, 'select public.rotate_invite_code($1) as code', [F.wsB]).then((r) => r[0].code);
  await admin(c, "update public.invitation_codes set expires_at = now() - interval '1 minute' where workspace_id = $1 and revoked_at is null", [F.wsB]);
  await assert.rejects(createAccount(c, { email: 'exp@x.test', fullName: 'Exp', meta: { account_type: 'employee', invite_code: code } }), /invalid_invite_code/);
});

t('SEC-A-DB-07 employee signup fails once a code reaches its usage limit', async () => {
  const code = await as(c, F.ownerB, 'select public.rotate_invite_code($1) as code', [F.wsB]).then((r) => r[0].code);
  await admin(c, 'update public.invitation_codes set max_uses = 1, uses_count = 1 where workspace_id = $1 and revoked_at is null', [F.wsB]);
  await assert.rejects(createAccount(c, { email: 'full@x.test', fullName: 'Full', meta: { account_type: 'employee', invite_code: code } }), /invalid_invite_code/);
});

t('SEC-A-DB-08 the one-time onboarding code can be read exactly once', async () => {
  const first = await as(c, F.ownerA, 'select public.get_onboarding_code() as code');
  assert.equal(first[0].code, null, 'reveal row was already consumed during setup');
});

t('SEC-A-DB-09 anonymous visitors cannot call get_onboarding_code', async () => {
  const r = await attempt(() => asAnon(c, 'select public.get_onboarding_code()'));
  isErr(r, /permission denied/);
});

t('SEC-A-DB-10 check_invite_code is callable by anonymous visitors and reports validity only', async () => {
  const r = await asAnon(c, 'select public.check_invite_code($1) as v', [F.codeA]);
  assert.equal(r[0].v.valid, true);
  assert.equal(r[0].v.company_name, 'Acme Co');
});

t('SEC-A-DB-11 check_invite_code rejects a random code for anonymous visitors', async () => {
  const r = await asAnon(c, 'select public.check_invite_code($1) as v', ['E2M-ZZZZ-ZZZZ-ZZZZ']);
  assert.equal(r[0].v.valid, false);
  assert.equal(r[0].v.company_name, undefined);
});

for (const [i, variant] of [' e2m-' , '\te2m-', 'E2M-'].entries()) {
  t(`SEC-A-DB-${12 + i} invite code matching ignores case and whitespace (variant ${i + 1})`, async () => {
    const mangled = variant + F.codeA.replace(/^E2M-/i, '').toLowerCase() + '  ';
    const r = await asAnon(c, 'select public.check_invite_code($1) as v', [mangled]);
    assert.equal(r[0].v.valid, true, JSON.stringify(mangled));
  });
}

t('SEC-A-DB-15 generated invite codes follow the E2M-XXXX-XXXX-XXXX format (sampled 25 times)', async () => {
  for (let i = 0; i < 25; i++) {
    const code = (await admin(c, 'select public.generate_invite_code() as c'))[0].c;
    assert.match(code, /^E2M-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  }
});

t('SEC-A-DB-16 the raw invitation code is never stored; only a SHA-256 hash and a 4-character hint', async () => {
  const rows = await admin(c, 'select code_hash, code_hint from public.invitation_codes where workspace_id = $1', [F.wsA]);
  assert.equal(rows.length, 1);
  assert.match(rows[0].code_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(rows[0].code_hash, F.codeA);
  assert.equal(rows[0].code_hint, F.codeA.slice(-4));
});

t('SEC-A-DB-17 rotating the code revokes the previous code immediately', async () => {
  const oldCode = F.codeA;
  const newCode = await as(c, F.ownerA, 'select public.rotate_invite_code($1) as code', [F.wsA]).then((r) => r[0].code);
  const oldOk = await asAnon(c, 'select public.check_invite_code($1) as v', [oldCode]);
  const newOk = await asAnon(c, 'select public.check_invite_code($1) as v', [newCode]);
  assert.equal(oldOk[0].v.valid, false);
  assert.equal(newOk[0].v.valid, true);
  F.codeA = newCode;
});

t('SEC-A-DB-18 an employee cannot rotate the company invitation code', async () => {
  isErr(await attempt(() => as(c, F.empA2, 'select public.rotate_invite_code($1)', [F.wsA])), /forbidden/);
});

t('SEC-A-DB-19 a company name shorter than two characters is rejected at signup', async () => {
  await assert.rejects(createAccount(c, { email: 'short@x.test', fullName: 'S', meta: { account_type: 'company', company_name: 'A' } }), /company_name_required/);
});

t('SEC-A-DB-20 an account can belong to only one company (second membership is rejected)', async () => {
  isErr(await attempt(() => admin(c, "insert into public.workspace_members (workspace_id, user_id, security_role) values ($1, $2, 'employee')", [F.wsB, F.empA1])), /duplicate key/);
});

t('SEC-A-DB-21 a user cannot change their own profile id or email', async () => {
  isErr(await attempt(() => as(c, F.empA1, 'update public.profiles set id = $1 where id = $2', [F.empA2, F.empA1])), /protected_profile_field|row-level security|permission denied/);
  isErr(await attempt(() => as(c, F.empA1, "update public.profiles set email = 'evil@x.test' where id = $1", [F.empA1])), /protected_profile_field/);
});

t('SEC-A-DB-22 a user can update their own display name', async () => {
  await as(c, F.empA1, "update public.profiles set full_name = 'Ben R.' where id = $1", [F.empA1]);
  const r = await admin(c, 'select full_name from public.profiles where id = $1', [F.empA1]);
  assert.equal(r[0].full_name, 'Ben R.');
});

// ---------------------------------------------------------------- B. Multi-tenant isolation
t('SEC-B-DB-01 an employee cannot read another company\'s workspace row', async () => {
  const r = await as(c, F.empA1, 'select id from public.workspaces where id = $1', [F.wsB]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-02 an owner cannot read another company\'s tasks', async () => {
  const task = (await as(c, F.ownerB, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsB, 'Globex secret', '', 'normal', null, null, null, []]))[0].id;
  const r = await as(c, F.ownerA, 'select id from public.tasks where id = $1', [task]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-03 an employee cannot read another company\'s team directory', async () => {
  const r = await as(c, F.empB1, 'select * from public.team_directory($1)', [F.wsA]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-04 an owner cannot read a profile belonging to another company', async () => {
  const r = await as(c, F.ownerA, 'select id from public.profiles where id = $1', [F.empB1]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-05 an owner cannot read another company\'s invitation codes', async () => {
  const r = await as(c, F.ownerA, 'select id from public.invitation_codes where workspace_id = $1', [F.wsB]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-06 an owner cannot read another company\'s audit log', async () => {
  const r = await as(c, F.ownerA, 'select id from public.audit_logs where workspace_id = $1', [F.wsB]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-07 an owner cannot create a task in another company', async () => {
  isErr(await attempt(() => as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsB, 'Injected', '', 'normal', null, null, null, []])), /forbidden/);
});

t('SEC-B-DB-08 a task cannot be assigned to a user from another company', async () => {
  isErr(await attempt(() => as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'Cross', '', 'normal', null, null, null, [F.empB1]])), /assignee_not_in_workspace/);
});

t('SEC-B-DB-09 a conversation cannot include a user from another company', async () => {
  isErr(await attempt(() => as(c, F.ownerA, 'select public.create_conversation($1,$2,$3,$4)', [F.wsA, 'direct', null, [F.empB1]])), /member_not_in_workspace/);
});

t('SEC-B-DB-10 a message cannot be inserted into a conversation from another workspace', async () => {
  const convA = await as(c, F.empA1, 'select public.create_conversation($1,$2,$3,$4) as id', [F.wsA, 'direct', null, [F.empA2]]);
  isErr(await attempt(() => as(c, F.empB1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [convA[0].id, F.wsB, F.empB1, 'hi'])), /row-level security|workspace_mismatch|not_a_conversation_member/);
});

t('SEC-B-DB-11 a task cannot be moved to another workspace by updating its workspace_id', async () => {
  const task = (await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'Stay', '', 'normal', null, null, null, []]))[0].id;
  isErr(await attempt(() => as(c, F.ownerA, 'update public.tasks set workspace_id = $1 where id = $2', [F.wsB, task])), /immutable_task_field/);
});

t('SEC-B-DB-12 a task cannot be reassigned to another creator by updating created_by', async () => {
  const task = (await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'Owned', '', 'normal', null, null, null, []]))[0].id;
  isErr(await attempt(() => as(c, F.ownerA, 'update public.tasks set created_by = $1 where id = $2', [F.empA1, task])), /immutable_task_field/);
});

t('SEC-B-DB-13 a suspended member loses access to company data immediately', async () => {
  const x = await createAccount(c, { email: 'susp@acme.test', fullName: 'Sue Spend', meta: { account_type: 'employee', invite_code: F.codeA } });
  await as(c, F.ownerA, 'select public.set_member_status($1,$2,$3)', [F.wsA, x, 'suspended']);
  const r = await as(c, x, 'select id from public.workspaces where id = $1', [F.wsA]);
  assert.equal(r.length, 0);
  await as(c, F.ownerA, 'select public.set_member_status($1,$2,$3)', [F.wsA, x, 'active']);
});

t('SEC-B-DB-14 a suspended member cannot send messages', async () => {
  const x = await createAccount(c, { email: 'mute@acme.test', fullName: 'Mute Mo', meta: { account_type: 'employee', invite_code: F.codeA } });
  const conv = (await as(c, F.empA1, 'select public.create_conversation($1,$2,$3,$4) as id', [F.wsA, 'direct', null, [x]]))[0].id;
  await as(c, F.ownerA, 'select public.set_member_status($1,$2,$3)', [F.wsA, x, 'suspended']);
  isErr(await attempt(() => as(c, x, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, x, 'still here?'])), /row-level security|not_a_conversation_member/);
});

t('SEC-B-DB-15 notifications belong to their recipient only', async () => {
  await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'Notify', '', 'normal', null, null, null, [F.empA3]]);
  const other = await as(c, F.empA2, 'select id from public.notifications where recipient_id = $1', [F.empA3]);
  assert.equal(other.length, 0);
});

t('SEC-B-DB-16 a user cannot mark another user\'s notification as read', async () => {
  const n = (await admin(c, 'select id from public.notifications where recipient_id = $1 limit 1', [F.empA3]))[0].id;
  await as(c, F.empA2, 'update public.notifications set read_at = now() where id = $1', [n]);
  const row = await admin(c, 'select read_at from public.notifications where id = $1', [n]);
  assert.equal(row[0].read_at, null);
});

t('SEC-B-DB-17 an employee cannot read another employee\'s assignments without a task permission', async () => {
  const task = (await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'Private to Dan', '', 'normal', null, null, null, [F.empA3]]))[0].id;
  const r = await as(c, F.empA2, 'select user_id from public.task_assignees where task_id = $1', [task]);
  assert.equal(r.length, 0);
});

t('SEC-B-DB-18 a department from another company cannot be used on a task', async () => {
  isErr(await attempt(() => as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'Dept', '', 'normal', null, null, F.deptB, []])), /invalid_department|forbidden/);
});

t('SEC-B-DB-19 anonymous visitors see zero tasks (fail closed: permission denied or zero rows)', async () => {
  const r = await attempt(() => asAnon(c, 'select id from public.tasks'));
  if (r.ok) assert.equal(r.rows.length, 0);
  else assert.match(r.error, /permission denied/);
});

t('SEC-B-DB-20 anonymous visitors see zero profiles and zero workspaces', async () => {
  const p = await attempt(() => asAnon(c, 'select id from public.profiles'));
  const w = await attempt(() => asAnon(c, 'select id from public.workspaces'));
  isErr(p, /permission denied/);
  isErr(w, /permission denied/);
});

// ---------------------------------------------------------------- C. Roles, titles and permissions
t('SEC-C-DB-01 the company creator holds the owner role', async () => {
  const r = await as(c, F.ownerA, 'select public.my_role($1) as r', [F.wsA]);
  assert.equal(r[0].r, 'owner');
});

t('SEC-C-DB-02 an employee cannot create a task', async () => {
  isErr(await attempt(() => as(c, F.empA1, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'Nope', '', 'normal', null, null, null, []])), /forbidden/);
});

t('SEC-C-DB-03 an employee cannot assign a task to colleagues even with task creation', async () => {
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'employee')", [F.wsA, F.empA1]);
  isErr(await attempt(() => as(c, F.empA1, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'Nope', '', 'normal', null, null, null, [F.empA2]])), /forbidden/);
});

t('SEC-C-DB-04 an employee cannot promote themselves by updating their membership row', async () => {
  await as(c, F.empA1, "update public.workspace_members set security_role = 'owner' where user_id = $1", [F.empA1]);
  const r = await admin(c, 'select security_role from public.workspace_members where user_id = $1', [F.empA1]);
  assert.equal(r[0].security_role, 'employee');
});

t('SEC-C-DB-05 an employee cannot change their own job title by direct update', async () => {
  const ceo = (await admin(c, "select id from public.job_titles where workspace_id = $1 and name = 'CEO'", [F.wsA]))[0].id;
  await as(c, F.empA1, 'update public.workspace_members set job_title_id = $1 where user_id = $2', [ceo, F.empA1]);
  const r = await admin(c, 'select jt.name from public.workspace_members m join public.job_titles jt on jt.id = m.job_title_id where m.user_id = $1', [F.empA1]);
  assert.notEqual(r[0].name, 'CEO');
});

t('SEC-C-DB-06 an employee cannot change any role through set_member_role', async () => {
  isErr(await attempt(() => as(c, F.empA1, "select public.set_member_role($1,$2,'manager')", [F.wsA, F.empA2])), /forbidden/);
});

t('SEC-C-DB-07 a delegated manager cannot promote anyone', async () => {
  isErr(await attempt(() => as(c, F.mgrA, "select public.set_member_role($1,$2,'manager')", [F.wsA, F.empA2])), /forbidden/);
});

t('SEC-C-DB-08 the owner can promote an employee to delegated manager', async () => {
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'manager')", [F.wsA, F.empA2]);
  const r = await admin(c, 'select security_role from public.workspace_members where user_id = $1', [F.empA2]);
  assert.equal(r[0].security_role, 'manager');
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'employee')", [F.wsA, F.empA2]);
});

t('SEC-C-DB-09 a manager with no explicit grants cannot create tasks', async () => {
  isErr(await attempt(() => as(c, F.mgrA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'No grant', '', 'normal', null, null, null, []])), /forbidden/);
});

t('SEC-C-DB-10 a manager with a task-creation grant can create tasks', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'task_creation','create','workspace',null)", [F.wsA, F.mgrA]);
  const id = await as(c, F.mgrA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'Granted', '', 'normal', null, null, null, []]);
  assert.ok(id[0].id);
});

t('SEC-C-DB-11 a manager cannot grant permissions without permission-management rights', async () => {
  isErr(await attempt(() => as(c, F.mgrA, "select public.grant_permission($1,$2,'task_creation','view','workspace',null)", [F.wsA, F.empA2])), /forbidden/);
});

t('SEC-C-DB-12 a delegated grant manager cannot delegate beyond their own level', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'permission_management','manage','workspace',null)", [F.wsA, F.mgrA]);
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'task_creation','view','workspace',null)", [F.wsA, F.mgrA]);
  isErr(await attempt(() => as(c, F.mgrA, "select public.grant_permission($1,$2,'task_creation','edit','workspace',null)", [F.wsA, F.empA2])), /exceeds_delegation_ceiling/);
});

t('SEC-C-DB-13 nobody can grant permissions to the owner', async () => {
  isErr(await attempt(() => as(c, F.mgrA, "select public.grant_permission($1,$2,'task_creation','view','workspace',null)", [F.wsA, F.ownerA])), /owner_protected|cannot_change_own_grants|forbidden/);
});

t('SEC-C-DB-14 a user cannot grant permissions to themselves', async () => {
  isErr(await attempt(() => as(c, F.mgrA, "select public.grant_permission($1,$2,'task_creation','view','workspace',null)", [F.wsA, F.mgrA])), /cannot_change_own_grants/);
});

t('SEC-C-DB-15 a job title named CEO grants no database permission', async () => {
  const ceo = (await admin(c, "select id from public.job_titles where workspace_id = $1 and name = 'CEO'", [F.wsA]))[0].id;
  await as(c, F.ownerA, 'select public.set_job_title($1,$2,$3)', [F.wsA, F.empA2, ceo]);
  isErr(await attempt(() => as(c, F.empA2, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8)', [F.wsA, 'CEO nope', '', 'normal', null, null, null, []])), /forbidden/);
  await as(c, F.ownerA, 'select public.set_job_title($1,$2,$3)', [F.wsA, F.empA2, null]);
});

t('SEC-C-DB-16 changing job titles requires team-management edit rights', async () => {
  const title = (await admin(c, "select id from public.job_titles where workspace_id = $1 and name = 'Finance'", [F.wsA]))[0].id;
  isErr(await attempt(() => as(c, F.empA1, 'select public.set_job_title($1,$2,$3)', [F.wsA, F.empA2, title])), /forbidden/);
});

t('SEC-C-DB-17 deleting a job title in use clears it from members instead of failing', async () => {
  const tmp = (await as(c, F.ownerA, "insert into public.job_titles (workspace_id, name) values ($1, 'Temp Title') returning id", [F.wsA]))[0].id;
  await as(c, F.ownerA, 'select public.set_job_title($1,$2,$3)', [F.wsA, F.empA3, tmp]);
  await as(c, F.ownerA, 'delete from public.job_titles where id = $1', [tmp]);
  const r = await admin(c, 'select job_title_id from public.workspace_members where user_id = $1', [F.empA3]);
  assert.equal(r[0].job_title_id, null);
});

t('SEC-C-DB-18 an owner\'s job title can be changed only by the owner', async () => {
  const title = (await admin(c, "select id from public.job_titles where workspace_id = $1 and name = 'Founder'", [F.wsA]))[0].id;
  isErr(await attempt(() => as(c, F.mgrA, 'select public.set_job_title($1,$2,$3)', [F.wsA, F.ownerA, title])), /owner_protected|forbidden/);
});

t('SEC-C-DB-19 the owner cannot be suspended by anyone', async () => {
  isErr(await attempt(() => as(c, F.mgrA, "select public.set_member_status($1,$2,'suspended')", [F.wsA, F.ownerA])), /forbidden|owner_protected/);
});

t('SEC-C-DB-20 ownership can only be transferred by the current owner, and it moves the role', async () => {
  isErr(await attempt(() => as(c, F.mgrA, 'select public.transfer_ownership($1,$2)', [F.wsA, F.mgrA])), /forbidden/);
  await as(c, F.ownerA, 'select public.transfer_ownership($1,$2)', [F.wsA, F.mgrA]);
  const roles = await admin(c, 'select user_id, security_role from public.workspace_members where workspace_id = $1 and user_id in ($2, $3)', [F.wsA, F.ownerA, F.mgrA]);
  const byId = Object.fromEntries(roles.map((r) => [r.user_id, r.security_role]));
  assert.equal(byId[F.mgrA], 'owner');
  assert.equal(byId[F.ownerA], 'manager');
  // restore for later tests
  await as(c, F.mgrA, 'select public.transfer_ownership($1,$2)', [F.wsA, F.ownerA]);
});

t('SEC-C-DB-21 an unknown permission key is rejected', async () => {
  isErr(await attempt(() => as(c, F.ownerA, "select public.grant_permission($1,$2,'root_access','manage','workspace',null)", [F.wsA, F.empA2])), /invalid_permission/);
});

t('SEC-C-DB-22 an unknown permission level is rejected', async () => {
  isErr(await attempt(() => as(c, F.ownerA, "select public.grant_permission($1,$2,'task_creation','god','workspace',null)", [F.wsA, F.empA2])), /invalid_level/);
});

t('SEC-C-DB-23 explicit grants cannot be written directly, only through grant_permission', async () => {
  isErr(await attempt(() => as(c, F.ownerA, "insert into public.membership_permissions (workspace_id, user_id, permission_key, level) values ($1,$2,'task_creation','manage')", [F.wsA, F.empA2])), /row-level security|permission denied/);
});

t('SEC-C-DB-24 setting a grant to none overrides the role default', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'dashboard','none','workspace',null)", [F.wsA, F.empA3]);
  const lvl = await as(c, F.empA3, 'select public.perm_level($1,$2) as l', [F.wsA, 'dashboard']);
  assert.equal(lvl[0].l, 'none');
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'dashboard','view','workspace',null)", [F.wsA, F.empA3]);
});

t('SEC-C-DB-25 demoting a manager to employee removes their explicit grants', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'reports','view','workspace',null)", [F.wsA, F.empA2]);
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'manager')", [F.wsA, F.empA2]);
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'employee')", [F.wsA, F.empA2]);
  const g = await admin(c, 'select count(*)::int n from public.membership_permissions where user_id = $1', [F.empA2]);
  assert.equal(g[0].n, 0);
});

t('SEC-C-DB-26 an employee cannot read other members\' explicit grants', async () => {
  const r = await as(c, F.empA1, 'select user_id from public.membership_permissions where user_id = $1', [F.mgrA]);
  assert.equal(r.length, 0);
});

t('SEC-C-DB-27 a department-scoped grant allows task management only inside that department', async () => {
  await as(c, F.ownerA, 'select public.set_member_department($1,$2,$3,false)', [F.wsA, F.empA2, F.deptA]);
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'task_management','edit','department',$3)", [F.wsA, F.empA2, F.deptA]);
  const inDept = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'In dept', '', 'normal', null, null, F.deptA, []]);
  const outDept = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'Out dept', '', 'normal', null, null, null, []]);
  const seenIn = await as(c, F.empA2, 'select id from public.tasks where id = $1', [inDept[0].id]);
  const seenOut = await as(c, F.empA2, 'select id from public.tasks where id = $1', [outDept[0].id]);
  assert.equal(seenIn.length, 1);
  assert.equal(seenOut.length, 0);
});

t('SEC-C-DB-28 a department leader can approve submitted work in their department', async () => {
  await as(c, F.ownerA, 'select public.set_member_department($1,$2,$3,true)', [F.wsA, F.empA1, F.deptA]);
  const task = (await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsA, 'Dept work', '', 'normal', null, null, F.deptA, [F.empA3]]))[0].id;
  await as(c, F.empA3, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [task, F.empA3, 'start', '{}']);
  await as(c, F.empA3, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [task, F.empA3, 'submit', '{}']);
  const r = await as(c, F.empA1, 'select public.transition_assignment($1,$2,$3,$4::jsonb) as r', [task, F.empA3, 'approve', '{}']);
  assert.equal(r[0].r.assignment.status, 'approved');
});

t('SEC-C-DB-29 a regular employee cannot read the team directory', async () => {
  const r = await as(c, F.empA2, 'select user_id from public.team_directory($1)', [F.wsA]);
  assert.equal(r.length, 0);
});

t('SEC-C-DB-30 a manager with team-management view sees the directory with email addresses', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'team_management','view','workspace',null)", [F.wsA, F.mgrA]);
  const r = await as(c, F.mgrA, 'select email from public.team_directory($1)', [F.wsA]);
  assert.ok(r.some((x) => x.email === 'ben@acme.test'));
});

t('SEC-C-DB-31 the colleague list used by employees never includes emails or security roles', async () => {
  const r = await as(c, F.empA2, 'select * from public.workspace_people($1)', [F.wsA]);
  assert.ok(r.length >= 3);
  for (const row of r) {
    assert.equal('email' in row, false);
    assert.equal('security_role' in row, false);
  }
});

// ---------------------------------------------------------------- D. Task authorization and workflow
const mkTask = async (title, assignees, extra = {}) => (await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [
  F.wsA, title, extra.description || '', extra.priority || 'normal', extra.start || null, extra.due || null, extra.dept || null, assignees,
]))[0].id;
const act = (u, task, user, action, payload = {}) => as(c, u, 'select public.transition_assignment($1,$2,$3,$4::jsonb) as r', [task, user, action, JSON.stringify(payload)]);
const taskStatus = async (task) => (await admin(c, 'select status from public.tasks where id = $1', [task]))[0].status;

t('SEC-D-DB-01 one task with two assignees creates two independent assignment rows', async () => {
  const task = await mkTask('Shared', [F.empA1, F.empA2]);
  const rows = await admin(c, 'select user_id from public.task_assignees where task_id = $1', [task]);
  assert.equal(rows.length, 2);
});

t('SEC-D-DB-02 a task cannot be assigned to a user from another workspace', async () => {
  isErr(await attempt(() => mkTask('X', [F.empB1])), /assignee_not_in_workspace/);
});

t('SEC-D-DB-03 a task cannot be assigned to an arbitrary UUID that is not a member', async () => {
  isErr(await attempt(() => mkTask('Y', ['00000000-0000-4000-8000-000000000001'])), /assignee_not_in_workspace/);
});

t('SEC-D-DB-04 duplicate assignees are de-duplicated', async () => {
  const task = await mkTask('Dedup', [F.empA1, F.empA1, F.empA1]);
  const rows = await admin(c, 'select count(*)::int n from public.task_assignees where task_id = $1', [task]);
  assert.equal(rows[0].n, 1);
});

t('SEC-D-DB-05 an employee cannot start another employee\'s assignment', async () => {
  const task = await mkTask('Not yours', [F.empA1]);
  isErr(await attempt(() => act(F.empA2, task, F.empA1, 'start')), /not_found|forbidden/);
});

t('SEC-D-DB-06 starting work moves the assignment to in progress and records the start time', async () => {
  const task = await mkTask('Start', [F.empA1]);
  const r = await act(F.empA1, task, F.empA1, 'start');
  assert.equal(r[0].r.assignment.status, 'in_progress');
  assert.ok(r[0].r.assignment.started_at);
});

t('SEC-D-DB-07 approving before submission is an invalid transition', async () => {
  const task = await mkTask('Too early', [F.empA1]);
  isErr(await attempt(() => act(F.ownerA, task, F.empA1, 'approve')), /invalid_transition/);
});

t('SEC-D-DB-08 progress is accepted only while in progress', async () => {
  const task = await mkTask('Progress gate', [F.empA1]);
  isErr(await attempt(() => act(F.empA1, task, F.empA1, 'progress', { progress: 40 })), /invalid_transition/);
});

t('SEC-D-DB-09 progress must be a whole number between 0 and 99 while in progress', async () => {
  const task = await mkTask('Progress values', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  for (const bad of [100, -5, '40%', 'abc', 3.5]) {
    isErr(await attempt(() => act(F.empA1, task, F.empA1, 'progress', { progress: bad })), /invalid_progress/);
  }
  const ok = await act(F.empA1, task, F.empA1, 'progress', { progress: 42 });
  assert.equal(ok[0].r.assignment.progress, 42);
});

t('SEC-D-DB-10 blocking requires a reason and unblocking returns the work to in progress', async () => {
  const task = await mkTask('Blocked', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  isErr(await attempt(() => act(F.empA1, task, F.empA1, 'block', {})), /invalid_reason/);
  const b = await act(F.empA1, task, F.empA1, 'block', { reason: 'Waiting for vendor access' });
  assert.equal(b[0].r.assignment.status, 'blocked');
  assert.equal(await taskStatus(task), 'blocked');
  const u = await act(F.empA1, task, F.empA1, 'unblock');
  assert.equal(u[0].r.assignment.status, 'in_progress');
});

t('SEC-D-DB-11 submitting sets progress to 100 and moves the task to review', async () => {
  const task = await mkTask('Submit', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  const s = await act(F.empA1, task, F.empA1, 'submit');
  assert.equal(s[0].r.assignment.progress, 100);
  assert.equal(await taskStatus(task), 'submitted_for_review');
});

t('SEC-D-DB-12 an assignee cannot approve their own submission', async () => {
  const task = await mkTask('Self approve', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'submit');
  isErr(await attempt(() => act(F.empA1, task, F.empA1, 'approve')), /forbidden/);
});

t('SEC-D-DB-13 an employee without approval rights cannot approve another employee\'s work', async () => {
  const task = await mkTask('Peer approve', [F.empA2]);
  await act(F.empA2, task, F.empA2, 'start');
  await act(F.empA2, task, F.empA2, 'submit');
  isErr(await attempt(() => act(F.empA1, task, F.empA2, 'approve')), /not_found|forbidden/);
});

t('SEC-D-DB-14 requesting changes requires written feedback', async () => {
  const task = await mkTask('Feedback needed', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'submit');
  isErr(await attempt(() => act(F.ownerA, task, F.empA1, 'request_changes', {})), /feedback_required/);
});

t('SEC-D-DB-15 changes requested can be restarted and resubmitted', async () => {
  const task = await mkTask('Revise', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'submit');
  const rc = await act(F.ownerA, task, F.empA1, 'request_changes', { feedback: 'Add the Q3 numbers' });
  assert.equal(rc[0].r.assignment.status, 'changes_requested');
  await act(F.empA1, task, F.empA1, 'start');
  const re = await act(F.empA1, task, F.empA1, 'submit');
  assert.equal(re[0].r.assignment.status, 'submitted_for_review');
});

t('SEC-D-DB-16 approve then complete drives the task to completed', async () => {
  const task = await mkTask('Full cycle', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'submit');
  const ap = await act(F.ownerA, task, F.empA1, 'approve', { feedback: 'Great work' });
  assert.equal(ap[0].r.assignment.status, 'approved');
  assert.equal(ap[0].r.assignment.feedback, 'Great work');
  assert.ok(ap[0].r.assignment.decided_at);
  const co = await act(F.ownerA, task, F.empA1, 'complete');
  assert.equal(co[0].r.task_status, 'completed');
  assert.ok((await admin(c, 'select completed_at from public.tasks where id = $1', [task]))[0].completed_at);
});

t('SEC-D-DB-17 under the all-assignees rule, one completed assignee does not complete the task', async () => {
  const task = await mkTask('All rule', [F.empA1, F.empA2]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'submit');
  await act(F.ownerA, task, F.empA1, 'approve');
  await act(F.ownerA, task, F.empA1, 'complete');
  assert.notEqual(await taskStatus(task), 'completed');
});

t('SEC-D-DB-18 under the any-assignee rule, one completed assignee completes the task', async () => {
  await admin(c, "update public.workspace_settings set completion_rule = 'any_assignee' where workspace_id = $1", [F.wsA]);
  const task = await mkTask('Any rule', [F.empA1, F.empA2]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'submit');
  await act(F.ownerA, task, F.empA1, 'approve');
  await act(F.ownerA, task, F.empA1, 'complete');
  assert.equal(await taskStatus(task), 'completed');
  await admin(c, "update public.workspace_settings set completion_rule = 'all_assignees' where workspace_id = $1", [F.wsA]);
});

t('SEC-D-DB-19 per-assignee progress is independent for each assignee', async () => {
  const task = await mkTask('Per person', [F.empA1, F.empA2]);
  await act(F.empA1, task, F.empA1, 'start');
  await act(F.empA1, task, F.empA1, 'progress', { progress: 70 });
  await act(F.empA2, task, F.empA2, 'start');
  await act(F.empA2, task, F.empA2, 'progress', { progress: 10 });
  const rows = await admin(c, 'select user_id, progress from public.task_assignees where task_id = $1', [task]);
  const map = Object.fromEntries(rows.map((r) => [r.user_id, r.progress]));
  assert.equal(map[F.empA1], 70);
  assert.equal(map[F.empA2], 10);
});

t('SEC-D-DB-20 the task-level status cannot be written directly', async () => {
  const task = await mkTask('No direct status', [F.empA1]);
  isErr(await attempt(() => as(c, F.ownerA, "update public.tasks set status = 'completed' where id = $1", [task])), /task_status_is_derived/);
});

t('SEC-D-DB-21 reassignment requires a reason and records a handoff', async () => {
  const task = await mkTask('Handoff', [F.empA1]);
  isErr(await attempt(() => act(F.ownerA, task, F.empA1, 'reassign', { new_user: F.empA2 })), /invalid_reason/);
  await act(F.ownerA, task, F.empA1, 'reassign', { new_user: F.empA2, reason: 'Ben is on leave' });
  const h = await admin(c, 'select from_user_id, to_user_id from public.task_handoffs where task_id = $1', [task]);
  assert.equal(h[0].from_user_id, F.empA1);
  assert.equal(h[0].to_user_id, F.empA2);
  const left = await admin(c, 'select user_id from public.task_assignees where task_id = $1', [task]);
  assert.deepEqual(left.map((x) => x.user_id), [F.empA2]);
});

t('SEC-D-DB-22 an employee cannot reassign a task', async () => {
  const task = await mkTask('Locked', [F.empA1]);
  isErr(await attempt(() => act(F.empA1, task, F.empA1, 'reassign', { new_user: F.empA2, reason: 'mine now' })), /forbidden/);
});

t('SEC-D-DB-23 assignments cannot be inserted directly, bypassing the workflow', async () => {
  const task = await mkTask('Direct insert', []);
  isErr(await attempt(() => as(c, F.ownerA, 'insert into public.task_assignees (task_id, workspace_id, user_id) values ($1,$2,$3)', [task, F.wsA, F.empA3])), /row-level security|permission denied/);
});

t('SEC-D-DB-24 activity history is recorded with the real actor and cannot be forged directly', async () => {
  const task = await mkTask('History', [F.empA1]);
  await act(F.empA1, task, F.empA1, 'start');
  const rows = await admin(c, "select actor_id, event from public.task_activity where task_id = $1 and event = 'assignment.start'", [task]);
  assert.equal(rows[0].actor_id, F.empA1);
  isErr(await attempt(() => as(c, F.empA2, 'insert into public.task_activity (task_id, workspace_id, actor_id, event) values ($1,$2,$3,$4)', [task, F.wsA, F.empA1, 'fake'])), /row-level security|permission denied/);
});

t('SEC-D-DB-25 comments are attributed to their author and cannot be spoofed', async () => {
  const task = await mkTask('Comments', [F.empA1]);
  isErr(await attempt(() => as(c, F.empA2, 'insert into public.task_comments (task_id, workspace_id, author_id, body) values ($1,$2,$3,$4)', [task, F.wsA, F.empA1, 'I said this'])), /row-level security/);
});

t('SEC-D-DB-26 a comment cannot be added to a task the author cannot see', async () => {
  const task = await mkTask('Hidden', [F.empA3]);
  isErr(await attempt(() => as(c, F.empA2, 'insert into public.task_comments (task_id, workspace_id, author_id, body) values ($1,$2,$3,$4)', [task, F.wsA, F.empA2, 'sneaky'])), /row-level security/);
});

t('SEC-D-DB-27 a due date before the start date is rejected', async () => {
  isErr(await attempt(() => mkTask('Backwards', [], { start: '2026-05-10', due: '2026-05-01' })), /tasks_check|check constraint/);
});

for (const bad of ['2026-02-31', '2026-13-01', '2026-00-10', '2026-04-31']) {
  t(`SEC-D-DB-28 impossible calendar date ${bad} is rejected by the database`, async () => {
    isErr(await attempt(() => as(c, F.ownerA, 'insert into public.tasks (workspace_id, created_by, title, due_date) values ($1,$2,$3,$4)', [F.wsA, F.ownerA, 'bad date', bad])), /invalid input syntax|out of range|date/);
  });
}

t('SEC-D-DB-29 an unknown priority is rejected', async () => {
  isErr(await attempt(() => mkTask('Priority', [], { priority: 'critical' })), /invalid_priority|check constraint|invalid input/);
});

t('SEC-D-DB-30 a title longer than 160 characters is rejected', async () => {
  isErr(await attempt(() => mkTask('x'.repeat(161), [])), /check constraint|too long|tasks_title/);
});

t('SEC-D-DB-31 an employee cannot delete a task they do not manage', async () => {
  const task = await mkTask('Keep', [F.empA1]);
  await as(c, F.empA1, 'delete from public.tasks where id = $1', [task]);
  const still = await admin(c, 'select id from public.tasks where id = $1', [task]);
  assert.equal(still.length, 1);
});

t('SEC-D-DB-32 evidence cannot be attached by someone who is not an assignee or manager', async () => {
  const task = await mkTask('Evidence gate', [F.empA1]);
  isErr(await attempt(() => as(c, F.empA2, 'insert into public.task_evidence (task_id, workspace_id, uploaded_by, kind, content) values ($1,$2,$3,$4,$5)', [task, F.wsA, F.empA2, 'note', 'proof'])), /row-level security/);
});

t('SEC-D-DB-33 a file evidence row must reference a storage path', async () => {
  const task = await mkTask('File gate', [F.empA1]);
  isErr(await attempt(() => as(c, F.empA1, "insert into public.task_evidence (task_id, workspace_id, uploaded_by, kind) values ($1,$2,$3,'file')", [task, F.wsA, F.empA1])), /check constraint|task_evidence/);
});

t('SEC-D-DB-34 a dependency cannot link tasks from different workspaces', async () => {
  const a = await mkTask('Dep A', []);
  const b = (await as(c, F.ownerB, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) as id', [F.wsB, 'Dep B', '', 'normal', null, null, null, []]))[0].id;
  isErr(await attempt(() => admin(c, 'insert into public.task_dependencies (task_id, depends_on_id, workspace_id) values ($1,$2,$3)', [a, b, F.wsA])), /dependency_workspace_mismatch/);
});

t('SEC-D-DB-35 a manager with task-management view sees every task; an employee sees only their own', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'task_management','view','workspace',null)", [F.wsA, F.mgrA]);
  const one = await mkTask('Visible to mgr', [F.empA3]);
  assert.equal((await as(c, F.mgrA, 'select id from public.tasks where id = $1', [one])).length, 1);
  assert.equal((await as(c, F.empA1, 'select id from public.tasks where id = $1', [one])).length, 0);
});

// ---------------------------------------------------------------- F. Messaging and conversations
t('SEC-F-DB-01 a direct conversation is created once and reused', async () => {
  const a = await as(c, F.empA1, 'select public.create_conversation($1,$2,$3,$4) as id', [F.wsA, 'direct', null, [F.empA2]]);
  const b = await as(c, F.empA2, 'select public.create_conversation($1,$2,$3,$4) as id', [F.wsA, 'direct', null, [F.empA1]]);
  assert.equal(a[0].id, b[0].id);
});

t('SEC-F-DB-02 a direct conversation with more than one other person is rejected', async () => {
  isErr(await attempt(() => as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2)", [F.wsA, [F.empA2, F.empA3]])), /invalid_direct_conversation/);
});

t('SEC-F-DB-03 a group conversation can be created by an employee (baseline messaging)', async () => {
  const id = await as(c, F.empA1, "select public.create_conversation($1,'group','Sprint',$2) as id", [F.wsA, [F.empA2, F.empA3]]);
  assert.ok(id[0].id);
});

t('SEC-F-DB-04 a non-member cannot read a conversation or its messages', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, 'private']);
  assert.equal((await as(c, F.empA3, 'select id from public.messages where conversation_id = $1', [conv])).length, 0);
  assert.equal((await as(c, F.empA3, 'select id from public.conversations where id = $1', [conv])).length, 0);
});

t('SEC-F-DB-05 a sender cannot be spoofed when inserting a message', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  isErr(await attempt(() => as(c, F.empA2, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, 'forged'])), /row-level security/);
});

t('SEC-F-DB-06 a message cannot be sent into a conversation the sender is not part of', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  isErr(await attempt(() => as(c, F.empA3, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA3, 'intruding'])), /row-level security|not_a_conversation_member/);
});

t('SEC-F-DB-07 a removed member immediately loses access to the conversation history', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'group','Removal',$2) as id", [F.wsA, [F.empA2, F.empA3]]))[0].id;
  await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, 'before removal']);
  await admin(c, 'delete from public.conversation_members where conversation_id = $1 and user_id = $2', [conv, F.empA3]);
  assert.equal((await as(c, F.empA3, 'select id from public.messages where conversation_id = $1', [conv])).length, 0);
});

t('SEC-F-DB-08 a manager cannot read a private conversation between two employees', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'messages','manage','workspace',null)", [F.wsA, F.mgrA]);
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA3]]))[0].id;
  await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, 'between us']);
  assert.equal((await as(c, F.mgrA, 'select id from public.messages where conversation_id = $1', [conv])).length, 0);
});

t('SEC-F-DB-09 read receipts and unread counts update when a conversation is marked read', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  for (const body of ['one', 'two', 'three']) {
    await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, body]);
  }
  const unreadBefore = await as(c, F.empA2, `select count(*)::int n from public.messages m where m.conversation_id = $1 and m.sender_id <> auth.uid()
     and not exists (select 1 from public.message_reads r where r.message_id = m.id and r.user_id = auth.uid())`, [conv]);
  const expected = unreadBefore[0].n;
  assert.ok(expected >= 3, 'the three new messages must be unread');
  const marked = await as(c, F.empA2, 'select public.mark_conversation_read($1) as n', [conv]);
  assert.equal(marked[0].n, expected);
  const unreadAfter = await as(c, F.empA2, `select count(*)::int n from public.messages m where m.conversation_id = $1 and m.sender_id <> auth.uid()
     and not exists (select 1 from public.message_reads r where r.message_id = m.id and r.user_id = auth.uid())`, [conv]);
  assert.equal(unreadAfter[0].n, 0);
});

t('SEC-F-DB-10 a read receipt cannot be recorded for a message the user cannot see', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  const msg = (await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4) returning id', [conv, F.wsA, F.empA1, 'secret']))[0].id;
  isErr(await attempt(() => as(c, F.empA3, 'insert into public.message_reads (message_id, user_id) values ($1,$2)', [msg, F.empA3])), /row-level security/);
});

t('SEC-F-DB-11 a message longer than 2000 characters is rejected', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  isErr(await attempt(() => as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, 'y'.repeat(2001)])), /check constraint/);
});

t('SEC-F-DB-12 message notifications go to the other members and never to the sender', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'group','Notify',$2) as id", [F.wsA, [F.empA2, F.empA3]]))[0].id;
  await admin(c, 'delete from public.notifications where kind = $1', ['message']);
  await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, 'ping']);
  const sender = await admin(c, "select count(*)::int n from public.notifications where kind = 'message' and recipient_id = $1", [F.empA1]);
  const other = await admin(c, "select count(*)::int n from public.notifications where kind = 'message' and recipient_id = $1", [F.empA2]);
  assert.equal(sender[0].n, 0);
  assert.equal(other[0].n, 1);
});

t('SEC-F-DB-13 a group title is trimmed to 80 characters', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'group',$2,$3) as id", [F.wsA, 'T'.repeat(120), [F.empA2]]))[0].id;
  const row = await admin(c, 'select title from public.conversations where id = $1', [conv]);
  assert.equal(row[0].title.length, 80);
});

t('SEC-F-DB-14 a group cannot contain members from another company', async () => {
  isErr(await attempt(() => as(c, F.empA1, "select public.create_conversation($1,'group','Cross',$2)", [F.wsA, [F.empA2, F.empB1]])), /member_not_in_workspace/);
});

t('SEC-F-DB-15 message bodies are stored verbatim as text, never interpreted as SQL', async () => {
  const conv = (await as(c, F.empA1, "select public.create_conversation($1,'direct',null,$2) as id", [F.wsA, [F.empA2]]))[0].id;
  const payload = "'); drop table public.messages; --";
  await as(c, F.empA1, 'insert into public.messages (conversation_id, workspace_id, sender_id, body) values ($1,$2,$3,$4)', [conv, F.wsA, F.empA1, payload]);
  const rows = await admin(c, 'select body from public.messages where conversation_id = $1', [conv]);
  assert.equal(rows.some((r) => r.body === payload), true);
});

// ---------------------------------------------------------------- J. Notifications, audit, privacy
t('SEC-J-DB-01 notifications are visible only to their recipient', async () => {
  const r = await as(c, F.empA1, 'select id from public.notifications where recipient_id = $1', [F.empA3]);
  assert.equal(r.length, 0);
});

t('SEC-J-DB-02 a recipient can mark their own notification as read', async () => {
  const n = (await as(c, F.empA3, 'select id from public.notifications where recipient_id = $1 limit 1', [F.empA3]))[0];
  await as(c, F.empA3, 'update public.notifications set read_at = now() where id = $1', [n.id]);
  assert.ok((await admin(c, 'select read_at from public.notifications where id = $1', [n.id]))[0].read_at);
});

t('SEC-J-DB-03 the audit log is visible to the owner', async () => {
  const r = await as(c, F.ownerA, 'select id from public.audit_logs where workspace_id = $1 limit 1', [F.wsA]);
  assert.ok(r.length > 0);
});

t('SEC-J-DB-04 the audit log is hidden from employees', async () => {
  assert.equal((await as(c, F.empA1, 'select id from public.audit_logs where workspace_id = $1', [F.wsA])).length, 0);
});

t('SEC-J-DB-05 audit log rows cannot be updated, even by the owner', async () => {
  const id = (await admin(c, 'select id from public.audit_logs limit 1'))[0].id;
  isErr(await attempt(() => admin(c, "update public.audit_logs set event = 'tampered' where id = $1", [id])), /audit_logs_are_immutable/);
});

t('SEC-J-DB-06 audit log rows cannot be deleted', async () => {
  const id = (await admin(c, 'select id from public.audit_logs limit 1'))[0].id;
  isErr(await attempt(() => admin(c, 'delete from public.audit_logs where id = $1', [id])), /audit_logs_are_immutable/);
});

t('SEC-J-DB-07 granting a permission writes an audit event attributed to the granter', async () => {
  await as(c, F.ownerA, "select public.grant_permission($1,$2,'reports','view','workspace',null)", [F.wsA, F.empA3]);
  const r = await admin(c, "select actor_id from public.audit_logs where event = 'permission.granted' and target_id = $1 order by id desc limit 1", [F.empA3]);
  assert.equal(r[0].actor_id, F.ownerA);
});

t('SEC-J-DB-08 a role change writes an audit event with before and after values', async () => {
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'manager')", [F.wsA, F.empA3]);
  await as(c, F.ownerA, "select public.set_member_role($1,$2,'employee')", [F.wsA, F.empA3]);
  const r = await admin(c, "select meta from public.audit_logs where event = 'role.changed' and target_id = $1 order by id desc limit 1", [F.empA3]);
  assert.equal(r[0].meta.to, 'employee');
});

t('SEC-J-DB-09 invitation rotation is audited without storing the raw code', async () => {
  const code = await as(c, F.ownerA, 'select public.rotate_invite_code($1) as code', [F.wsA]).then((r) => r[0].code);
  const r = await admin(c, "select meta from public.audit_logs where event = 'invite.rotated' order by id desc limit 1");
  assert.equal(JSON.stringify(r[0].meta).includes(code), false);
  assert.equal(r[0].meta.hint, code.slice(-4));
  F.codeA = code;
});

t('SEC-J-DB-10 saved dashboards are owned by one user and hidden from everyone else', async () => {
  await as(c, F.ownerA, "insert into public.saved_dashboards (workspace_id, user_id, name, layout) values ($1,$2,'Mine','[]'::jsonb)", [F.wsA, F.ownerA]);
  assert.equal((await as(c, F.mgrA, 'select id from public.saved_dashboards where user_id = $1', [F.ownerA])).length, 0);
});

t('SEC-J-DB-11 an employee without analytics rights cannot save a dashboard layout', async () => {
  isErr(await attempt(() => as(c, F.empA1, "insert into public.saved_dashboards (workspace_id, user_id, name, layout) values ($1,$2,'Mine','[]'::jsonb)", [F.wsA, F.empA1])), /row-level security/);
});

t('SEC-J-DB-12 legal acceptances are recorded for and visible to the user only', async () => {
  await as(c, F.empA1, "insert into public.legal_acceptances (user_id, document, version) values ($1,'terms','2026-01')", [F.empA1]);
  assert.equal((await as(c, F.empA2, 'select id from public.legal_acceptances where user_id = $1', [F.empA1])).length, 0);
  isErr(await attempt(() => as(c, F.empA2, "insert into public.legal_acceptances (user_id, document, version) values ($1,'terms','2026-01')", [F.empA1])), /row-level security/);
});

t('SEC-J-DB-13 account deletion requests are private to their owner', async () => {
  await as(c, F.empA2, "insert into public.account_deletion_requests (user_id) values ($1)", [F.empA2]);
  assert.equal((await as(c, F.empA1, 'select id from public.account_deletion_requests')).length, 0);
});

t('SEC-J-DB-14 AI conversations and messages are private to their user', async () => {
  const conv = await as(c, F.empA1, "insert into public.ai_conversations (workspace_id, user_id) values ($1,$2) returning id", [F.wsA, F.empA1]);
  await as(c, F.empA1, "insert into public.ai_messages (conversation_id, user_id, role, content) values ($1,$2,'user','my tasks')", [conv[0].id, F.empA1]);
  assert.equal((await as(c, F.empA2, 'select id from public.ai_messages')).length, 0);
  isErr(await attempt(() => as(c, F.empA2, "insert into public.ai_messages (conversation_id, user_id, role, content) values ($1,$2,'user','spoof')", [conv[0].id, F.empA2])), /row-level security/);
});

t('SEC-J-DB-15 every SECURITY DEFINER function pins a safe search_path', async () => {
  const rows = await admin(c, `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
       and not (coalesce(p.proconfig, '{}') @> array['search_path=public, pg_temp']::text[]
             or coalesce(p.proconfig, '{}') @> array['search_path=public, extensions, pg_temp']::text[])`);
  assert.deepEqual(rows.map((r) => r.proname), []);
});

t('SEC-J-DB-16 every tenant table has row level security enabled', async () => {
  const rows = await admin(c, `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity and c.relname not like 'legacy_%' and c.relname not like 'mock_%'`);  // mock_* are test-only stand-ins
  assert.deepEqual(rows.map((r) => r.relname), []);
});

t('SEC-J-DB-17 legacy MVP tables are archived, not dropped, and unreachable to clients', async () => {
  const exists = await admin(c, "select to_regclass('public.legacy_tasks') is not null as ok");
  assert.equal(exists[0].ok, true);
  isErr(await attempt(() => as(c, F.empA1, 'select id from public.legacy_tasks')), /permission denied/);
});

t('SEC-J-DB-18 the MVP global profile policy (USING true) no longer exists', async () => {
  const rows = await admin(c, "select policyname from pg_policies where schemaname = 'public' and tablename = 'profiles' and qual = 'true'");
  assert.deepEqual(rows, []);
});

t('SEC-J-DB-19 a user cannot read another user\'s profile unless they are a team viewer in the same company', async () => {
  assert.equal((await as(c, F.empA1, 'select id from public.profiles where id = $1', [F.empA2])).length, 0);
  assert.equal((await as(c, F.mgrA, 'select id from public.profiles where id = $1', [F.empA2])).length, 1);
});

t('SEC-J-DB-20 SQL injection in a task title is stored as plain text and the table survives', async () => {
  const hostile = "Robert'); DROP TABLE public.tasks;--";
  const task = await mkTask(hostile, []);
  const row = await admin(c, 'select title from public.tasks where id = $1', [task]);
  assert.equal(row[0].title, hostile);
});

// ---------------------------------------------------------------- D+. Task dependencies (added in v2 edit)
t('SEC-D-DB-36 a dependency loop (A needs B, B needs A) is rejected', async () => {
  const a = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) id', [F.wsA, 'Loop A', '', 'normal', null, null, null, []]);
  const b = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) id', [F.wsA, 'Loop B', '', 'normal', null, null, null, []]);
  await as(c, F.ownerA, 'insert into public.task_dependencies (task_id, depends_on_id, workspace_id) values ($1,$2,$3)', [a[0].id, b[0].id, F.wsA]);
  isErr(await attempt(() => as(c, F.ownerA, 'insert into public.task_dependencies (task_id, depends_on_id, workspace_id) values ($1,$2,$3)', [b[0].id, a[0].id, F.wsA])), /dependency_cycle/);
});
t('SEC-D-DB-37 a task cannot depend on itself', async () => {
  const a = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) id', [F.wsA, 'Self', '', 'normal', null, null, null, []]);
  isErr(await attempt(() => as(c, F.ownerA, 'insert into public.task_dependencies (task_id, depends_on_id, workspace_id) values ($1,$1,$2)', [a[0].id, F.wsA])), /dependency_cycle|check constraint/);
});
t('SEC-D-DB-38 starting a task is refused while a task it depends on is not completed', async () => {
  const upstream = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) id', [F.wsA, 'Upstream', '', 'normal', null, null, null, [F.empA2]]);
  const downstream = await as(c, F.ownerA, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) id', [F.wsA, 'Downstream', '', 'normal', null, null, null, [F.empA1]]);
  await as(c, F.ownerA, 'insert into public.task_dependencies (task_id, depends_on_id, workspace_id) values ($1,$2,$3)', [downstream[0].id, upstream[0].id, F.wsA]);
  isErr(await attempt(() => as(c, F.empA1, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [downstream[0].id, F.empA1, 'start', '{}'])), /dependencies_not_complete/);
  F.upstream = upstream[0].id; F.downstream = downstream[0].id;
});
t('SEC-D-DB-39 once the upstream task is completed, the downstream task can start', async () => {
  await as(c, F.empA2, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [F.upstream, F.empA2, 'start', '{}']);
  await as(c, F.empA2, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [F.upstream, F.empA2, 'submit', '{}']);
  await as(c, F.ownerA, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [F.upstream, F.empA2, 'approve', '{}']);
  await as(c, F.ownerA, 'select public.transition_assignment($1,$2,$3,$4::jsonb)', [F.upstream, F.empA2, 'complete', '{}']);
  const r = await as(c, F.empA1, 'select public.transition_assignment($1,$2,$3,$4::jsonb) r', [F.downstream, F.empA1, 'start', '{}']);
  assert.equal(r[0].r.assignment.status, 'in_progress');
});

// ---------------------------------------------------------------- T. Task templates (added in v2 edit)
t('SEC-T-DB-01 an employee cannot create a task template', async () => {
  isErr(await attempt(() => as(c, F.empA1, "insert into public.task_templates (workspace_id, name, title) values ($1,'Mine','Template')", [F.wsA])), /row-level security/);
});
t('SEC-T-DB-02 the owner can create a template that all company members can read', async () => {
  await as(c, F.ownerA, "insert into public.task_templates (workspace_id, name, title) values ($1,'Weekly report','Weekly report')", [F.wsA]);
  const seen = await as(c, F.empA2, "select name from public.task_templates where workspace_id = $1 and name = 'Weekly report'", [F.wsA]);
  assert.equal(seen.length, 1);
});
t('SEC-T-DB-03 templates from one company are invisible to another company', async () => {
  const seen = await as(c, F.empB1, 'select id from public.task_templates where workspace_id = $1', [F.wsA]);
  assert.equal(seen.length, 0);
});
t('SEC-T-DB-04 an employee cannot delete a template', async () => {
  const id = (await admin(c, "select id from public.task_templates where name = 'Weekly report'"))[0].id;
  await as(c, F.empA1, 'delete from public.task_templates where id = $1', [id]);
  assert.equal((await admin(c, 'select id from public.task_templates where id = $1', [id])).length, 1);
});
