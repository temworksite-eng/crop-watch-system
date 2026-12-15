import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';
import { runPushDelivery } from '../src/push.js';

const source = new URL('database.test.js', import.meta.url);
const migrations = new URL('../supabase/migrations/', import.meta.url);
const fields = {
  province_code: '1630400000', municipality_code: '1630400000', barangay_code: '1630400007', barangay_name: 'Ampayon',
  crop: 'Rice', observed_on: '2026-01-01', observed_to: '2026-01-03', suspected_type: 'Others', suspected_issue: 'Flooding',
  description: 'Fictional leaves changed after a period of flooding.',
};
const draft = { fields, files: [] };
const changed = { fields: { ...fields, description: 'Changed on the second device.' }, files: [] };
const details = { municipality_code: fields.municipality_code, barangay_code: fields.barangay_code,
  barangay_name: fields.barangay_name, suspected_issue: fields.suspected_issue, observed_to: fields.observed_to };

async function setup(t, { includeParallelHistory = true } = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec((await readFile(source, 'utf8')).match(/const baseSql = `([\s\S]*?)`;/)[1]);
  const files = (await readdir(migrations)).sort();
  for (const file of files) {
    // This fixture exercises the older history without the parallel case-events schema.
    // Its optional indexes are covered by the full-history database tests.
    if (!includeParallelHistory && (file.startsWith('20261108093000_')
      || file.endsWith('_cropwatch_hosted_security_indexes.sql'))) continue;
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }
  async function identity(role) {
    const id = randomUUID();
    const session = randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)',
      [id, { full_name: 'Test ' + role, contact_phone: '+639120000000', role: 'administrator' }]);
    assert.equal((await db.query('select role from profiles where id=$1', [id])).rows[0].role, 'farmer');
    await db.query('update profiles set role=$2 where id=$1', [id, role]);
    await db.query('insert into auth.sessions values ($1,$2)', [session, id]);
    return { id, session };
  }
  async function asRole(role, who, work) {
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(who ? { sub: who.id, session_id: who.session } : {})]);
    await db.exec('set role ' + role);
    try { return await work(); } finally { await db.exec('reset role'); }
  }
  const service = (work) => asRole('service_role', null, work);
  return { db, identity, asRole, service };
}

test('mobile sync preserves owner, conflicting revisions, confirmed receipts, and storage transaction', async t => {
  const { db, identity, asRole, service } = await setup(t, { includeParallelHistory: false });
  const farmer = await identity('farmer');
  const other = await identity('farmer');
  const tech = await identity('technician');
  const key = randomUUID();
  const write = (account, version, snapshot, id = key) => db.query(
    'select cw_mobile_write_draft($1,$2,$3,$4) version', [account.id, id, version, snapshot]);
  const submit = (account, version, hash = 'a'.repeat(64), media = [], observedTo = fields.observed_to) => db.query(
    'select * from cw_mobile_submit_report($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10,$11)',
    [account.id, key, hash, fields.crop, fields.observed_on, fields.suspected_type, fields.description,
      { ...details, observed_to: observedTo }, [], media, version]);
  await service(async () => {
    assert.equal((await write(farmer, 0, draft)).rows[0].version, 1);
    assert.equal((await write(farmer, 0, draft)).rows[0].version, 1);
    assert.equal((await write(farmer, 1, changed)).rows[0].version, 2);
    await assert.rejects(write(farmer, 1, draft), { code: 'CW409' });
    await assert.rejects(write(tech, 0, draft), { code: '42501' });
    assert.equal((await db.query('select * from cw_mobile_drafts($1)', [other.id])).rows.length, 0);
    await assert.rejects(submit(other, 2), { code: 'CW409' });
    await assert.rejects(submit(farmer, 1), { code: 'CW409' });
    await assert.rejects(submit(farmer, 2, 'a'.repeat(64), [], '2025-12-31'), { code: '22023' });
    await assert.rejects(submit(farmer, 2, 'a'.repeat(64), [randomUUID()]), { code: 'CW409' });
    assert.equal((await db.query('select * from cw_mobile_drafts($1)', [farmer.id])).rows[0].version, 2);
    const report = (await submit(farmer, 2)).rows[0];
    assert.match(report.reference_number, /^CW-/);
    const observation = await db.query('select observed_on::text, observed_to::text from incidents where id=$1', [report.id]);
    assert.deepEqual(observation.rows[0], { observed_on: fields.observed_on, observed_to: fields.observed_to });
    assert.equal((await submit(farmer, 2)).rows[0].id, report.id);
    await assert.rejects(submit(farmer, 2, 'b'.repeat(64)), { code: 'CW409' });
    await assert.rejects(write(farmer, 2, changed), { code: 'CW409' });
    assert.equal((await db.query('select * from cw_mobile_drafts($1)', [farmer.id])).rows.length, 0);
    assert.equal((await db.query('select count(*)::int n from incidents')).rows[0].n, 1);
    const removed = randomUUID();
    await write(farmer, 0, draft, removed);
    await write(farmer, 1, null, removed);
    await assert.rejects(write(farmer, 1, draft, removed), { code: 'CW409' });
  });
  await asRole('authenticated', other, async () => {
    assert.equal((await db.query('select id from incidents where submission_key=$1', [key])).rows.length, 0);
    await assert.rejects(db.query('select * from cw_mobile_drafts($1)', [farmer.id]), { code: '42501' });
    await assert.rejects(db.query('select * from cropwatch_private.mobile_report_drafts'), { code: '42501' });
  });
});

test('existing inbox drives opt-in push, honors reassignment and revocation, and avoids duplicate claims', async t => {
  const { db, identity, service, asRole } = await setup(t);
  const farmer = await identity('farmer'), admin = await identity('administrator');
  const tech = await identity('technician'), transfer = await identity('technician');
  const device = randomUUID(), device2 = randomUUID(), adminDevice = randomUUID(), farmerDevice = randomUUID(), hash = 'a'.repeat(64);
  const job = (recipient, incident, key, type) => db.query(
    'select cropwatch_private.event_notice($1,$2,$3,$4,$5,$6)', [recipient.id, incident, key, type, 'A private case title', 'A private message']);
  const register = (who, id, token) => db.query('select cw_mobile_push_register($1,$2,$3,$4,$5)',
    [who.id, who.session, id, 'ExpoPushToken[' + token + ']', hash]);
  const action = (who, incident, kind, techId = null, message = null) => db.query(
    'select * from cw_case_action($1,$2,$3,$4,$5,$6,$7,null,null,$8)',
    [who.id, incident, randomUUID(), hash, kind, techId, message, []]);
  const claim = () => db.query('select * from cw_mobile_push_preview_claim(50)');
  let caseId, revokedNotice;
  await service(async () => {
    await register(tech, device, 'test-token-one');
    await register(transfer, device2, 'test-token-two');
    await register(admin, adminDevice, 'test-token-admin');
    await register(farmer, farmerDevice, 'test-token-farmer');
    await db.query("update account_preferences set language='ceb' where profile_id=$1", [farmer.id]);
    const result = await db.query(
      'select * from cw_submit_report_with_attachments($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10)',
      [farmer.id, randomUUID(), hash, fields.crop, fields.observed_on, 'Others', fields.description, details, [], []]);
    caseId = result.rows[0].id;
    const report = (await claim()).rows;
    assert.equal(report.length, 2);
    assert.deepEqual(new Set(report.map(item => item.device_id)), new Set([adminDevice, farmerDevice]));
    assert.equal(report.find(item => item.device_id === farmerDevice).locale, 'ceb');
    assert.ok(report.every(item => item.preview_type === 'report_submitted' && !('message' in item)));
    assert.equal((await claim()).rows.length, 0);

    await action(admin, caseId, 'review');
    await action(admin, caseId, 'assign', tech.id);
    revokedNotice = (await db.query(
      "select id from notifications where recipient_id=$1 and event_type='case_assigned' and incident_id=$2", [tech.id, caseId],
    )).rows[0].id;
    await action(admin, caseId, 'transfer', transfer.id, 'Fictional handoff to the next technician.');
    const remaining = (await claim()).rows;
    assert.ok(remaining.some(item => item.device_id === device2));
    assert.ok(remaining.every(item => item.device_id !== device));
    assert.ok(remaining.some(item => item.preview_type === 'case_action:review'));
    await db.query('select cw_mobile_push_revoke($1,$2)', [device2, 'b'.repeat(64)]);
    assert.equal((await db.query('select id from cropwatch_private.mobile_devices where id=$1', [device2])).rows.length, 1);
    await db.query('select cw_mobile_push_revoke($1,$2)', [device2, hash]);
    assert.equal((await db.query('select id from cropwatch_private.mobile_devices where id=$1', [device2])).rows.length, 0);
    await job(tech, caseId, 'manual-off-limits', 'case_status');
    assert.ok((await claim()).rows.every(item => item.device_id !== device));
  });
  await asRole('authenticated', tech, async () => {
    assert.equal((await db.query('select id from incidents where id=$1', [caseId])).rows.length, 0);
    assert.equal((await db.query('select id from notifications where id=$1', [revokedNotice])).rows.length, 0);
    await assert.rejects(db.query('select * from cw_mobile_push_preview_claim(1)'), { code: '42501' });
  });
  await db.query('delete from auth.sessions where id=$1', [admin.session]);
  await service(async () => {
    await claim();
    assert.equal((await db.query('select id from cropwatch_private.mobile_devices where id=$1', [adminDevice])).rows.length, 0);
  });
});

test('bearer-only mobile route cannot use browser cookies or loosen existing website same-origin checks', async t => {
  const app = createApp({ ready: false, secure: false, origin: 'http://localhost:3000' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const cookie = { Cookie: 'cropwatch=placeholder' };
  assert.equal((await fetch(base + '/api/mobile/session', { headers: cookie })).status, 401);
  assert.equal((await fetch(base + '/api/mobile/incidents', { headers: cookie })).status, 401);
  assert.equal((await fetch(base + '/api/mobile/account', { method: 'PATCH', headers: cookie })).status, 401);
  assert.equal((await fetch(base + '/api/account', { method: 'PATCH', headers: { Authorization: 'Bearer test.jwt.here' } })).status, 403);
  assert.equal((await fetch(base + '/api/mobile/auth/sign-out', { method: 'POST' })).status, 404);
  const confirm = await fetch(base + '/auth/mobile-confirmation?code=test', { redirect: 'manual' });
  assert.equal(confirm.headers.get('location'), '/mobile-confirmation');
});

test('mobile configuration only exposes the declared public Supabase key types', async t => {
  const legacyKey = role => ['test', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'signature'].join('.');
  const supabaseUrl = 'https://cropwatch.example.org';
  const secretKey = 'sb_secret_server_test';
  const examples = [
    { publishableKey: 'sb_publishable_mobile_test', status: 200 },
    { publishableKey: legacyKey('anon'), status: 200 },
    { publishableKey: legacyKey('service_role'), status: 503 },
    { publishableKey: 'sb_secret_other_test', status: 503 },
    { publishableKey: 'unexpected-key', status: 503 },
  ];
  for (const { publishableKey, status } of examples) {
    const app = createApp({ ready: true, secure: false, origin: 'http://localhost:3000', supabaseUrl, publishableKey, secretKey });
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => server.close());
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/mobile/config');
    assert.equal(response.status, status);
    const payload = await response.json();
    if (status === 200) assert.deepEqual(payload, { supabaseUrl, publishableKey });
    else assert.deepEqual(payload, { error: 'The server needs a Supabase publishable key.' });
  }
});

test('push worker handles tickets, receipts, privacy, provider failure and invalid device tokens', async () => {
  const synthetic = (value, ticket = null) => ({ notification_id: randomUUID(), device_id: randomUUID(), lease: randomUUID(),
    push_token: 'ExpoPushToken[' + value + ']', attempts: 1, ticket, message: 'private information' });
  const jobs = [synthetic('test'), synthetic('invalid'), synthetic('receipt', 'ticket-2')];
  Object.assign(jobs[0], { preview_type: 'case_assigned', locale: 'ceb' });
  jobs[1].preview_type = '__proto__';
  const changes = [];
  const service = { rpc: async (name, args) => {
    if (name === 'cw_mobile_push_preview_claim') return { data: jobs };
    changes.push(args);
    return { data: null };
  } };
  const accessToken = 'test-access';
  const fetcher = async (url, request) => {
    assert.equal(request.headers.Authorization, 'Bearer ' + accessToken);
    const body = JSON.parse(request.body);
    if (url.endsWith('/send')) {
      assert.equal(JSON.stringify(body).includes('private information'), false);
      assert.deepEqual(body[0].data, { notificationId: jobs[0].notification_id });
      assert.equal(body[0].tag, jobs[0].notification_id);
      assert.equal(body[0].channelId, 'case-updates');
      assert.equal(body[0].priority, 'high');
      assert.equal(body[0].title, 'CropWatch');
      assert.equal(body[0].body, 'Gitugyan ang kaso sa teknisyan');
      assert.equal(body[1].body, 'Open CropWatch to see an update.');
      return Response.json({ data: [{ status: 'ok', id: 'ticket-1' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] });
    }
    assert.deepEqual(body.ids, ['ticket-2']);
    return Response.json({ data: { 'ticket-2': { status: 'ok' } } });
  };
  assert.equal(await runPushDelivery(service, accessToken, fetcher), 3);
  assert.deepEqual(changes.map(result => result.p_result), ['ticket', 'unregistered', 'finished']);
  changes.length = 0;
  assert.equal(await runPushDelivery(service, accessToken, async () => new Response('', { status: 503 })), 3);
  assert.deepEqual(changes.map(result => result.p_result), ['retry', 'retry', 'retry']);
});

test('the Android offline area picker uses the current website catalog', async () => {
  assert.deepEqual(await readFile(new URL('../mobile/assets/caraga.json', import.meta.url)),
    await readFile(new URL('../public/assets/geography/caraga.json', import.meta.url)));
});
