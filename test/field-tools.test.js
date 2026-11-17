import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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

test('field analytics, verified findings, station ingestion and research use the current case scope', async t => {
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
    await assert.rejects(q("select cw_ai_consent($1,$2,true)",[incident,photo]), { code:'CW503' });
  });
  await actor(admin, async () => {
    await q("select cw_set_field_preference('aiConsent',true)");
    await q("select cw_set_field_preference('sensors',true)");
  });
  await actor(farmer, async () => {
    await assert.rejects(analyze(), { code: '42501' });
    await assert.rejects(record(), { code: '42501' });
    await assert.rejects(q("select cw_ai_consent($1,$2,true)",[incident,otherPhoto]), { code: 'P0002' });
    await q("select cw_ai_consent($1,$2,true)",[incident,photo]);
    await q("select cw_ai_consent($1,$2,true)",[incident,photo]);
  });
  const research = (id = incident) => q('select cw_ai_research($1) items',[id]).then(x => x.rows[0].items);
  await actor(other, async () => {
    await assert.rejects(research(), { code: 'P0002' });
    await assert.rejects(q('select * from cropwatch_private.ai_research'), { code: '42501' });
  });
  await actor(tech, async () => {
    await record(); await record();
    const summary = await analyze();
    assert.equal(summary.counts.total,1);
    assert.equal(summary.timing.first_average,2);
    assert.equal(summary.timing.resolution_median,6);
    assert.deepEqual(summary.groups.filter(row => row.kind === 'suspected').map(row => row.label),['Possible disease']);
    assert.deepEqual(summary.groups.filter(row => row.kind === 'verified').map(row => row.label),['Abiotic stress']);
    assert.deepEqual(summary.geography,[]);
    const [item] = await research();
    assert.equal(item.state,'Awaiting a validated model');
    assert.equal(item.outcome,null);
    assert.equal(item.history.length,1);
    await assert.rejects(q("select cw_ai_review($1,$2,'agree')",[incident,item.id]),{ code:'P0002' });
  });
  await q(`update cropwatch_private.ai_research set result=$2,model_name='Isolated test model',
    model_version='fixture-v1',analyzed_at=now() where incident_id=$1`,[incident,{state:'abstained'}]);
  await actor(tech,async () => {
    const [item] = await research();
    await q("select cw_ai_review($1,$2,'inconclusive')",[incident,item.id]);
    await q("select cw_ai_review($1,$2,'inconclusive')",[incident,item.id]);
    assert.equal((await research())[0].history.length,2);
  });
  assert.equal((await q('select status from incidents where id=$1',[incident])).rows[0].status,'Verified');
  await actor(farmer,async () => {
    assert.equal((await find()).rows.length,1);
    await q("select cw_ai_consent($1,$2,false)",[incident,photo]);
    assert.equal((await research())[0].state,'Consent withdrawn');
    assert.equal((await research())[0].outcome,null);
  });
  await actor(admin,async () => {
    const summary=await analyze(); assert.equal(summary.counts.total,2); assert.deepEqual(summary.geography,[]);
  });

  const station = randomUUID(), gatewayHash = createHash('sha256').update('fixture only').digest('hex');
  await actor(tech,async () => {
    await assert.rejects(q("select cw_station_manage($1,'activate',null,null,null,null,null)",[station]),{ code:'42501' });
    await assert.rejects(q("select cw_station_ingest($1,$2,'[]',null)",[station,gatewayHash]),{ code:'42501' });
  });
  const stationId = await actor(admin, async () => {
    const result = await q("select cw_station_manage(null,'register','Fixture station',$1,300,$2,$3) id",
      [area,{ soil_moisture:'Isolated test' },gatewayHash]);
    const [{ id }] = result.rows;
    await q("select cw_station_manage($1,'activate',null,null,null,null,null)",[id]);
    return id;
  });
  const readings = (id = null) => q('select cw_stations($1) stations',[id]).then(x => x.rows[0].stations);
  const sample = { sequence:1,sensor_type:'soil_moisture',value:50,unit:'%',measured_at:new Date().toISOString(),quality:'provisional' };
  const ingest = (rows, key = gatewayHash) => q('select cw_station_ingest($1,$2,$3::jsonb,55)::int sequence',[stationId,key,JSON.stringify(rows)]);
  await service(async () => {
    await assert.rejects(ingest([sample],'0'.repeat(64)), { code:'42501' });
    await assert.rejects(ingest([{ ...sample, sequence:2 }]), { code:'CW409' });
    assert.equal((await ingest([sample])).rows[0].sequence,1);
    assert.equal((await ingest([sample])).rows[0].sequence,1);
    await assert.rejects(ingest([{ ...sample, value:20 }]), { code:'CW409' });
    await assert.rejects(ingest([{ ...sample, sequence:2, unit:'pH' }]), { code:'22023' });
    await assert.rejects(ingest([{ ...sample, sequence:2, measured_at:'2099-01-01T00:00:00Z' }]), { code:'22023' });
  });
  await actor(tech,async () => {
    await assert.rejects(q("select cw_set_field_preference('sensors',false)"),{code:'42501'});
    const [item] = await readings(stationId);
    assert.equal(item.power_percent,55);
    assert.equal(item.readings.length,1);
    assert.equal(item.credential_state,undefined);
    assert.deepEqual(item.audit,[]);
  });
  await actor(admin,async () => {
    await q("select cw_set_field_preference('sensors',false)");
    assert.equal((await q('select cw_field_preferences() value')).rows[0].value.sensors,false);
  });
  await service(async () => { await assert.rejects(ingest([]), { code:'CW503' }); });
  await actor(admin,async () => { await q("select cw_set_field_preference('sensors',true)"); });
  await actor(farmer,async () => { await assert.rejects(readings(),{ code:'42501' }); });
  await q('update assignments set technician_id=$1 where incident_id=$2',[replacement.id,incident]);
  await actor(tech,async () => {
    assert.equal((await find()).rows.length,0);
    assert.deepEqual(await readings(),[]);
    await assert.rejects(research(),{ code:'P0002' });
    await assert.rejects(record(),{ code:'42501' });
    assert.equal((await analyze()).counts.total,0);
  });
  await actor(replacement,async () => {
    assert.equal((await readings()).length,1);
    assert.equal((await analyze()).counts.total,1);
  });
  await q('delete from auth.sessions where id=$1',[replacement.session]);
  await actor(replacement,async () => {
    await assert.rejects(analyze(),{ code:'42501' });
    await assert.rejects(readings(),{ code:'42501' });
  });
  await actor(admin,async () => {
    const [item] = await readings(stationId);
    assert.equal(item.credential_state,'Issued');
    assert.equal(item.audit.length,2);
    assert.ok(!JSON.stringify(item).includes(gatewayHash));
    await q("select cw_station_manage($1,'revoke',null,null,null,null,null)",[stationId]);
  });
  await service(async () => { await assert.rejects(ingest([]),{ code:'42501' }); });

  for (let i = 0; i < 3; i++) await report(await identity('farmer','Area Farmer ' + i));
  await actor(admin,async () => {
    assert.deepEqual((await analyze()).geography,[{ label:'1630400000',total:5 }]);
  });
});

test('analytics CSV escapes executable cells and labels suspicions independently', () => {
  const value = analyticsCsv({ days: 30, counts:{ total:2 }, timing:{ first_count:0 }, reassignments:0, geography:[],
    groups:[{ kind:'crop', label:'  =1+1', total:1 },{ kind:'suspected',label:'Possible pest',total:1 },
      { kind:'conditions',label:'@payload',total:1 }] });
  assert.match(value,/"'  =1\+1"/);
  assert.match(value,/"Farmer suspected category","Possible pest","1"/);
  assert.match(value,/"Technician verified condition","'@payload","1"/);
});

test('new private HTTP routes require sessions and disabled gateway rejects writes',async t => {
  const app = createApp(readConfig({ APP_ORIGIN:'http://localhost:3000' }));
  const server = app.listen(0,'127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  if (!server.listening) await new Promise(resolve => server.once('listening',resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const route of ['/api/analytics','/api/mobile/analytics','/api/mobile/map-reports','/api/mobile/stations',
    '/api/mobile/incidents/' + randomUUID() + '/ai-research','/api/mobile/push/devices/' + randomUUID(),
    '/api/photo-suggestions','/api/mobile/photo-suggestions','/api/web-push/settings',
    '/api/stations/' + randomUUID() + '/assignments','/api/mobile/stations/' + randomUUID() + '/assignments']) {
    assert.equal((await fetch(base+route)).status,401);
  }
  assert.equal((await fetch(base + '/api/web-push/subscription', {
    method:'PUT', headers:{ 'content-type':'application/json', origin:'https://other.test' }, body:'{}',
  })).status,403);
  assert.equal((await fetch(base + '/notifications/open/' + randomUUID(), { redirect:'manual' })).status,303);
  assert.equal((await fetch(base+'/api/gateway/stations/' + randomUUID() + '/readings',{
    method:'POST',headers:{ 'content-type':'application/json' },body:'{"readings":[]}',
  })).status,503);
});

test('signed station ingestion applies replay windows, independently scoped alerts, rotation and maintenance', async t => {
  const { db, identity, as } = await database(t);
  const admin = await identity('administrator', 'Station admin');
  const tech = await identity('technician', 'Area Technician');
  const farmer = await identity('farmer', 'Area Farmer');
  const unknown = await identity('technician', 'Other Technician');
  const user = (account, work) => as('authenticated', account, work);
  const service = work => as('service_role', null, work);
  const q = async (sql, params = []) => (await db.query(sql, params)).rows[0]?.value;
  const incident = await q(`insert into incidents(farmer_id,crop,suspected_type,description,observed_on,submission_key,submission_hash,
    municipality_code,barangay_code,barangay_name) values($1,'Rice','Not sure','Station scenario specimen',current_date,$2,$3,'1630400000',$4,'Ampayon') returning id value`,
  [farmer.id,randomUUID(),'a'.repeat(64),area]);
  await db.query('insert into assignments(incident_id,technician_id,assigned_by) values($1,$2,$3)',[incident,tech.id,admin.id]);
  const key = 'b'.repeat(64), replacement = 'c'.repeat(64);
  const [station, second] = await user(admin, async () => {
    await q("select cw_set_field_preference('sensors',true)");
    const rows = [];
    for (const name of ['Test area station','Second test station']) {
      const id = await q("select cw_station_manage(null,'register',$1,$2,60,'{}',null) value",[name,area]);
      rows.push(id);
    }
    return rows;
  });
  await service(async () => {
    for (const [id,hash] of [[station,key],[second,replacement]]) {
      await q('select cw_station_issue_key($1,$2,$3)',[id,admin.id,hash]);
    }
  });
  const operate = (id, action, payload) => q('select cw_station_operate($1,$2,$3)',[id,action,payload]);
  await user(admin, async () => {
    for (const id of [station,second]) await q("select cw_station_manage($1,'activate',null,null,null,null,null)",[id]);
    await operate(station,'configure',{ sensor_types:['air_temperature','light'] });
    await operate(station,'threshold',{ sensor_type:'light',low:12,high:400 });
  });
  const ts = new Date().toISOString(), nonce = randomUUID();
  const sample = { sequence:1,sensor_type:'light',value:420,unit:'lx',quality:'valid',measured_at:ts };
  const push = (rows, hash=key, ticket=randomUUID(), timestamp=ts) =>
    q('select cw_station_ingest_signed($1,$2,$3,$4,$5,$6,$7)::int value',
      [station,hash,ticket,timestamp,JSON.stringify(rows),50,{ firmware:'Bench gateway',signal_dbm:-72,queue_depth:2,buffer_full:false }]);
  await service(async () => {
    await assert.rejects(push([sample],key,nonce,'2000-01-01T00:00:00Z'),{ code:'22023' });
    await assert.rejects(push([{ ...sample, sequence:2 }]),{ code:'CW409' });
    await assert.rejects(push([{ ...sample, unit:'%' }]),{ code:'22023' });
    assert.equal(await push([sample],key,nonce),1);
    await assert.rejects(push([sample],key,nonce),{ code:'CW409' });
    assert.equal(await push([sample]),1);
  });
  const list = () => q('select cw_stations($1) value',[station]);
  const [detail] = await user(tech,list);
  assert.equal(detail.alerts.length,1);
  assert.equal(detail.alerts[0].direction,'above');
  assert.equal(detail.signal_dbm,-72);
  assert.ok(!JSON.stringify(detail).includes(key));
  await user(unknown,async () => {
    assert.deepEqual(await list(),[]);
    await assert.rejects(operate(station,'acknowledge',{ alert_id:detail.alerts[0].id }),{code:'42501'});
  });
  await user(tech, async () => {
    await assert.rejects(operate(station,'threshold',{sensor_type:'light',low:12,high:2}),{code:'42501'});
    await operate(station,'acknowledge',{alert_id:detail.alerts[0].id});
    assert.ok((await list())[0].alerts[0].acknowledged_at);
    await operate(station,'resolve',{alert_id:detail.alerts[0].id});
  });
  await user(admin, () => operate(station,'maintenance',{paused:true,note:'Sensor comparison and cleaning.'}));
  await service(() => assert.rejects(push([]),{code:'42501'}));
  await user(admin, () => operate(station,'maintenance',{paused:false,note:'Comparison finished.'}));
  await db.query("update cropwatch_private.sensor_stations set last_contact=now()-interval '30 minutes' where id=$1",[station]);
  assert.equal(await service(() => q('select cw_station_sweep() value')),1);
  assert.equal(await service(() => q('select cw_station_sweep() value')),0);
  await service(async () => {
    await q('select cw_station_issue_key($1,$2,$3)',[station,admin.id,replacement.slice(0,63)+'d']);
    await assert.rejects(push([]),{code:'42501'});
    assert.equal(await push([],replacement.slice(0,63)+'d'),1);
  });
  assert.equal((await user(tech,list))[0].open_alerts,0);
  const stationStaff = (member = null, active = null) => q('select cw_station_assignment($1,$2,$3) value',
    [station,member,active]);
  await user(tech,() => assert.rejects(stationStaff(unknown.id,true),{code:'42501'}));
  await user(admin,async () => {
    await assert.rejects(stationStaff(farmer.id,true),{code:'22023'});
    assert.equal((await stationStaff(unknown.id,true))[0].id,unknown.id);
    assert.equal((await stationStaff(unknown.id,true)).length,1);
  });
  assert.equal((await user(unknown,list))[0].id,station);
  assert.deepEqual(await user(unknown,() => q('select cw_stations($1) value',[second])),[]);
  await user(admin,async () => assert.deepEqual(await stationStaff(unknown.id,false),[]));
  assert.deepEqual(await user(unknown,list),[]);
  assert.equal((await user(tech,list))[0].id,station);
  assert.equal(await q("select count(*)::int value from audit_events where action like 'station_technician_%'"),2);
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
  const scopeSql = 'select cw_operations_analytics(30) value';
  await actor(farmer,() => assert.rejects(db.query(scopeSql),{code:'42501'}));
  const live=(await actor(admin,()=>db.query(scopeSql))).rows[0].value;
  assert.ok(live.groups.some(row=>row.kind==='push' && row.label==='ticket'));
});
