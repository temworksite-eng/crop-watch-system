import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { once } from 'node:events';
import { drainMessenger, messengerAccountRoutes, messengerWebhook, readMessengerConfig } from '../src/messenger.js';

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
  // This fixture runs the original pilot teardown. The new inbox depends on
  // contacts and is covered by the full migration replays and admin-inbox test.
  const files = (await readdir(migrations)).sort().filter(file => !file.endsWith('_admin_messenger_inbox.sql') && !file.endsWith('_conversation_case_tools.sql') && !file.endsWith('_shared_inbox.sql') && !file.endsWith('_cropwatch_personal_folders.sql') && !file.endsWith('_cropwatch_chat_actions.sql'));
  const caragaMigration = files.find((file) => file.endsWith('_cropwatch_caraga_locations.sql'));
  // The legacy replay test deliberately defers the location upgrade. Defer reads that depend on its columns too.
  const later = files.filter(file => /_(communication_reads|assisted_messenger|cropwatch_release_copy|cropwatch_observation_period|cropwatch_fieldlens_advisories|cropwatch_fieldlens_followups)\.sql$/.test(file));
  for (const file of files.filter((file) => file !== caragaMigration && !later.includes(file))) {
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
  for (const file of later) await db.exec(await readFile(new URL(file, migrations), 'utf8'));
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
    await db.query("update public.account_preferences set phone='+639171234567' where profile_id=any($1)",
      [[admin.id, technician.id, otherTechnician.id]]);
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
    const stagePhoto = async (actor, key) => (await db.query(
      "select * from cw_stage_media($1,$2,null,$3,'reply.webp','image/webp',70,null,$4)",
      [actor.id, key, 'a'.repeat(64), id])).rows[0];
    await assert.rejects(stagePhoto(technician, randomUUID()), { code: '42501' });
    const pending = await stagePhoto(otherTechnician, randomUUID());
    for (const actor of [admin, otherTechnician]) {
      const key = randomUUID();
      const upload = await stagePhoto(actor, key);
      assert.equal((await stagePhoto(actor, key)).id, upload.id);
      await db.exec('reset role');
      await db.query("insert into storage.objects values ('cropwatch-case-media',$1)", [upload.object_path]);
      await db.exec('set role service_role');
      await assert.rejects(ask(actor, randomUUID(), null, 'message', '', upload.id), { code: 'CW409' });
      await ask(actor, key, null, 'message', '', upload.id);
      await ask(actor, key, null, 'message', '', upload.id);
      const result = await detail(farmer);
      assert.equal(result.messages.filter(m => m.id === key).length, 1);
      assert.equal(result.messages.at(-1).photo_name, 'reply.webp');
    }
    await organize(admin, 'link', { reference_number: report.reference_number });
    await assert.rejects(ask(otherTechnician, pending.scope_key, null, 'message', '', pending.id), { code: 'P0002' });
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

  await t.test('signed Messenger round trip, consent, role isolation and rollback', async suite => {
    try {
      await testMessenger(suite, db, { farmer, farmerTwo, admin, technician, otherTechnician }, asUser);
    } finally {
      await db.exec('reset role');
    }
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

async function testMessenger(t, db, { farmer, farmerTwo, admin, technician, otherTechnician }, asUser) {
  const metaEnv = {
    CROPWATCH_MESSENGER_ENABLED: '1', CROPWATCH_META_PAGE_ID: '1000',
    CROPWATCH_META_APP_SECRET: 'a'.repeat(32), CROPWATCH_META_PAGE_TOKEN: 'fixture-token'.repeat(4),
    CROPWATCH_META_VERIFY_TOKEN: 'v'.repeat(40), CROPWATCH_META_GRAPH_VERSION: 'v27.0',
  };
  const meta = readMessengerConfig(metaEnv, true);
  assert.equal(readMessengerConfig({}, true), null);
  assert.throws(() => readMessengerConfig(metaEnv, false));
  assert.throws(() => readMessengerConfig({ ...metaEnv, CROPWATCH_META_PAGE_TOKEN: '' }, true));
  await asUser(farmer, () => assert.rejects(db.query('select public.cw_messenger_claim($1)', [meta.pageId]), { code: '42501' }));
  await db.query("update public.account_preferences set phone='+639171234567' where profile_id=any($1)", [
    [farmer.id, admin.id, technician.id, otherTechnician.id],
  ]);
  await db.exec('set role service_role');

  // Use the real database migration and web routes. Only Supabase's HTTP transport,
  // authenticated user fixture and Meta's Send API are replaced.
  const service = { async rpc(procedure, args) {
    const fields = Object.keys(args).map((arg, index) => arg + ' => $' + (index + 1)).join(',');
    const statement = procedure === 'cw_messenger_claim'
      ? 'select * from public.' + procedure + '(' + fields + ')'
      : 'select public.' + procedure + '(' + fields + ') as value';
    try {
      const { rows } = await db.query(statement, Object.values(args));
      return { data: procedure === 'cw_messenger_claim' ? rows : rows[0].value };
    } catch (error) {
      return { error };
    }
  } };
  const actors = [farmer, farmerTwo, admin, technician, otherTechnician];
  const app = express();
  app.use('/webhooks/messenger', messengerWebhook(meta, service));
  app.use('/api', express.json(), messengerAccountRoutes(meta, service, (req, res, next) => {
    req.actor = actors.find(actor => actor.id === req.get('x-test-actor'));
    if (!req.actor) return res.sendStatus(401);
    next();
  }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).send(error.message));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const host = 'http://127.0.0.1:' + server.address().port;
  const webhook = host + '/webhooks/messenger';
  const origin = 'https://cropwatch.example';
  const send = async (psid, payload, page = meta.pageId, signature = true, timestamp = Date.now()) => {
    const body = JSON.stringify({ object: 'page', entry: [{ id: page, messaging: [
      { sender: { id: psid }, recipient: { id: page }, timestamp, ...payload },
    ] }] });
    const digest = createHmac('sha256', meta.appSecret).update(body).digest('hex');
    return fetch(webhook, { method: 'POST', body, headers: {
      'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + (signature ? digest : '0'.repeat(64)),
    } });
  };
  const sendMessage = (psid, text, mid = randomUUID()) => send(psid, { message: { mid, text } });
  const choose = (psid, action) => send(psid, { message: { mid: randomUUID(), quick_reply: { payload: action } } });
  const link = (actor, method = 'GET', body) => fetch(host + '/api/messenger/link', {
    method, headers: { 'x-test-actor': actor.id, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const sent = [];
  const pump = () => drainMessenger(meta, origin, service, async (url, request) => {
    assert.equal(url, 'https://graph.facebook.com/v27.0/1000/messages');
    assert.equal(request.headers.Authorization, 'Bearer ' + meta.pageToken);
    const payload = JSON.parse(request.body);
    assert.equal(payload.messaging_type, 'RESPONSE');
    const id = 'graph-' + (sent.length + 1);
    sent.push({ ...payload, id });
    return Response.json({ message_id: id });
  });
  const messagesFor = psid => sent.filter(item => item.recipient.id === psid);
  const last = psid => messagesFor(psid).at(-1).message;
  const queue = async (psid) => (await db.query(
    'select state,event_key,attempts,content from cropwatch_private.messenger_outbound where page_id=$1 and psid=$2 order by id', ['1000', psid],
  )).rows;
  const threadFor = async psid => (await db.query('select thread_id from cropwatch_private.messenger_contacts where psid=$1', [psid])).rows[0].thread_id;
  const detail = async (actor, id) => (await db.query(
    'select public.cw_conversation_detail($1,$2,null) as value', [actor.id, id])).rows[0].value;
  const webReply = (actor, id, body) => db.query(
    "select public.cw_conversation_message($1,$2,$3,null,'update',$4,null)", [actor.id, id, randomUUID(), body]);
  const selectThread = (psid, id) => choose(psid, 'thread:' + id);
  const setTechnician = actor => db.query(
    "select public.cw_conversation_manage($1,$2,'assign',$3)", [admin.id, thread, { technician_id: actor.id }]);

  const beginLink = async (actor, psid, importText = false) => {
    await pump();
    const token = new URL(last(psid).text.split('\n').at(-1)).hash.slice(6);
    assert.match(token, /^[a-f0-9]{64}$/);
    const response = await link(actor, 'POST', { token, importText });
    assert.equal(response.status, 200, await response.text());
    assert.equal((await link(actor, 'POST', { token, importText })).status, 409);
    assert.equal((await (await link(actor)).json()).linked, false);
    await pump();
    assert.match(last(psid).text, /^CropWatch: link this Messenger chat to /);
    return last(psid).quick_replies[0].payload;
  };
  const pair = async (actor, psid) => {
    assert.equal((await choose(psid, 'menu')).status, 200);
    const confirm = await beginLink(actor, psid);
    assert.equal((await choose(psid, confirm)).status, 200);
    assert.equal((await (await link(actor)).json()).linked, true);
    await pump();
  };

  const challenge = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': meta.verifyToken, 'hub.challenge': '514' });
  assert.equal(await (await fetch(webhook + '?' + challenge)).text(), '514');
  challenge.set('hub.verify_token', 'wrong');
  assert.equal((await fetch(webhook + '?' + challenge)).status, 403);
  assert.equal((await fetch(host + '/api/messenger/link')).status, 401);
  assert.equal((await send('2000', { message: { text: 'Bad signature' } }, '1000', false)).status, 401);
  await send('2000', { message: { text: 'Wrong Page' } }, '9999');
  await send('2000', { message: { text: 'Echo', is_echo: true } });
  await send('2000', { message: { text: 'Stale' } }, '1000', true, Date.now() - 25 * 60 * 60_000);
  assert.equal((await db.query('select count(*)::int as n from cropwatch_private.messenger_inbound')).rows[0].n, 0);

  const mid = 'farmer-first';
  assert.equal((await sendMessage('2000', 'Brown edges on the fictional rice leaves.', mid)).status, 200);
  await sendMessage('2000', 'This replay must be ignored.', mid);
  const confirm = await beginLink(farmer, '2000', true);
  await choose('2001', confirm);
  assert.equal((await (await link(farmer)).json()).linked, false);
  await choose('2000', confirm);
  const thread = await threadFor('2000');
  assert.ok(thread);
  assert.equal((await (await link(farmer)).json()).linked, true);
  assert.deepEqual((await detail(farmer, thread)).messages.map(m => m.body), ['Brown edges on the fictional rice leaves.']);
  await assert.rejects(detail(farmerTwo, thread), { code: 'P0002' });
  await pump();
  await sendMessage('2000', 'I first noticed it on Monday.', 'farmer-reply');
  await sendMessage('2000', 'I first noticed it on Monday.', 'farmer-reply');
  assert.equal((await detail(admin, thread)).messages.length, 2);
  assert.equal((await db.query('select count(*)::int as n from public.notifications where conversation_id=$1 and recipient_id=$2', [thread, admin.id])).rows[0].n, 2);
  await pump();

  await setTechnician(technician);
  await pair(technician, '2100');
  await pair(otherTechnician, '2200');
  await pair(admin, '2300');
  await selectThread('2200', thread);
  await pump();
  assert.match(last('2200').text, /unavailable/);
  await selectThread('2100', thread);
  await choose('2100', 'question');
  await sendMessage('2100', 'Are the newest leaves also affected?');
  assert.equal((await detail(farmer, thread)).messages.at(-1).kind, 'question');
  await pump();
  assert.match(last('2000').text, /Office request: Are the newest leaves also affected/);
  await selectThread('2300', thread);
  await choose('2300', 'update');
  await sendMessage('2300', 'We will check the example plot.');
  await pump();
  assert.match(last('2000').text, /Office update: We will check/);
  await webReply(technician, thread, 'Reply sent through the CropWatch web workflow.');
  await pump();
  assert.match(last('2000').text, /Reply sent through the CropWatch web workflow/);
  const outbound = messagesFor('2000').at(-1).id;
  await send('2000', { delivery: { mids: [outbound] } });
  assert.equal((await queue('2000')).at(-1).state, 'delivered');
  await send('2000', { read: { watermark: Date.now() } });
  assert.equal((await queue('2000')).at(-1).state, 'read');
  await setTechnician(otherTechnician);
  await sendMessage('2100', 'A stale selection must never add this.');
  await pump();
  await pump();
  await pump();
  assert.match(last('2100').text, /conversation is unavailable/i);
  assert.equal((await detail(farmer, thread)).messages.length, 5);

  await choose('2000', 'report');
  await sendMessage('2000', 'Rice');
  await sendMessage('2000', 'Brown tips in several plants.');
  await choose('2000', 'save-draft');
  for (let index = 0; index < 4; index++) await pump();
  const draft = new URL(last('2000').text.split('\n').at(-1)).searchParams.get('draft');
  const result = (await db.query('select * from public.cw_report_draft($1,$2)', [farmer.id, draft])).rows[0];
  assert.equal(result.snapshot.fields.crop, 'Rice');
  assert.equal((await db.query('select * from public.cw_report_draft($1,$2)', [farmerTwo.id, draft])).rows.length, 0);

  await send('2000', { message: { mid: 'attachment-fixture', attachments: [{ type: 'image', payload: { url: 'https://media.example/private' } }] } });
  await pump();
  assert.match(last('2000').text, /Open CropWatch to attach photos/);
  const report = (await db.query('select * from public.cw_create_incident($1,$2,$3,1::smallint,$4,$5,$6,$7,null,null)', [
    farmer.id, draft, 'a'.repeat(64), 'Rice', '2026-11-30', 'Not sure', 'Brown tips in several plants.',
  ])).rows[0];
  await pump();
  assert.match(last('2300').text, /New incident to review/);
  assert.doesNotMatch(last('2300').text, /Brown tips|CW-/);
  await choose('2000', 'reports');
  await choose('2100', 'reports');
  await pump();
  assert.match(last('2000').text, new RegExp(report.reference_number));
  assert.doesNotMatch(last('2100').text, new RegExp(report.reference_number));
  await db.query("select public.cw_staff_action($1,$2,'review',null,null,null)", [admin.id, report.id]);
  await pump();
  assert.match(last('2000').text, /One of your reports has an update/);

  // Eligible rate limiting is retried, ambiguous HTTP failure is recorded without a duplicate send.
  await choose('2000', 'menu');
  await drainMessenger(meta, origin, service, async () => new Response(null, { status: 429, headers: { 'retry-after': '30' } }));
  assert.equal((await queue('2000')).at(-1).state, 'pending');
  assert.equal((await queue('2000')).at(-1).attempts, 1);
  await db.query("update cropwatch_private.messenger_outbound set available_at=now() where psid='2000' and state='pending'");
  await drainMessenger(meta, origin, service, async () => new Response(null, { status: 503 }));
  assert.equal((await queue('2000')).at(-1).state, 'uncertain');
  await db.query("update cropwatch_private.messenger_contacts set last_message_at=now()-interval '25 hours' where psid='2000'");
  await webReply(otherTechnician, thread, 'Outside the Meta window.');
  await pump();
  assert.equal((await queue('2000')).at(-1).state, 'restricted');
  assert.match((await detail(farmer, thread)).messages.at(-1).body, /Outside the Meta window/);

  await choose('2400', 'menu');
  const expired = await beginLink(farmerTwo, '2400');
  await db.query("update cropwatch_private.messenger_link_codes set expires_at=now()-interval '1 minute' where psid='2400'");
  await choose('2400', expired);
  assert.equal((await (await link(farmerTwo)).json()).linked, false);
  await choose('2000', 'menu');
  await webReply(otherTechnician, thread, 'Queued before unlink.');
  assert.equal((await link(farmer, 'DELETE')).status, 204);
  await pump();
  assert.equal((await queue('2000')).at(-1).state, 'restricted');
  assert.equal((await (await link(farmer)).json()).linked, false);

  await db.exec('reset role');
  await db.exec(await readFile(new URL('../docs/messenger-pilot-down.sql', import.meta.url), 'utf8'));
  await db.exec('set role service_role');
  assert.equal((await db.query("select to_regclass('cropwatch_private.messenger_contacts') as table_name")).rows[0].table_name, null);
  assert.match((await detail(farmer, thread)).messages.at(-1).body, /Queued before unlink/);
  await db.exec('reset role');
}
