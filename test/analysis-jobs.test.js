import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { modelInfo, predictRice, processAnalysisJobs, registerAnalysisModel, researchConfigured } from '../src/analysis.js';

test('the versioned rice model rejects corrupt input and a dark decoded image and cannot release failed suggestions', async () => {
  assert.equal(modelInfo.suggestions_available, false);
  const dark = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#161616' } }).png().toBuffer();
  assert.deepEqual(await predictRice(Buffer.of(255, 216, 255)), { state: 'abstained', reason: 'unreadable', quality: [] });
  assert.ok((await predictRice(dark)).quality.includes('dark'));
  assert.equal(researchConfigured({ aiConsent: true, origin: 'https://cropwatch-caraga.onrender.com',
    analysisResearchOrigin: 'https://cropwatch-caraga.onrender.com' }), false);
});

test('private analysis lease, deduplication, model pause, reviewer and consent revocation follow current case access', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const fixture = await readFile(new URL('database.test.js', import.meta.url), 'utf8');
  await db.exec(fixture.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(dir)).sort();
  for (const file of files.filter(name => !name.endsWith('_cropwatch_caraga_locations.sql'))) {
    await db.exec(await readFile(new URL(file, dir), 'utf8'));
  }
  await db.exec(await readFile(new URL(files.at(-1), dir), 'utf8'));
  async function user(role) {
    const id = randomUUID(), session = randomUUID();
    await db.query('insert into auth.users values ($1,$2,false)', [id, { full_name: 'Test ' + role }]);
    await db.query('update profiles set role=$2 where id=$1', [id, role]);
    await db.query('insert into auth.sessions values ($1,$2)', [session, id]);
    return { id, session };
  }
  async function as(role, account, work) {
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify(account ? { sub: account.id, session_id: account.session, is_anonymous: false } : {}),
    ]);
    await db.exec('set role ' + role);
    try { return await work(); } finally { await db.exec('reset role'); }
  }
  const q = async (query, args = []) => (await db.query(query, args)).rows[0]?.value;
  const rpc = { rpc(name, args) { return { async abortSignal() {
    try {
      const params = Object.values(args);
      return { data: await q(`select ${name}(${params.map((_, i) => '$' + (i+1)).join(',')}) value`, params) };
    } catch (error) { return { error }; }
  } }; } };
  const farmer = await user('farmer'), other = await user('farmer'), tech = await user('technician'), admin = await user('administrator');
  const incident = await q(`insert into incidents(farmer_id,barangay_id,crop,observed_on,suspected_type,description,submission_key,submission_hash)
    values($1,1,'Rice',current_date,'Possible disease','A bounded isolated test',$2,$3) returning id value`,
  [farmer.id, randomUUID(), 'b'.repeat(64)]);
  const photo = await q(`insert into incident_photos(incident_id,object_path,content_type,size_bytes)
    values($1,'private/picture.webp','image/webp',100) returning id value`, [incident]);
  await db.query('insert into assignments(incident_id,technician_id,assigned_by) values($1,$2,$3)', [incident,tech.id,admin.id]);
  const scoped = (account, work) => as('authenticated', account, work);
  const service = work => as('service_role', null, work);
  const consent = allow => q('select cw_ai_consent($1,$2,$3)', [incident, photo, allow]);
  const settings = (enabled, rollout) => q('select cw_analysis_settings($1,$2,$3) value', [modelInfo.version,enabled,rollout]);
  const queue = () => q('select cw_analysis_queue($1,$2,$3,$4) value',[incident,photo,modelInfo.version,modelInfo.sha]);
  const read = () => q('select cw_analysis_case($1) value',[incident]);
  const claim = () => q('select cw_analysis_claim($1,$2) value',[modelInfo.version,modelInfo.sha]);
  await service(() => registerAnalysisModel(rpc));
  await scoped(admin, async () => {
    await db.exec("select cw_set_field_preference('aiConsent',true)");
    await settings(true,100);
  });
  await scoped(farmer, async () => {
    await assert.rejects(queue(), { code: '42501' });
    await consent(true);
  });
  const id = await scoped(farmer, queue);
  assert.equal(await scoped(farmer,queue),id);
  await scoped(other, async () => {
    await assert.rejects(read(), { code:'P0002' });
    await assert.rejects(queue(), { code:'42501' });
    await assert.rejects(claim(), { code:'42501' });
    await assert.rejects(db.query('select * from cropwatch_private.analysis_jobs'), { code:'42501' });
  });
  await scoped(admin, () => settings(false,0));
  assert.equal(await service(claim),null);
  await scoped(admin, () => settings(true,100));
  const preview = await service(claim);
  await service(() => assert.rejects(q('select cw_analysis_finish($1,$2,$3,$4) value',
    [preview.id, preview.lease, modelInfo.sha, { state: 'suggestions', suggestions: [] }]), { code: '22023' }));
  await db.query("update cropwatch_private.analysis_jobs set lease_until=now()-interval '1 second' where id=$1",[preview.id]);
  const result = await service(() => processAnalysisJobs(rpc, {
    readImage: async (_, job) => {
      assert.equal(job.bucket, 'cropwatch-incident-photos');
      return Buffer.of(1,2,3);
    },
  }));
  assert.deepEqual(result,{ processed:1,completed:1,retryOrFailed:0,discarded:0 });
  const review = decision => q('select cw_analysis_review($1,$2,$3,$4)', [incident,id,decision,null]);
  await scoped(tech, async () => {
    assert.equal((await read())[0].outcome.state,'abstained');
    await assert.rejects(review('agree'),{ code:'22023' });
    await review('inconclusive'); await review('inconclusive');
    assert.equal((await read())[0].reviews.length,1);
  });
  await db.query('delete from assignments where incident_id=$1',[incident]);
  await scoped(tech, () => assert.rejects(read(), { code:'P0002' }));
  await scoped(farmer, () => consent(false));
  assert.deepEqual(await scoped(farmer, read),[]);
  await scoped(farmer, () => consent(true));
  const pending = await scoped(farmer,queue);
  assert.notEqual(pending,id);
  const lease = await service(claim);
  assert.equal(lease.id,pending);
  await scoped(farmer,() => consent(false));
  await service(async () => assert.equal(await q('select cw_analysis_finish($1,$2,$3,$4) value',
    [lease.id,lease.lease,modelInfo.sha,{state:'abstained'}]),false));
  assert.equal(await q('select count(*)::int value from verified_diagnoses'),0);

  const requestId = randomUUID();
  const request = (image = photo) => q('select cw_request_photo_analysis($1,$2,$3,$4,$5) value',
    [incident,image,requestId,modelInfo.version,modelInfo.sha]);
  const manage = (job,action) => q('select cw_manage_photo_analysis($1,$2,$3,$4,$5)',
    [incident,job,action,modelInfo.version,modelInfo.sha]);
  await scoped(other, () => assert.rejects(request(), { code:'42501' }));
  await scoped(farmer, () => assert.rejects(request(randomUUID()), { code:'P0002' }));
  await scoped(admin, () => settings(false,0));
  await scoped(farmer, () => assert.rejects(request(), { code:'CW503' }));
  assert.deepEqual(await scoped(farmer,read),[]);
  await scoped(admin, () => settings(true,100));
  const newJob = await scoped(farmer,request);
  assert.equal(await scoped(farmer,request),newJob);
  await scoped(farmer, () => assert.rejects(request(randomUUID()), { code:'CW409' }));
  const newLease = await service(claim);
  await scoped(farmer, () => manage(newJob,'cancel'));
  await service(async () => assert.equal(await q('select cw_analysis_finish($1,$2,$3,$4) value',
    [newJob,newLease.lease,modelInfo.sha,{state:'abstained'}]),false));
  await scoped(farmer, () => manage(newJob,'retry'));
  assert.equal((await scoped(farmer,read))[0].state,'queued');
  await scoped(farmer,() => consent(false));
  assert.equal(await scoped(farmer,request),newJob);
  assert.deepEqual(await scoped(farmer,read),[]);
  await scoped(farmer, () => assert.rejects(manage(newJob,'retry'), { code:'P0002' }));
  assert.equal(await q("select count(*)::int value from audit_events where action like 'photo_analysis_%'"),2);
});
