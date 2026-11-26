import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { analyticsCsv } from '../src/routes/field-tools.js';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const fixture = new URL('database.test.js', import.meta.url);
const area = '1630400007';

async function database(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec((await readFile(fixture, 'utf8')).match(/const baseSql = `([\s\S]*?)`;/)[1]);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }
  async function identity(role, label) {
    const id = randomUUID(), session = randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)', [id, {
      full_name: label, phone: '+639123456789', contact_phone: '+639123456789',
    }]);
    await db.query('update profiles set role=$2 where id=$1', [id, role]);
    await db.query('insert into auth.sessions(id,user_id) values ($1,$2)', [session,id]);
    return { id, session };
  }
  async function as(role, user, callback) {
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify(user ? { sub: user.id, session_id: user.session } : {}),
    ]);
    await db.exec('set role ' + role);
    try { return await callback(); } finally { await db.exec('reset role'); }
  }
  return { db, identity, as };
}

test('case analytics and verified findings follow current assignments and protect small areas', async t => {
  const { db, identity, as } = await database(t);
  const q = db.query.bind(db);
  const farmer = await identity('farmer', 'Pilot Farmer');
  const other = await identity('farmer', 'Other Farmer');
  const tech = await identity('technician', 'Pilot Technician');
  const replacement = await identity('technician', 'Second Technician');
  const admin = await identity('administrator', 'Pilot Administrator');
  const actor = (user, action) => as('authenticated', user, action);
  const service = (action) => as('service_role', null, action);
  async function report(owner, verified = false) {
    return (await q(`insert into incidents (farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name,verified_at,created_at)
      values ($1,'Rice',current_date,'Possible disease','Fixture leaves with fictional symptoms.',
      $2,$3,$4,'1630400000',$5,'Ampayon',case when $6 then now() end, now()-interval '8 hours') returning id`,
    [owner.id, verified ? 'Verified' : 'Submitted', randomUUID(), 'a'.repeat(64), area, verified])).rows[0].id;
  }
  const incident = await report(farmer, true);
  const second = await report(other);
  const photo = randomUUID(), otherPhoto = randomUUID();
  const photos = `insert into incident_photos (id,incident_id,object_path,content_type,size_bytes) values
    ($1,$2,$3,'image/webp',60),($4,$5,$6,'image/webp',60)`;
  await q(photos,[photo,incident,farmer.id + '/field.webp',otherPhoto,second,other.id + '/field.webp']);
  await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[incident,tech.id,admin.id]);
  await q(`insert into status_history(incident_id,changed_by,actor_role,from_status,to_status,created_at) values
    ($1,$2,'administrator','Submitted','Under Review',now()-interval '6 hours'),
    ($1,$3,'technician','Verified','Resolved',now()-interval '2 hours')`,[incident,admin.id,tech.id]);
  const analyze = () => q('select cw_case_analytics(90) report').then(x => x.rows[0].report);
  const find = () => q('select * from verified_diagnoses where incident_id=$1',[incident]);
  const record = () => q("select cw_record_verified_finding($1,'Abiotic stress','Lodging from wind')",[incident]);

  await actor(farmer, async () => {
    await assert.rejects(analyze(), { code:'42501' });
    await assert.rejects(record(), { code:'42501' });
  });
  await actor(other, async () => assert.equal((await find()).rows.length,0));
  await actor(tech, async () => {
    await record(); await record();
    const summary = await analyze();
    assert.equal(summary.counts.total,1);
    assert.equal(summary.timing.first_average,2);
    assert.equal(summary.timing.resolution_median,6);
    assert.deepEqual(summary.groups.filter(row => row.kind === 'suspected').map(row => row.label),['Possible disease']);
    assert.deepEqual(summary.groups.filter(row => row.kind === 'verified').map(row => row.label),['Abiotic stress']);
    assert.deepEqual(summary.geography,[]);
  });
  await actor(farmer,async () => assert.equal((await find()).rows.length,1));
  assert.equal((await q('select status from incidents where id=$1',[incident])).rows[0].status,'Verified');
  await actor(admin,async () => {
    const summary=await analyze(); assert.equal(summary.counts.total,2); assert.deepEqual(summary.geography,[]);
  });
  await q('update assignments set technician_id=$1 where incident_id=$2',[replacement.id,incident]);
  await actor(tech,async () => {
    assert.equal((await find()).rows.length,0);
    await assert.rejects(record(),{code:'42501'});
    assert.equal((await analyze()).counts.total,0);
  });
  await actor(replacement,async () => assert.equal((await analyze()).counts.total,1));
  await q('delete from auth.sessions where id=$1',[replacement.session]);
  await actor(replacement,async () => assert.rejects(analyze(),{code:'42501'}));
  for (let i=0; i<3; i++) await report(await identity('farmer','Area Farmer '+i));
  await actor(admin,async () => assert.deepEqual((await analyze()).geography,[{label:'1630400000',total:5}]));
});

test('analytics CSV escapes executable cells and labels suspicions independently', () => {
  const value = analyticsCsv({ days: 30, counts:{ total:2 }, timing:{ first_count:0 }, reassignments:0, geography:[],
    groups:[{ kind:'crop', label:'  =1+1', total:1 },{ kind:'suspected',label:'Possible pest',total:1 },
      { kind:'conditions',label:'@payload',total:1 }] });
  assert.match(value,/"'  =1\+1"/);
  assert.match(value,/"Farmer suspected category","Possible pest","1"/);
  assert.match(value,/"Technician verified condition","'@payload","1"/);
});

test('retained HTTP routes require sessions and retired features stay unavailable',async t => {
  const app = createApp(readConfig({ APP_ORIGIN:'http://localhost:3000' }));
  const server = app.listen(0,'127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  if (!server.listening) await new Promise(resolve => server.once('listening',resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const route of ['/api/analytics','/api/mobile/analytics','/api/mobile/map-reports',
    '/api/mobile/push/devices/'+randomUUID(),'/api/web-push/settings']) {
    assert.equal((await fetch(base+route)).status,401,route);
  }
  for (const route of ['/api/mobile/stations','/api/field-tools','/api/mobile/field-tools','/api/field-tools/flags','/api/mobile/field-tools/flags',
    '/api/mobile/incidents/'+randomUUID()+'/ai-research','/api/photo-suggestions','/api/mobile/photo-suggestions',
    '/api/stations/'+randomUUID()+'/assignments','/api/mobile/stations/'+randomUUID()+'/assignments']) {
    assert.equal((await fetch(base+route)).status,404,route);
  }
  assert.equal((await fetch(base + '/api/web-push/subscription', {
    method:'PUT', headers:{ 'content-type':'application/json', origin:'https://other.test' }, body:'{}',
  })).status,403);
  assert.equal((await fetch(base + '/notifications/open/' + randomUUID(), { redirect:'manual' })).status,303);
  assert.equal((await fetch(base+'/api/gateway/stations/' + randomUUID() + '/readings',{
    method:'POST',headers:{ 'content-type':'application/json',origin:'http://localhost:3000' },body:'{"readings":[]}',
  })).status,404);
});

test('retirement revokes every AI and sensor overload while preserving core analytics and archived data',async t => {
  const {db}=await database(t);
  const retirement=(await readdir(migrations)).find(name=>name.includes('retire_ai_sensor_features'));
  const sql=await readFile(new URL(retirement,migrations),'utf8');
  // Reapplying the forward migration is safe, including on installations with no pilot records.
  await db.exec(sql);
  const funcs=(await db.query(`select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (p.proname like 'cw_ai_%' or p.proname like 'cw_analysis_%'
      or p.proname like 'cw_station%' or p.proname in ('cw_field_preferences','cw_set_field_preference',
      'cw_operations_analytics','cw_manage_photo_analysis','cw_photo_request_available','cw_request_photo_analysis'))`)).rows;
  assert.ok(funcs.length>=26);
  for(const fn of funcs) for(const role of ['anon','authenticated','service_role']) {
    const [{allowed}]=(await db.query("select has_function_privilege($1,$2::oid,'execute') allowed",[role,fn.oid])).rows;
    assert.equal(allowed,false,role+' can still execute '+fn.proname);
  }
  assert.equal((await db.query("select has_function_privilege('authenticated','cw_case_analytics(integer)','execute') allowed")).rows[0].allowed,true);
  for(const table of ['ai_research','sensor_stations','analysis_jobs']) {
    assert.ok((await db.query('select to_regclass($1) relation',['cropwatch_private.'+table])).rows[0].relation,table);
  }
});

test('MAO advisory deduplication, quiet hours and provider outcomes use the authoritative inbox', async t => {
  const { db,identity,as } = await database(t);
  const admin = await identity('administrator','Advisory author');
  const farmer = await identity('farmer','Advisory reader');
  const device = randomUUID(), advisory = randomUUID();
  const publish = (title='Rice photography workshop') => db.query('select cw_publish_advisory($1,$2,$3)',
    [advisory,title,'Register at your municipal agriculture office.']);
  const actor = (account,work) => as('authenticated',account,work);
  const service = work => as('service_role',null,work);
  await actor(farmer,() => assert.rejects(publish(),{code:'42501'}));
  const p = await service(() => db.query(`select cropwatch_private.delay_for_quiet_hours(1260,360,'2026-11-16T15:30:00Z') value`));
  assert.equal(new Date(p.rows[0].value).toISOString(),'2026-11-16T22:00:00.000Z');
  await service(() => db.query('select cw_mobile_push_register($1,$2,$3,$4,$5)',
    [farmer.id,farmer.session,device,'ExpoPushToken[test_fixture]','a'.repeat(64)]));
  const localMinute = (Math.floor(Date.now()/60000)+8*60)%1440;
  await actor(farmer,() => db.query('select cw_quiet_hours(true,$1,$2)',[(localMinute+1430)%1440,(localMinute+10)%1440]));
  await actor(admin,async () => {
    await publish(); await publish();
    await assert.rejects(publish('Different title'),{code:'CW409'});
  });
  const inbox = await actor(farmer,() => db.query("select count(*)::int from notifications where event_type='mao_advisory'"));
  assert.equal(inbox.rows[0].count,1);
  const claim = ()=>db.query('select * from cw_mobile_push_claim(20)');
  assert.equal((await service(claim)).rows.length,0);
  await actor(farmer,() => db.query('select cw_quiet_hours(true,null,null)'));
  await db.exec("update cropwatch_private.mobile_deliveries set available_at=now()-interval '1 minute'");
  const [job] = (await service(claim)).rows;
  assert.equal(job.device_id,device);
  await service(() => db.query("select cw_mobile_push_finish($1,$2,$3,'ticket','ticket-test',60)",
    [job.notification_id,job.device_id,job.lease]));
  const [event]=(await db.query('select event_type,outcome from cropwatch_private.push_operation_events')).rows;
  assert.deepEqual(event,{event_type:'mao_advisory',outcome:'ticket'});
  assert.equal((await db.query('select count(*)::int count from cropwatch_private.push_operation_events')).rows[0].count,1);
});
