import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

// The actual migrations run in PostgreSQL WASM. This fixture supplies only the
// Supabase-owned auth/storage tables and claims helpers that the migrations use.
const baseSql = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create function public.rls_auto_enable() returns event_trigger language plpgsql security definer as $$ begin return; end; $$;
  create schema auth;
  create schema storage;
  grant usage on schema auth, storage to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb, is_anonymous boolean default false);
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users, not_after timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt()->>'sub')::uuid;
  $$;
  create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text references storage.buckets(id), name text, primary key (bucket_id, name));
  alter table storage.objects enable row level security;
  grant select on storage.objects to authenticated, service_role;
  create policy test_unrelated_permissive_policy on storage.objects for select to authenticated using (true);
`;

test('CropWatch SQL workflow, atomic writes, raw RLS and session revocation', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(baseSql);
  const migrations = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(migrations)).sort();
  const caragaMigration = files.find((file) => file.endsWith('_cropwatch_caraga_locations.sql'));
  for (const file of files.filter((file) => file !== caragaMigration)) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }

  const helperGrant = (await db.query("select has_function_privilege('anon','public.rls_auto_enable()','execute') guest, has_function_privilege('authenticated','public.rls_auto_enable()','execute') member")).rows[0];
  assert.deepEqual(helperGrant,{guest:false,member:false});
  const securityMigration = files.find(file => file.endsWith('_cropwatch_hosted_security_indexes.sql'));
  await db.exec(await readFile(new URL(securityMigration,migrations),'utf8'));
  assert.equal((await db.query("select count(*)::int n from pg_indexes where indexname like 'cw_fk_%'")).rows[0].n,24);

  const releaseGuard = files.find((file) => file.endsWith('_cropwatch_release_guards.sql'));
  await db.exec("update storage.buckets set public=true where id='cropwatch-case-media'");
  await db.exec(await readFile(new URL(releaseGuard, migrations), 'utf8'));
  const buckets = await db.query('select public from storage.buckets');
  assert.equal(buckets.rows.length, 5);
  assert.ok(buckets.rows.every(bucket => bucket.public === false));

  async function identity(role) {
    const id = randomUUID();
    const session = randomUUID();
    await db.query('insert into auth.users (id, raw_user_meta_data) values ($1, $2)', [
      id, { full_name: `Fictional ${role}`, role: 'administrator' },
    ]);
    assert.equal((await db.query('select role from public.profiles where id=$1', [id])).rows[0].role, 'farmer');
    await db.query('update public.profiles set role=$2 where id=$1', [id, role]);
    await db.query('insert into auth.sessions values ($1, $2)', [session, id]);
    return { id, session };
  }

  async function asUser(user, callback) {
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: user.id, session_id: user.session, is_anonymous: false }),
    ]);
    await db.exec('set role authenticated');
    try { return await callback(); } finally { await db.exec('reset role'); }
  }

  const farmer = await identity('farmer');
  const farmerTwo = await identity('farmer');
  const admin = await identity('administrator');
  const technician = await identity('technician');
  const otherTechnician = await identity('technician');
  const key = randomUUID();
  const photoDigest = 'a'.repeat(64);
  const photoPath = `${farmer.id}/${key}/${photoDigest}.webp`;
  const params = [farmer.id, key, 'b'.repeat(64), 1, 'Fictional rice', '2026-01-01', 'Possible disease',
    'Brown marks on several leaves in the sample plot.', photoDigest, 70];
  const create = (args = params) => db.query('select * from public.cw_create_incident($1,$2,$3,$4::smallint,$5,$6,$7,$8,$9,$10)', args);
  const staff = (user, id, action, assignee = null, message = null, recommendations = null) =>
    db.query('select public.cw_staff_action($1,$2,$3,$4,$5,$6) as status', [user.id, id, action, assignee, message, recommendations]);

  await db.exec('set role service_role');
  await assert.rejects(create(), { code: 'CW409' });
  assert.equal((await db.query('select count(*)::int n from public.incidents')).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int n from public.status_history')).rows[0].n, 0);
  await db.exec('reset role');
  await db.query("insert into storage.objects values ('cropwatch-incident-photos', $1)", [photoPath]);

  await db.exec('set role service_role');
  const report = (await create()).rows[0];
  assert.match(report.reference_number, /^CW-\d+$/);
  assert.equal(report.replayed, false);
  const duplicate = (await create()).rows[0];
  assert.equal(duplicate.id, report.id);
  assert.equal(duplicate.replayed, true);
  await db.exec('reset role');
  await db.exec(await readFile(new URL(caragaMigration, migrations), 'utf8'));
  await db.exec('set role service_role');
  assert.equal((await create()).rows[0].id, report.id);
  assert.equal((await db.query('select barangay_id from public.incidents where id=$1', [report.id])).rows[0].barangay_id, 1);
  const altered = [...params];
  altered[2] = 'c'.repeat(64);
  await assert.rejects(create(altered), { code: 'CW409' });
  await assert.rejects(staff(admin, report.id, 'assign', technician.id), { code: 'CW409' });
  await db.exec('reset role');

  const readIncident = () => db.query('select id from public.incidents where id=$1', [report.id]);
  const readPhoto = () => db.query('select id from public.incident_photos where incident_id=$1', [report.id]);
  await asUser(farmer, async () => {
    assert.equal((await readIncident()).rows.length, 1);
    assert.equal((await readPhoto()).rows.length, 1);
    assert.equal((await db.query('select * from storage.objects')).rows.length, 0);
    await assert.rejects(db.query('select object_path from public.incident_photos'), { code: '42501' });
    await assert.rejects(create(), { code: '42501' });
    await assert.rejects(db.query("update public.profiles set role='administrator'"), { code: '42501' });
  });
  await asUser(technician, async () => assert.equal((await readIncident()).rows.length, 0));

  await db.exec('set role service_role');
  await staff(admin, report.id, 'review');
  await assert.rejects(staff(admin, report.id, 'assign', farmer.id), { code: '22023' });
  assert.equal((await db.query('select * from public.assignments')).rows.length, 0);
  assert.equal((await db.query('select * from public.status_history')).rows.length, 2);
  await staff(admin, report.id, 'assign', technician.id, 'Fictional staff assignment note.');
  await assert.rejects(staff(otherTechnician, report.id, 'investigate'), { code: '42501' });
  await staff(technician, report.id, 'investigate');
  await assert.rejects(staff(technician, report.id, 'resolve', null, 'Outcome without assessment.'), { code: 'CW409' });
  await staff(technician, report.id, 'assessment', null, 'Fictional internal assessment.', 'Check the sample plot again.');
  await staff(technician, report.id, 'release_update', null, 'The report was reviewed in this simulation.');
  await assert.rejects(staff(technician, report.id, 'resolve'), { code: '22023' });
  await staff(technician, report.id, 'resolve', null, 'The fictional case record is complete.');

  const rejectParams = [...params];
  rejectParams[1] = randomUUID();
  rejectParams[8] = rejectParams[9] = null;
  const rejected = (await create(rejectParams)).rows[0];
  await staff(admin, rejected.id, 'review');
  await assert.rejects(staff(admin, rejected.id, 'reject'), { code: '22023' });
  await staff(admin, rejected.id, 'reject', null, 'Sample report outside the crop incident workflow.');
  await db.exec('reset role');

  await asUser(technician, async () => {
    assert.equal((await readIncident()).rows.length, 1);
    assert.equal((await readPhoto()).rows.length, 1);
    assert.equal((await db.query('select * from public.findings')).rows.length, 3);
  });
  for (const denied of [farmerTwo, otherTechnician]) {
    await asUser(denied, async () => {
      assert.equal((await readIncident()).rows.length, 0);
      assert.equal((await readPhoto()).rows.length, 0);
      assert.equal((await db.query('select * from public.findings')).rows.length, 0);
    });
  }
  await asUser(admin, async () => {
    assert.equal((await db.query('select * from public.incidents')).rows.length, 2);
    assert.equal((await db.query('select * from public.assignments')).rows[0].assigned_by, admin.id);
    const history = (await db.query('select to_status, changed_by from public.status_history where incident_id=$1 order by id', [report.id])).rows;
    assert.deepEqual(history.map((entry) => entry.to_status), ['Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Resolved']);
    assert.deepEqual(history.map((entry) => entry.changed_by), [farmer.id, admin.id, admin.id, technician.id, technician.id]);
  });
  await asUser(farmer, async () => {
    assert.equal((await db.query('select * from public.assignments')).rows.length, 0);
    const findings = (await db.query('select kind, assessment, recommendations from public.findings order by id')).rows;
    assert.deepEqual(findings.map((finding) => finding.kind), ['update', 'outcome']);
    assert.ok(findings.every((finding) => !finding.assessment && !finding.recommendations));
    assert.ok((await db.query("select rejection_reason from public.status_history where to_status='Rejected'")).rows[0].rejection_reason);
  });
  await t.test('conversation intake, assignment, attachment privacy and farmer draft review', async () => {
    const id = randomUUID(), first = randomUUID(), reply = randomUUID();
    const ask = (actor, message, subject, kind, body, photo = null, thread = id) => db.query(
      'select public.cw_conversation_message($1,$2,$3,$4,$5,$6,$7)', [actor.id, thread, message, subject, kind, body, photo]);
    const detail = async (actor, thread = id) => (await db.query(
      'select public.cw_conversation_detail($1,$2,null) as result', [actor.id, thread])).rows[0].result;
    const organize = (actor, action, value, thread = id) => db.query(
      'select public.cw_conversation_manage($1,$2,$3,$4)', [actor.id, thread, action, value]);
    const readDraft = async (actor, draft) => (await db.query(
      'select * from public.cw_report_draft($1,$2)', [actor.id, draft])).rows;
    const photo = randomUUID();
    const path = farmer.id + '/conversation-fixture.webp';
    await db.exec('reset role');
    await db.query("insert into storage.objects values ('cropwatch-case-media',$1)", [path]);
    await db.query(`insert into cropwatch_private.staged_media(id,owner_id,scope_key,object_path,digest,original_name,content_type,size_bytes)
      values($1,$2,$3,$4,$5,'leaf.webp','image/webp',70)`, [photo, farmer.id, first, path, 'd'.repeat(64)]);
    await asUser(farmer, () => assert.rejects(detail(farmer), { code: '42501' }));
    await db.exec('set role service_role');
    await assert.rejects(ask(farmerTwo, first, 'Leaf marks', 'message', 'Please review.', photo), { code: 'CW409' });
    await assert.rejects(detail(farmerTwo), { code: 'P0002' });
    await ask(farmer, first, 'Leaf marks', 'message', 'Please review.', photo);
    await ask(farmer, first, 'Leaf marks', 'message', 'Please review.', photo);
    await assert.rejects(ask(farmer, first, 'Leaf marks', 'message', 'Changed text.', photo), { code: 'CW409' });
    assert.equal((await detail(admin)).messages.length, 1);
    assert.equal((await detail(farmer)).messages[0].photo_name, 'leaf.webp');
    assert.equal((await db.query("select count(*)::int n from public.notifications where recipient_id=$1 and conversation_id=$2", [admin.id, id])).rows[0].n, 1);
    await assert.rejects(detail(technician), { code: 'P0002' });
    const getPhoto = async actor => (await db.query('select * from public.cw_conversation_photo($1,$2,$3)', [actor.id, id, first])).rows;
    assert.equal((await getPhoto(farmerTwo)).length, 0);
    await assert.rejects(organize(technician, 'assign', { technician_id: technician.id }), { code: '42501' });
    await organize(admin, 'assign', { technician_id: otherTechnician.id });
    assert.equal((await getPhoto(otherTechnician))[0].object_path, path);
    await ask(otherTechnician, reply, null, 'question', 'When did the marks appear?');
    await ask(farmer, randomUUID(), null, 'message', 'Yesterday morning.');
    assert.equal((await detail(farmer)).messages[1].kind, 'question');
    assert.equal((await detail(farmer)).messages.length, 3);
    const replyNotices = (await db.query("select recipient_id from public.notifications where title='New message from a farmer' and conversation_id=$1", [id])).rows;
    assert.deepEqual(new Set(replyNotices.map(notice => notice.recipient_id)), new Set([admin.id, otherTechnician.id]));
    await organize(admin, 'link', { reference_number: report.reference_number });
    await assert.rejects(detail(otherTechnician), { code: 'P0002' });
    assert.equal((await getPhoto(otherTechnician)).length, 0);
    assert.equal((await detail(technician)).conversation.incident_id, report.id);
    assert.equal((await detail(farmer)).messages.some(m => m.body.includes('internal assessment')), false);
    await assert.rejects(organize(admin, 'assign', { technician_id: otherTechnician.id }), { code: 'CW409' });
    await assert.rejects(organize(admin, 'draft', { crop: 'Rice', description: 'Any draft goes here.' }), { code: 'CW409' });
    const draftThread = randomUUID();
    await ask(farmerTwo, randomUUID(), 'Another intake', 'message', 'Can you help with this crop?', null, draftThread);
    await assert.rejects(organize(admin, 'link', { reference_number: report.reference_number }, draftThread), { code: 'P0002' });
    await organize(admin, 'draft', { crop: 'Rice', description: 'Leaf marks for farmer review.' }, draftThread);
    const draft = (await detail(farmerTwo, draftThread)).conversation.draft_key;
    await organize(admin, 'draft', { crop: 'Rice', description: 'A repeated draft request.' }, draftThread);
    assert.equal((await detail(farmerTwo, draftThread)).conversation.draft_key, draft);
    assert.equal((await readDraft(farmer, draft)).length, 0);
    assert.equal((await readDraft(farmerTwo, draft))[0].snapshot.fields.crop, 'Rice');
    const converted = (await create([farmerTwo.id, draft, 'f'.repeat(64), 1, 'Rice', '2026-01-01',
      'Not sure', 'Farmer reviewed these leaf marks.', null, null])).rows[0];
    const after = (await detail(farmerTwo, draftThread)).conversation;
    assert.equal(after.draft_key, null);
    assert.equal(after.incident_id, converted.id);
    assert.equal((await readDraft(farmerTwo, draft))[0].report.id, converted.id);
    await db.exec('reset role');
  });

  const expires = new Date(Date.now() - 60_000).toISOString();
  await db.query('update auth.sessions set not_after=$1 where id=$2', [expires, farmer.session]);
  await asUser(farmer, async () => {
    assert.equal((await db.query('select count(*)::int as count from public.incidents')).rows[0].count, 0);
  });
  await asUser({ ...farmer, session: 'invalid' }, async () => {
    assert.equal((await db.query('select count(*)::int as count from public.incidents')).rows[0].count, 0);
  });
  await db.query('delete from auth.sessions where id=$1', [farmer.session]);
  await asUser(farmer, async () => assert.equal((await readIncident()).rows.length, 0));
});

test('Expanded workflow preserves privacy for verification, notifications, accounts and monitoring', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(baseSql);
  const migrations = new URL('../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(file, migrations), 'utf8'));

  async function identity(role) {
    const id = randomUUID();
    const session = randomUUID();
    await db.query('insert into auth.users (id, raw_user_meta_data) values ($1, $2)', [id, { name: 'New ' + role, role: 'administrator' }]);
    assert.equal((await db.query('select role from public.profiles where id=$1', [id])).rows[0].role, 'farmer');
    await db.query('update public.profiles set role=$2 where id=$1', [id, role]);
    await db.query('insert into auth.sessions values ($1,$2)', [session, id]);
    return { id, session };
  }

  async function inRole(role, user, callback) {
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(user ? { sub: user.id, session_id: user.session } : {})]);
    await db.exec('set role ' + role);
    try { return await callback(); } finally { await db.exec('reset role'); }
  }

  const farmer = await identity('farmer');
  const other = await identity('farmer');
  const admin = await identity('administrator');
  const tech = await identity('technician');
  const secondTech = await identity('technician');
  const key = randomUUID();
  const photos = ['c', 'd'].map((letter) => ({ digest: letter.repeat(64), bytes: 95 }));
  for (const photo of photos) await db.query("insert into storage.objects values ('cropwatch-incident-photos', $1)", [farmer.id + '/' + key + '/' + photo.digest + '.webp']);
  const submit = (files) => db.query('select * from public.cw_submit_report($1,$2,$3,1::smallint,$4,$5,$6,$7,$8::jsonb,$9::jsonb)', [
    farmer.id, key, 'a'.repeat(64), 'Rice', '2026-01-01', 'Not sure', 'Leaves have small brown spots in a row.',
    { symptoms: 'Brown leaf spots', location_notes: 'Near the community irrigation path' }, JSON.stringify(files),
  ]);
  const action = (actor, report, kind, message = null, technician = null) =>
    db.query('select public.cw_staff_action($1,$2,$3,$4,$5,null) status', [actor.id, report, kind, technician, message]);
  let report;
  await inRole('service_role', null, async () => {
    const missing = [{ ...photos[1], digest: 'e'.repeat(64) }];
    await assert.rejects(submit([photos[0], ...missing]), { code: 'CW409' });
    assert.equal((await db.query('select * from public.incidents')).rows.length, 0);
    assert.equal((await db.query('select * from public.notifications')).rows.length, 0);
    report = (await submit(photos)).rows[0];
    assert.equal((await submit(photos)).rows[0].id, report.id);
    assert.equal((await db.query('select id from public.incident_photos')).rows.length, 2);
    await action(admin, report.id, 'review');
    await action(admin, report.id, 'review_note', 'Confidential triage note');
    await action(admin, report.id, 'request_info', 'Please describe where the spots appeared.');
    await assert.rejects(action(other, report.id, 'clarify', 'This is not my case.'), { code: '42501' });
    assert.equal((await action(farmer, report.id, 'clarify', 'On the lower leaves first.')).rows[0].status, 'Under Review');
    await action(admin, report.id, 'assign', null, tech.id);
    await assert.rejects(db.query('select public.cw_manage_account($1,$2,$3,false,$4)', [admin.id, tech.id, 'farmer', 'Access changed']), { code: 'CW409' });
    await action(admin, report.id, 'transfer', 'Coverage changed for the reporting area.', secondTech.id);
    await assert.rejects(action(tech, report.id, 'investigate'), { code: '42501' });
    await action(secondTech, report.id, 'investigate');
    await assert.rejects(action(secondTech, report.id, 'verify', 'Review needed first.'), { code: 'CW409' });
    await action(secondTech, report.id, 'request_info', 'Please confirm the observation date.');
    assert.equal((await action(farmer, report.id, 'clarify', 'I confirmed the observation date.')).rows[0].status, 'Under Investigation');
    await action(secondTech, report.id, 'assessment', 'Staff-only observation notes.');
    await action(secondTech, report.id, 'verify', 'Technician documented verification.');
    await action(secondTech, report.id, 'resolve', 'The case follow-up was documented.');
    await action(admin, report.id, 'close', 'Follow-up complete.');
    await db.query('select public.cw_save_area($1,1::smallint,$2,true,8.15,125.12)', [admin.id, 'Fictional QA reporting area']);
    await db.query('select public.cw_save_account($1,$2,$3,$4,false)', [farmer.id, 'Updated farmer', '+639191234567', 'ceb']);
  });

  await inRole('authenticated', farmer, async () => {
    const summary = (await db.query('select public.cw_dashboard_summary() summary')).rows[0].summary;
    assert.deepEqual([summary.total, summary.verified, summary.closed], [1, 1, 1]);
    assert.equal((await db.query('select * from public.cw_monitoring(null,null)')).rows.length, 0);
    assert.equal((await db.query('select id from public.case_notes')).rows.length, 0);
    assert.equal((await db.query('select id from public.audit_events')).rows.length, 0);
    assert.equal((await db.query('select language from public.account_preferences')).rows[0].language, 'ceb');
    const notices = (await db.query('select id, message from public.notifications')).rows;
    assert.ok(notices.some((entry) => entry.message.endsWith('Needs More Information')));
    await db.query('update public.notifications set read_at=now() where id=$1', [notices[0].id]);
    await assert.rejects(db.query("update public.notifications set message='edited'"), { code: '42501' });
    await assert.rejects(db.query("select public.cw_manage_account($1,$1,'technician',true,'role escalation')", [farmer.id]), { code: '42501' });
  });

  await inRole('authenticated', other, async () => {
    assert.equal((await db.query('select id from public.notifications')).rows.length, 0);
    assert.deepEqual((await db.query('select profile_id from public.account_preferences')).rows.map(row => row.profile_id), [other.id]);
  });
  await inRole('authenticated', tech, async () => assert.equal((await db.query('select * from public.cw_monitoring(null,null)')).rows.length, 0));
  await inRole('authenticated', secondTech, async () => {
    const areas = (await db.query("select * from public.cw_monitoring('rice','Closed')")).rows;
    assert.equal(Number(areas[0].report_count), 1);
    assert.equal(areas[0].latitude, 8.15);
  });
  await inRole('authenticated', admin, async () => assert.equal((await db.query('select id from public.audit_events')).rows.length, 2));

  await inRole('service_role', null, async () => {
    await assert.rejects(db.query('select public.cw_manage_account($1,$1,$2,false,$3)', [admin.id, 'farmer', 'Cannot change self']), { code: 'CW409' });
    await db.query('select public.cw_manage_account($1,$2,$3,false,$4)', [admin.id, secondTech.id, 'farmer', 'Completed assignments']);
  });
  await inRole('authenticated', secondTech, async () => {
    assert.equal((await db.query('select id from public.profiles')).rows.length, 0);
    assert.equal((await db.query('select id from public.incidents')).rows.length, 0);
  });

  const butuan = { municipality_code: '1630400000', barangay_code: '1630400007', barangay_name: 'Ampayon' };
  const submitLocation = (details) => db.query(
    "select * from public.cw_submit_report($1,$2,$3,null,'Corn','2026-01-01','Not sure','Several corn leaves have ragged holes.',$4,'[]')",
    [farmer.id, randomUUID(), 'd'.repeat(64), details],
  );
  await inRole('service_role', null, async () => {
    await assert.rejects(submitLocation({ ...butuan, province_code: '1600200000' }), { code: '23514' });
    const mapped = (await submitLocation(butuan)).rows[0];
    await submitLocation({ ...butuan, barangay_code: null, barangay_name: 'Unmatched sample area' });
    await action(admin, mapped.id, 'review');
    await action(admin, mapped.id, 'assign', null, tech.id);
  });
  const butuanAreas = () => db.query("select * from public.cw_monitoring(null, null, '1630400000', '1630400000')");
  await inRole('authenticated', admin, async () => {
    assert.deepEqual((await butuanAreas()).rows.map((row) => row.barangay_code), ['1630400007', null]);
  });
  await inRole('authenticated', tech, async () => {
    assert.deepEqual((await butuanAreas()).rows.map((row) => row.barangay_code), ['1630400007']);
  });
  for (const identity of [farmer, other, secondTech]) {
    await inRole('authenticated', identity, async () => assert.deepEqual((await butuanAreas()).rows, []));
  }
});

test('Messenger demo shares canonical conversations and keeps Page identity, consent, and delivery isolated', async t => {
  const { createHmac } = await import('node:crypto');
  const { default: express } = await import('express');
  const { default: sharp } = await import('sharp');
  const { digest } = await import('../src/messenger/meta.js');
  const { messengerWebhook, messengerRpc } = await import('../src/messenger/routes.js');
  const { createMessengerWorker } = await import('../src/messenger/worker.js');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(baseSql);
  const migrations = new URL('../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(file, migrations), 'utf8'));

  async function identity(role) {
    const id = randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, { full_name: 'Fixture ' + role }]);
    await db.query('update public.profiles set role=$2 where id=$1', [id, role]);
    await db.query("update public.account_preferences set phone='+639191234567' where profile_id=$1", [id]);
    return id;
  }

  const farmer = await identity('farmer');
  const other = await identity('farmer');
  const technician = await identity('technician');
  const administrator = await identity('administrator');
  const config = { id: '123456789', version: 'v25.0', secret: 'fixture-signing-secret', verify: 'fixture-verify-token',
    access: 'fixture-access-token', origin: 'https://cropwatch-demo.example' };
  const sql = {
    cw_messenger_ingest: ['p_page', 'p_events'],
    cw_messenger_account: ['p_page', 'p_actor', 'p_action', 'p_digest', 'p_thread'],
    cw_messenger_claim: ['p_page', 'p_direction'],
    cw_messenger_context: ['p_id', 'p_claim'],
    cw_messenger_apply: ['p_id', 'p_claim', 'p_actor', 'p_change', 'p_reply'],
    cw_messenger_prepare: ['p_id', 'p_claim'],
    cw_messenger_finish: ['p_id', 'p_claim', 'p_status', 'p_mid', 'p_delay'],
    cw_messenger_reports: ['p_actor'],
    cw_conversation_inbox: ['p_actor', 'p_incident', 'p_offset'],
    cw_stage_media: ['p_actor', 'p_scope', 'p_incident', 'p_digest', 'p_name', 'p_type', 'p_size', 'p_duration'],
  };
  const sets = new Set(['cw_messenger_claim', 'cw_messenger_reports', 'cw_conversation_inbox', 'cw_stage_media']);
  const clients = { service: {
    async rpc(name, args) {
      const values = sql[name].map(key => Array.isArray(args[key]) ? JSON.stringify(args[key]) : args[key]);
      const call = name + '(' + values.map((_, index) => '$' + (1 + index)).join(',') + ')';
      await db.exec('set role service_role');
      try {
        const result = await db.query(sets.has(name) ? 'select * from ' + call : 'select ' + call + ' as result', values);
        return { data: sets.has(name) ? result.rows : result.rows[0].result };
      } catch (error) { return { error }; }
      finally { await db.exec('reset role'); }
    },
    storage: { from: bucket => ({ upload: async path => {
      await db.query('insert into storage.objects values($1,$2)', [bucket, path]);
      return { data: { path } };
    } }) },
  } };
  const rpc = messengerRpc(clients);
  const ingress = express();
  ingress.use('/webhooks/meta/messenger', messengerWebhook(config, rpc));
  ingress.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = ingress.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/webhooks/meta/messenger';
  const verifyUrl = endpoint + '?hub.mode=subscribe&hub.challenge=4242&hub.verify_token=';
  assert.equal((await fetch(verifyUrl + 'wrong')).status, 403);
  assert.equal(await (await fetch(verifyUrl + config.verify)).text(), '4242');

  const sent = [];
  let sendFailure = null;
  const image = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#277c3c' } }).png().toBuffer();
  const worker = createMessengerWorker(config, clients, { rpc, transport: async (url, request) => {
    if (String(url) === 'https://example.xx.fbcdn.net/fixture.png') {
      assert.equal(request.redirect, 'error');
      return new Response(image, { headers: { 'content-type': 'image/png' } });
    }
    assert.equal(url, 'https://graph.facebook.com/' + config.version + '/' + config.id + '/messages');
    assert.equal(request.headers.Authorization, 'Bearer ' + config.access);
    const payload = JSON.parse(request.body);
    assert.equal(payload.messaging_type, 'RESPONSE');
    const mid = 'sent_' + sent.length;
    sent.push({ ...payload, mid });
    if (sendFailure === '429') return Response.json({ error: { code: 4 } }, { status: 429 });
    if (sendFailure === 'timeout') throw new Error('Simulated timeout');
    return Response.json({ message_id: mid });
  } });
  async function incoming(psid, body, { signed = true, page = config.id, extra = {} } = {}) {
    const raw = JSON.stringify({ object: 'page', entry: [{ id: page, messaging: [{
      sender: { id: psid }, recipient: { id: page }, timestamp: Date.now(), ...body, ...extra,
    }] }] });
    const signature = signed ? createHmac('sha256', config.secret).update(raw).digest('hex') : '0'.repeat(64);
    const response = await fetch(endpoint, { method: 'POST', headers: {
      'content-type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + signature,
    }, body: raw });
    await response.text();
    return response.status;
  }
  const psid = '1001';
  const jobs = async status => (await db.query('select count(*)::int n from cropwatch_private.messenger_jobs where status=$1', [status])).rows[0].n;
  const account = (actor, action, token = null, thread = null) => rpc('account', {
    p_page: config.id, p_actor: actor, p_action: action, p_digest: token ? digest(token) : null, p_thread: thread,
  });
  const connectToken = () => new URL(sent.at(-1).message.attachment.payload.buttons[0].url).hash.slice('#link='.length);
  const readMessages = async thread => (await db.query(
    'select body,sender_role,kind,photo_id from cropwatch_private.conversation_messages where conversation_id=$1 order by ordinal', [thread])).rows;
  const sendConversation = (actor, thread, kind, text) =>
    db.query('select public.cw_conversation_message($1,$2,$3,null,$4,$5,null)', [actor, thread, randomUUID(), kind, text]);
  const assign = (thread, actor) => db.query("select public.cw_conversation_manage($1,$2,'assign',$3)",
    [administrator, thread, { technician_id: actor }]);

  const first = { message: { mid: 'first', text: 'Leaves have brown spots.' } };
  assert.equal(await incoming(psid, first, { signed: false }), 403);
  assert.equal(await incoming(psid, first, { page: '999' }), 200);
  assert.equal(await incoming(psid, { message: { ...first.message, is_echo: true } }), 200);
  assert.equal(await jobs('pending'), 0);
  assert.equal(await incoming(psid, first), 200);
  assert.equal(await incoming(psid, first), 200);
  assert.equal(await jobs('pending'), 1);
  assert.equal(await worker.process('in'), true);
  assert.equal(await worker.process('out'), true);
  assert.match(sent.at(-1).message.attachment.payload.text, /demonstration/);
  const initial = connectToken();
  const { thread, imported } = await account(farmer, 'claim', initial);
  assert.equal(imported, 1);
  assert.deepEqual((await readMessages(thread)).map(row => row.body), [first.message.text]);
  await assert.rejects(account(other, 'claim', initial), { status: 404 });

  await incoming(psid, { message: { mid: 'reply-from-farmer', text: 'It spread overnight.' } });
  assert.equal(await worker.process('in'), true);
  assert.equal(await worker.process('out'), true);
  assert.equal((await readMessages(thread)).at(-1).sender_role, 'farmer');
  await incoming(psid, { message: { mid: 'photo', attachments: [
    { type: 'image', payload: { url: 'https://example.xx.fbcdn.net/fixture.png' } },
  ] } });
  await worker.process('in');
  await worker.process('out');
  assert.ok((await readMessages(thread)).at(-1).photo_id);

  await assign(thread, technician);
  await sendConversation(technician, thread, 'question', 'How many plots are affected?');
  await worker.process('out');
  assert.match(sent.at(-1).message.text, /Staff question/);
  const staffMid = sent.at(-1).mid;
  await incoming(psid, { delivery: { mids: [staffMid] } });
  await worker.process('in');
  assert.equal(await jobs('delivered'), 1);
  await incoming(psid, { read: { watermark: Date.now() } });
  await worker.process('in');
  assert.ok(await jobs('read') >= 1);

  await sendConversation(technician, thread, 'update', 'Test just before transfer.');
  await assign(thread, null);
  const count = sent.length;
  await worker.process('out');
  assert.equal(sent.length, count);
  assert.equal(await jobs('restricted'), 1);
  await assert.rejects(sendConversation(technician, thread, 'message', 'Unauthorized.'), { code: 'P0002' });

  // App-initiated referral proves control of this Page identity and is scoped to the signed-in starter.
  const referral = 'A'.repeat(43);
  await account(administrator, 'start', referral, thread);
  await incoming('1002', { referral: { ref: 'cw_' + referral } });
  await worker.process('in');
  await worker.process('out');
  const staffToken = connectToken();
  await assert.rejects(account(other, 'claim', staffToken), { status: 404 });
  assert.equal((await account(administrator, 'claim', staffToken)).thread, thread);
  await incoming('1002', { message: { mid: 'staff-cropwatch', text: 'Update: Inspection scheduled.' } });
  await worker.process('in');
  await worker.process('out');
  await worker.process('out');
  assert.equal((await readMessages(thread)).at(-1).kind, 'update');
  assert.ok(sent.some(item => item.recipient.id === psid && item.message.text?.includes('Inspection scheduled.')));

  const menus = [];
  for (const [person, recipient] of [[farmer, psid], [administrator, '1002'], [technician, '1003']]) {
    if (person === technician) {
      await incoming(recipient, { postback: { mid: 'tech-start', payload: 'GET_STARTED' } });
      await worker.process('in');
      await worker.process('out');
      await account(technician, 'claim', connectToken());
    }
    await incoming(recipient, { message: { mid: 'menu-' + recipient, text: 'Menu' } });
    await worker.process('in');
    await worker.process('out');
    menus.push(sent.at(-1).message.quick_replies.map(reply => reply.title));
  }
  assert.deepEqual(menus.map(entries => entries[0]), ['Report a problem', 'Active reports', 'Assignments']);

  const guided = [
    ['Report a problem', 'report'], ['Rice'], ['2026-12-01'], ['Butuan City'], ['Ampayon'],
    ['Brown markings developed on the leaf blades.'], ['Save draft', 'confirm'],
  ];
  for (const [index, [text, choice]] of guided.entries()) {
    await incoming(psid, { message: { mid: 'draft-' + index, text, ...(choice ? { quick_reply: { payload: choice } } : {}) } });
    await worker.process('in');
    await worker.process('out');
  }
  const draft = (await db.query('select snapshot from cropwatch_private.mobile_report_drafts where farmer_id=$1', [farmer])).rows[0];
  assert.equal(draft.snapshot.fields.barangay_code, '1630400007');
  assert.match(sent.at(-1).message.attachment.payload.buttons[0].url, /farmer\/report\?draft=/);
  const reportMessage = { message: { mid: 'submit', text: 'Submit report', quick_reply: { payload: 'submit' } } };
  await incoming(psid, reportMessage);
  await incoming(psid, reportMessage);
  await worker.process('in');
  await worker.process('out');
  // The Administrator also has a linked demo identity and receives the new report notice.
  await worker.process('out');
  assert.ok(sent.some(item => /Report submitted · CW-/.test(item.message.attachment?.payload.text || '')));
  assert.ok(sent.some(item => item.recipient.id === '1002' && /CW-\d+ has an update/.test(item.message.attachment?.payload.text || '')));
  const reports = await rpc('reports', { p_actor: farmer });
  assert.equal(reports.length, 1);
  assert.equal((await rpc('reports', { p_actor: technician })).length, 0);
  const caseAction = (action, body = null) => db.query(
    "select * from public.cw_case_action($1,$2,$3,$4,$5,null,$6,null,null,'{}')",
    [administrator, reports[0].id, randomUUID(), 'a'.repeat(64), action, body],
  );
  await caseAction('review');
  await worker.process('out');
  assert.match(sent.at(-1).message.attachment.payload.text, /CW-\d+ has an update/);
  await caseAction('review_note', 'Private fixture triage note.');
  assert.equal(await worker.process('out'), false);

  await sendConversation(administrator, thread, 'update', 'Window test.');
  await db.query("update cropwatch_private.messenger_links set last_interaction=now()-interval '25 hours' where page_id=$1 and psid=$2", [config.id, psid]);
  await worker.process('out');
  assert.equal(await jobs('restricted'), 2);

  sendFailure = '429';
  await incoming(psid, { message: { mid: 'rate', text: 'Menu' } });
  await worker.process('in');
  await worker.process('out');
  assert.equal(await jobs('pending'), 1);
  sendFailure = 'timeout';
  await db.exec("update cropwatch_private.messenger_jobs set available_at=now() where status='pending'");
  await worker.process('out');
  assert.equal(await jobs('uncertain'), 1);

  await incoming('1004', { message: { mid: 'expiry', text: 'Fixture expires.' } });
  await worker.process('in');
  sendFailure = null;
  await worker.process('out');
  const expired = connectToken();
  await db.query("update cropwatch_private.messenger_tokens set expires_at=now()-interval '1 minute' where digest=$1", [digest(expired)]);
  await assert.rejects(account(other, 'claim', expired), { status: 404 });
  assert.equal((await account(farmer, 'unlink')).linked, false);
  assert.equal((await account(farmer, 'status')).linked, false);
  assert.ok((await readMessages(thread)).length >= 5);

  await db.exec('set role authenticated');
  await assert.rejects(db.query('select * from cropwatch_private.messenger_links'), { code: '42501' });
  await assert.rejects(db.query('select public.cw_messenger_account($1,$2,$3,null,null)', [config.id, farmer, 'status']), { code: '42501' });
  await db.exec('reset role');
  const rollback = new URL('../supabase/rollbacks/20261211234000_cropwatch_messenger_demo.sql', import.meta.url);
  await db.exec(await readFile(rollback, 'utf8'));
  assert.ok((await readMessages(thread)).length >= 5);
});
