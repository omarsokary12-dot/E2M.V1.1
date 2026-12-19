// Storage bucket limits and object policies, run as real users against PostgreSQL (storage stand-in schema).
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const URL = process.env.TEST_DATABASE_URL;
const BLOCKED = !URL ? 'BLOCKED: TEST_DATABASE_URL not set' : (process.env.E2M_TEST_DB_ALLOW_RESET !== '1' || process.env.NODE_ENV !== 'test' ? 'BLOCKED: set NODE_ENV=test and E2M_TEST_DB_ALLOW_RESET=1 for an explicitly approved local test database' : false);
const t = (name, fn) => test(name, { skip: BLOCKED }, fn);
let c; let resetTestDatabase; let connect; let admin; let as; let attempt; let createAccount; const F = {};

before(async () => {
  if (BLOCKED) return;
  ({ resetTestDatabase } = require('../../scripts/db-reset'));
  ({ connect, admin, as, attempt, createAccount } = require('../helpers/db'));
  await resetTestDatabase(URL);
  c = await connect();
  await admin(c, fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'policies', 'storage.sql'), 'utf8'));
  F.a = await createAccount(c, { email: 'sa@x.test', fullName: 'A', meta: { account_type: 'company', company_name: 'StoreA' } });
  F.wsA = (await admin(c, 'select id from public.workspaces where owner_id = $1', [F.a]))[0].id;
  F.code = (await as(c, F.a, 'select public.get_onboarding_code() c'))[0].c;
  F.b = await createAccount(c, { email: 'sb@x.test', fullName: 'B', meta: { account_type: 'employee', invite_code: F.code } });
  F.x = await createAccount(c, { email: 'sx@y.test', fullName: 'X', meta: { account_type: 'company', company_name: 'OtherCo' } });
  F.task = (await as(c, F.a, 'select public.create_task($1,$2,$3,$4,$5,$6,$7,$8) id', [F.wsA, 'Evidence task', '', 'normal', null, null, null, [F.b]]))[0].id;
});
after(async () => { if (c) await c.end(); });

t('STO-01 avatar buckets are private with a 2 MB limit and image MIME allow-list only', async () => {
  const r = await admin(c, "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'");
  assert.equal(r[0].public, false);
  assert.equal(Number(r[0].file_size_limit), 2097152);
  assert.deepEqual(r[0].allowed_mime_types.sort(), ['image/jpeg', 'image/png', 'image/webp']);
});
t('STO-02 evidence bucket allows PDF and images but never executables or HTML', async () => {
  const r = await admin(c, "select allowed_mime_types from storage.buckets where id = 'task-evidence'");
  assert.equal(r[0].allowed_mime_types.some((m) => /html|javascript|executable|x-msdownload|svg/.test(m)), false);
});
t('STO-03 direct authenticated avatar object insertion is denied (server-mediated upload only)', async () => {
  const r = await attempt(() => as(c, F.b, "insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2) returning id", [`${F.b}/avatar-1.png`, F.b]));
  assert.equal(r.ok, false);
});
t('STO-04 a user cannot write an avatar into another user\'s folder', async () => {
  const r = await attempt(() => as(c, F.b, "insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)", [`${F.a}/avatar-x.png`, F.b]));
  assert.equal(r.ok, false);
});
t('STO-05 a colleague can read a teammate\'s avatar; an outsider cannot', async () => {
  await as(c, F.a, "insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)", [`${F.a}/avatar-owner.png`, F.a]);
  const colleague = await as(c, F.b, "select name from storage.objects where bucket_id = 'avatars' and name = $1", [`${F.a}/avatar-owner.png`]);
  const outsider = await as(c, F.x, "select name from storage.objects where bucket_id = 'avatars' and name = $1", [`${F.a}/avatar-owner.png`]);
  assert.equal(colleague.length, 1);
  assert.equal(outsider.length, 0);
});
t('STO-06 a non-assignee cannot attach evidence to a task', async () => {
  const outsider = await attempt(() => as(c, F.x, "insert into storage.objects (bucket_id, name, owner) values ('task-evidence', $1, $2)", [`${F.task}/proof.pdf`, F.x]));
  assert.equal(outsider.ok, false);
});
t('STO-07 direct assignee evidence object insertion is denied; trusted server mediation is required', async () => {
  const add = await attempt(() => as(c, F.b, "insert into storage.objects (bucket_id, name, owner) values ('task-evidence', $1, $2)", [`${F.task}/proof.pdf`, F.b]));
  assert.equal(add.ok, false);
});
t('STO-08 a workspace owner can read trusted evidence while an outsider cannot', async () => {
  await admin(c, "insert into storage.objects (bucket_id, name, owner) values ('task-evidence', $1, $2)", [`${F.task}/trusted-proof.pdf`, F.b]);
  const ownerRead = await as(c, F.a, "select name from storage.objects where bucket_id = 'task-evidence' and name = $1", [`${F.task}/trusted-proof.pdf`]);
  const outsiderRead = await as(c, F.x, "select name from storage.objects where bucket_id = 'task-evidence' and name = $1", [`${F.task}/trusted-proof.pdf`]);
  assert.equal(ownerRead.length, 1);
  assert.equal(outsiderRead.length, 0);
});
t('STO-09 a malformed folder name never causes an error in the policy (fails closed)', async () => {
  const r = await as(c, F.a, "select name from storage.objects where bucket_id = 'task-evidence' and name = 'not-a-uuid/x.pdf'");
  assert.equal(r.length, 0);
});

t('STO-10 direct conversation-file object insertion is denied even for a conversation member', async () => {
  const conv = (await as(c, F.a, 'select public.create_conversation($1,$2,$3,$4) as id', [F.wsA, 'direct', null, [F.b]]))[0].id;
  const add = await attempt(() => as(c, F.b, "insert into storage.objects (bucket_id, name, owner) values ('conversation-files', $1, $2)", [`${conv}/forged.pdf`, F.b]));
  assert.equal(add.ok, false);
});
