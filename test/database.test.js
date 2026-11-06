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
  create schema auth;
  create schema storage;
  grant usage on schema auth, storage to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb, is_anonymous boolean default false);
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users);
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
  for (const file of (await readdir(migrations)).sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }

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
  await db.query('delete from auth.sessions where id=$1', [farmer.session]);
  await asUser(farmer, async () => assert.equal((await readIncident()).rows.length, 0));
});
