import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { incidentRoutes } from '../src/routes/incidents.js';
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

test('Phase 8 requires active sessions, current assignments, permission on both cases and verified evidence',async t=>{
  const {db, identity, as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,peer,tech,other,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Comparison '+i)));
  async function report(owner,sign,crop='Rice') {
    const id=randomUUID(),photo=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Spots on two leaves.','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,owner.id,crop,randomUUID(),'b'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
    await q("insert into incident_photos(id,incident_id,object_path,content_type,size_bytes) values ($1,$2,$3,'image/webp',44)",
      [photo,id,owner.id+'/'+photo+'.webp']);
    const views=['photos/'+photo];
    if (sign) {
      await as('authenticated',tech,()=>q('select cw_record_fieldlens($1,$2,$3)',[id,sign,views]));
      await q("update incidents set status='Verified',verified_at=now() where id=$1",[id]);
    }
    return {id,views};
  }
  const current=await report(farmer), match=await report(peer,'spots',' rice ');
  const skipped=[await report(peer,'mixed'),await report(peer,'holes','Corn'),await report(peer)];
  const query=(actor,op,id,a)=>q('select cw_fieldlens_comparison($1,$2,$3,$4,$5) as result',[actor.id,actor.session,id,op,a]);
  const call=(actor,op='search',row=current,a={views:current.views})=>
    as('service_role',null,async()=>(await query(actor,op,row.id,a)).rows[0].result);
  const permit=(owner,row,allowed=true,revision=0)=>call(owner,'save',row,{allowed,revision});
  await as('authenticated',tech,async()=>{
    await assert.rejects(query(tech,'search',current.id,{views:current.views}),{code:'42501'});
    await assert.rejects(q('select * from cropwatch_private.comparison_consent'),{code:'42501'});
    await assert.rejects(q('select * from cropwatch_private.comparison_feedback'),{code:'42501'});
  });
  for(const user of [tech,admin,peer]) await assert.rejects(permit(user,current),{code:'42501'});
  for(const user of [farmer,other,admin,{...tech,session:other.session}]) await assert.rejects(call(user),{code:'42501'});
  assert.deepEqual(await call(farmer,'permission'),{allowed:false,revision:0});
  assert.deepEqual(await call(tech),{allowed:false});
  assert.deepEqual(await permit(farmer,current),{allowed:true,revision:1});
  assert.deepEqual(await permit(farmer,current),{allowed:true,revision:1});
  for (const row of skipped) await permit(peer,row);
  assert.deepEqual((await call(tech)).candidates,[]);
  await permit(peer,match);
  for(const views of [[],match.views,[...current.views,...current.views]])
    await assert.rejects(call(tech,'search',current,{views}),{code:'22023'});
  const pool=await call(tech);
  assert.deepEqual(pool.candidates.map(c=>c.id),[match.id]);
  assert.equal(pool.candidates[0].photos[0].ref,match.views[0]);
  const rate=(useful,snapshot=pool.snapshot)=>call(tech,'feedback',current,
    {views:current.views,candidate:match.id,snapshot,useful});
  await assert.rejects(rate(true,'stale'),{code:'CW409'});
  await rate(true);await rate(true);await rate(false);
  assert.equal((await call(tech)).candidates[0].useful,false);
  assert.equal((await q('select * from cropwatch_private.comparison_feedback')).rows.length,1);
  await q('update assignments set technician_id=$1 where incident_id=$2',[other.id,match.id]);
  assert.deepEqual((await call(tech)).candidates,[]);
  await assert.rejects(rate(true),{code:'CW409'});
  await q('update assignments set technician_id=$1 where incident_id=$2',[tech.id,match.id]);
  await assert.rejects(permit(peer,match,false,0),{code:'CW409'});
  await permit(peer,match,false,1);
  assert.equal((await q('select * from cropwatch_private.comparison_feedback')).rows.length,0);
  assert.deepEqual((await call(tech)).candidates,[]);
  await permit(peer,match,true,2);
  await assert.rejects(rate(true),{code:'CW409'});
  await q("update incidents set status='Rejected' where id=$1",[match.id]);
  assert.deepEqual((await call(tech)).candidates,[]);
  await q("update incidents set status='Verified' where id=$1",[match.id]);
  await q('delete from incident_photos where incident_id=$1',[match.id]);
  assert.deepEqual((await call(tech)).candidates,[]);
  assert.equal((await q('select status from incidents where id=$1',[current.id])).rows[0].status,'Under Investigation');
  await q('delete from auth.sessions where id=$1',[tech.session]);
  await assert.rejects(call(tech),{code:'42501'});
});

test('FieldLens visits follow case access, scheduling rules and notification replay without an advisory', async t => {
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,other,tech,next,admin]=await Promise.all(['farmer','farmer','technician','technician','administrator']
    .map((role,i)=>identity(role,'Visit participant '+i)));
  const {today,later,late}= (await q(`select d::text today,(d+1)::text later,(d+31)::text late
    from (select (now() at time zone 'Asia/Manila')::date d) x`)).rows[0];
  const id=randomUUID();
  await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    values($1,$2,'Rice',current_date,'Possible disease','Leaf marks on rice plants.','Assigned',$3,$4,'1630400000',$5,'Ampayon')`,
    [id,farmer.id,randomUUID(),'a'.repeat(64),area]);
  const call=(user,op='case',revision,day)=>as('authenticated',user,async()=>
    (await q('select cw_fieldlens_visits($1,$2) as value',[op,{id,revision,day}])).rows[0].value);
  const list=user=>call(user,'list');
  assert.equal(await call(farmer),null);
  await as('anon',null,()=>assert.rejects(q("select cw_fieldlens_visits('list','{}')"),{code:'42501'}));
  await as('authenticated',admin,()=>assert.rejects(q('select * from cropwatch_private.fieldlens_visits'),{code:'42501'}));
  await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
  assert.equal((await call(tech)).revision,0);
  for (const user of [null,admin,next,other,farmer]) await assert.rejects(call(user,'propose',0,today),{code:'42501'});
  await assert.rejects(call(tech,'propose',0,late),{code:'CW409'});
  await assert.rejects(call(tech,'propose',0,'2026-02-31'),{code:'22023'});
  const first=await call(tech,'propose',0,later);
  assert.equal(first.state,'proposed');
  assert.deepEqual(await call(tech,'propose',0,later),first);
  assert.equal((await list(admin)).counts.proposed,1);
  for(const user of [next,other]) assert.equal((await list(user)).total,0);
  assert.equal((await list(farmer)).items[0].day,later);
  await assert.rejects(call(other,'confirm',1),{code:'42501'});
  await assert.rejects(call(tech,'confirm',1),{code:'42501'});
  await assert.rejects(call(tech,'complete',1),{code:'CW409'});
  assert.equal((await call(farmer,'confirm',1)).state,'confirmed');
  await assert.rejects(call(tech,'complete',2),{code:'CW409'});
  await assert.rejects(call(farmer,'reschedule',2,later),{code:'CW409'});
  assert.equal((await call(farmer,'reschedule',2,today)).preferred,today);
  await assert.rejects(call(tech,'cancel',2),{code:'CW409'});
  assert.equal((await call(tech,'propose',3,today)).preferred,null);
  await call(farmer,'confirm',4);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[next.id,id]);
  assert.equal((await list(tech)).total,0);
  assert.equal((await call(farmer)).state,'inactive');
  await assert.rejects(call(tech,'complete',5),{code:'42501'});
  await assert.rejects(call(next,'complete',5),{code:'CW409'});
  await call(next,'propose',5,today);
  await call(next,'cancel',6);
  await assert.rejects(call(farmer,'confirm',7),{code:'CW409'});
  await call(next,'propose',7,today);
  await q("update incidents set status='Resolved' where id=$1",[id]);
  assert.equal((await list(admin)).counts.inactive,1);
  await assert.rejects(call(farmer,'confirm',8),{code:'CW409'});
  await q("update incidents set status='Assigned' where id=$1",[id]);
  await call(farmer,'confirm',8);
  await q("update cropwatch_private.fieldlens_visits set visit_day=visit_day-1 where incident_id=$1",[id]);
  assert.equal((await list(admin)).counts.overdue,1);
  assert.equal((await call(next,'complete',9)).state,'completed');
  assert.equal((await list(admin)).counts.completed,1);
  await assert.rejects(call(farmer,'reschedule',10),{code:'CW409'});
  assert.equal((await q("select * from notifications where event_type='field_visit'")).rows.length,10);
  assert.equal((await q("select * from audit_events where action='fieldlens_visit'")).rows.length,10);
  assert.equal((await q('select status from incidents where id=$1',[id])).rows[0].status,'Assigned');
  assert.equal((await q('select * from case_actions')).rows.length,0);
  await q('delete from auth.sessions where id=$1',[admin.session]);
  await assert.rejects(list(admin),{code:'42501'});
});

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

test('FieldLens limits evidence to farmer photos and separates staff reviews from diagnosis and small groups', async t => {
  const { db, identity, as } = await database(t);
  const q = db.query.bind(db);
  const farmer = await identity('farmer', 'Field Farmer');
  const tech = await identity('technician', 'Review Tech');
  const other = await identity('technician', 'New Tech');
  const admin = await identity('administrator', 'Office Admin');
  const actor = (user, callback) => as('authenticated', user, callback);
  async function report(owner) {
    const id = randomUUID(), photo = randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values ($1,$2,'Rice',current_date,'Possible disease','Leaf marks on two plants.','Under Investigation',$3,
      $4,'1630400000',$5,'Ampayon')`,[id,owner.id,randomUUID(),'b'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
    await q("insert into incident_photos(id,incident_id,object_path,content_type,size_bytes) values ($1,$2,$3,'image/webp',44)",
      [photo,id,owner.id+'/'+photo+'.webp']);
    return { id, photo:'photos/'+photo };
  }
  const one = await report(farmer), two = await report(farmer);
  const reply = randomUUID();
  await q(`insert into case_actions(id,incident_id,actor_id,actor_role,action_key,payload_hash,action_type,visibility,
    message,status_before,status_after) values($1,$2,$3,'farmer',$4,$5,'clarify','farmer','Second view',
    'Needs More Information','Under Investigation')`,[reply,one.id,farmer.id,randomUUID(),'c'.repeat(64)]);
  async function image(owner, action, digest) {
    const id=randomUUID(), path=owner.id+'/'+id+'.webp';
    await q(`insert into cropwatch_private.staged_media(id,owner_id,scope_key,object_path,digest,original_name,content_type,size_bytes)
      values ($1,$2,$3,$4,$5,'field.webp','image/webp',99)`,[id,owner.id,randomUUID(),path,digest.repeat(64)]);
    await q(`insert into case_attachments(id,incident_id,action_id,uploaded_by,object_path,original_name,content_type,size_bytes)
      values($1,$2,$3,$4,$5,'field.webp','image/webp',99)`,[id,one.id,action,owner.id,path]);
    return 'media/'+id;
  }
  const original=await image(farmer,null,'d'), duplicate=await image(farmer,reply,'d');
  const newView=await image(farmer,reply,'e'), unauthorized=await image(tech,null,'f');
  // Exercise the same staged-media ownership checks when Phase 8 is enabled.
  const compareMedia=(actor,op,a)=>as('service_role',null,async()=>(await q(
    'select cw_fieldlens_comparison($1,$2,$3,$4,$5) as result',[actor.id,actor.session,one.id,op,a])).rows[0].result);
  await compareMedia(farmer,'save',{allowed:true,revision:0});
  await assert.rejects(compareMedia(tech,'search',{views:[unauthorized]}),{code:'22023'});
  const pair=await compareMedia(tech,'search',{views:[newView,original]});
  assert.deepEqual(pair.photos.map(p=>[p.ref,p.reply]),[[newView,true],[original,false]]);
  const record = (row, views=[row.photo], sign='spots') => q('select cw_record_fieldlens($1,$2,$3::text[])',[row.id,sign,views]);
  const read = async () => (await q('select * from fieldlens_reviews where incident_id=$1',[one.id])).rows;
  const groups = async () => (await q('select cw_fieldlens_summary() as groups')).rows[0].groups;
  for (const person of [admin,farmer,other]) await actor(person, () => assert.rejects(record(one),{ code:'42501' }));
  await actor(tech,async () => {
    await assert.rejects(groups(),{code:'42501'});
    await assert.rejects(record(one,[original],'diagnosis'),{code:'22023'});
    for (const views of [[unauthorized],[two.photo],[original,duplicate],[one.photo,one.photo],[],[original,newView,one.photo]]) {
      await assert.rejects(record(one,views),{code:'22023'});
    }
    await record(one,[one.photo,newView]);
    await record(one,[one.photo,newView]);
    await assert.rejects(record(one,[original],'holes'),{code:'CW409'});
    assert.equal((await read())[0].second_media_id,newView.split('/')[1]);
    await assert.rejects(q("update fieldlens_reviews set sign='mixed'"),{code:'42501'});
    await record(two);
  });
  assert.equal((await q('select status from incidents where id=$1',[one.id])).rows[0].status,'Under Investigation');
  assert.equal((await q('select * from verified_diagnoses')).rows.length,0);
  await actor(farmer,async () => assert.deepEqual(await read(),[]));
  await actor(admin,async () => assert.equal((await read())[0].reviewer_id,tech.id));
  await q('update assignments set technician_id=$1 where incident_id=$2',[other.id,one.id]);
  await actor(tech,async () => { assert.deepEqual(await read(),[]); await assert.rejects(record(one),{code:'42501'}); });
  await actor(other,async () => assert.equal((await read()).length,1));
  const moveToLastMonth = () => q(`update fieldlens_reviews set created_at=(date_trunc('month',now() at time zone 'Asia/Manila')
    - interval '10 days') at time zone 'Asia/Manila'`);
  for (let index=1; index<=5; index++) {
    const next=await report(await identity('farmer','Pilot Farmer '+index));
    if (index===1) {
      await q("update incidents set status='Needs More Information' where id=$1",[next.id]);
      await actor(tech,()=>assert.rejects(record(next),{code:'CW409'}));
      await q("update incidents set status='Under Investigation' where id=$1",[next.id]);
    }
    await actor(tech,()=>record(next,[next.photo],index===1?'mixed':'spots'));
    if (index===4) await moveToLastMonth();
    await actor(admin,async ()=>assert.deepEqual(await groups(),[]));
  }
  await moveToLastMonth();
  await actor(admin,async () => {
    const rows=await groups();
    assert.equal(rows.length,1);
    assert.deepEqual(rows[0],{area:'1630400000',month:rows[0].month,crop:'Rice',sign:'spots',total:5});
  });
  await q('delete from case_attachments where id=$1',[newView.split('/')[1]]);
  assert.deepEqual(await read(),[]);
  await q('delete from auth.sessions where id=$1',[tech.session]);
  await actor(tech,()=>assert.rejects(record(two),{code:'42501'}));
});

test('analytics CSV escapes executable cells and labels suspicions independently', () => {
  const value = analyticsCsv({ days: 30, counts:{ total:2 }, timing:{ first_count:0 }, reassignments:0, geography:[],
    groups:[{ kind:'crop', label:'  =1+1', total:1 },{ kind:'suspected',label:'Possible pest',total:1 },
      { kind:'conditions',label:'@payload',total:1 }] });
  assert.match(value,/"'  =1\+1"/);
  assert.doesNotMatch(value,/Farmer suspected category|Possible pest/);
  assert.match(value,/"Technician verified condition","'@payload","1"/);
});

test('retained HTTP routes require sessions and retired features stay unavailable',async t => {
  const app = createApp(readConfig({ APP_ORIGIN:'http://localhost:3000' }));
  const server = app.listen(0,'127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  if (!server.listening) await new Promise(resolve => server.once('listening',resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const route of ['/api/analytics','/api/mobile/analytics','/api/mobile/map-reports',
    '/api/monitoring/export','/api/mobile/map-reports/export',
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

test('stored quiet hours no longer defer Android delivery or change the inbox', async t => {
  const { db,identity,as } = await database(t);
  const farmer = await identity('farmer','Advisory reader');
  const device = randomUUID();
  const actor = work => as('authenticated',farmer,work);
  const service = work => as('service_role',null,work);
  assert.equal((await service(() => db.query(`select cropwatch_private.delay_for_quiet_hours(1260,360,'2026-11-16T15:30:00Z') value`))).rows[0].value.toISOString(),'2026-11-16T15:30:00.000Z');
  await service(() => db.query('select cw_mobile_push_register($1,$2,$3,$4,$5)',
    [farmer.id,farmer.session,device,'ExpoPushToken[test_fixture]','a'.repeat(64)]));
  const localMinute = (Math.floor(Date.now()/60000)+8*60)%1440;
  await db.query('insert into cropwatch_private.push_quiet_hours values($1,$2,$3)',[farmer.id,(localMinute+1430)%1440,(localMinute+10)%1440]);
  await actor(()=>db.query('select cw_quiet_hours(true,null,null)'));
  assert.equal((await db.query('select count(*)::int as count from cropwatch_private.push_quiet_hours')).rows[0].count,1);
  await db.query("insert into notifications(recipient_id,title,message,event_type) values($1,'Advisory','Testing delivery','mao_advisory')",[farmer.id]);
  const inbox = await actor(() => db.query("select count(*)::int from notifications where event_type='mao_advisory'"));
  assert.equal(inbox.rows[0].count,1);
  const [job] = (await service(()=>db.query('select * from cw_mobile_push_claim(20)'))).rows;
  assert.equal(job.device_id,device);
  await service(() => db.query("select cw_mobile_push_finish($1,$2,$3,'ticket','ticket-test',60)",
    [job.notification_id,job.device_id,job.lease]));
  assert.deepEqual((await db.query('select event_type,outcome from cropwatch_private.push_operation_events')).rows,
    [{event_type:'mao_advisory',outcome:'ticket'}]);
});

test('FieldLens patterns pair only eligible months and protect audited office decisions', async t => {
  const { db, identity, as } = await database(t);
  const q = db.query.bind(db);
  const admin = await identity('administrator','First office');
  const second = await identity('administrator','Second office');
  const tech = await identity('technician','Reviewer');
  const farmers = [];
  for (let i=0; i<11; i++) farmers.push(await identity('farmer','Farmer '+i));
  async function review(index, months, sign='spots', crop='Rice', status='Under Investigation') {
    const id=randomUUID(), photo=randomUUID(), owner=farmers[index].id;
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Leaf marks on rice plants.',$4,$5,$6,'1630400000',$7,'Ampayon')`,
      [id,owner,crop,status,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values($1,$2,$3)',[id,tech.id,admin.id]);
    await q("insert into incident_photos(id,incident_id,object_path,content_type,size_bytes) values ($1,$2,$3,'image/webp',42)",
      [photo,id,owner+'/'+photo+'.webp']);
    await q(`insert into fieldlens_reviews(incident_id,reviewer_id,photo_id,sign,created_at)
      values($1,$2,$3,$4,(date_trunc('month',now() at time zone 'Asia/Manila')-
        make_interval(months=>$5)) at time zone 'Asia/Manila')`,[id,tech.id,photo,sign,months]);
    return id;
  }
  const actor = (user,cb) => as('authenticated',user,cb);
  const read = async () => (await q('select cw_fieldlens_patterns() as items')).rows[0].items;
  const write = async (key,choice,revision) =>
    (await q('select cw_save_fieldlens_plan($1,$2,$3) as item',[key,choice,revision])).rows[0].item;
  for (const user of [tech,farmers[0],null]) await actor(user,async () => {
    await assert.rejects(read(),{code:'42501'});
    await assert.rejects(write('0'.repeat(32),'visit',0),{code:'42501'});
  });
  await as('anon',null,()=>assert.rejects(read(),{code:'42501'}));
  for (let i=0; i<9; i++) await review(i,1);
  for (let i=0; i<4; i++) await review(i,2);
  await review(0,2); // Duplicate reports must not push a group over the cutoff.
  await review(5,2,'mixed');
  await review(6,2,'spots','Corn');
  await review(7,2,'spots','Rice','Rejected');
  await review(9,0);
  await review(9,3);
  await actor(admin,async () => assert.deepEqual(await read(),[]));
  await review(4,2,'spots','RICE');
  const [before]=await actor(admin,read);
  assert.deepEqual([before.previous,before.current,before.flagged,before.cases],[5,9,false,[]]);
  await review(9,1);
  const [group]=await actor(admin,read);
  assert.deepEqual([group.previous,group.current,group.flagged,group.choice,group.revision],[5,10,true,null,0]);
  assert.match(group.key,/^[0-9a-f]{32}$/);
  await actor(admin,async () => {
    await assert.rejects(write(before.key,'monitor',0),{code:'CW409'});
    await assert.rejects(write(group.key,'diagnose',0),{code:'22023'});
    await assert.rejects(write(group.key,'visit',2),{code:'CW409'});
    await assert.rejects(q('delete from cropwatch_private.fieldlens_plans'),{code:'42501'});
    const visit=await write(group.key,'visit',0);
    assert.equal(visit.cases.length,5);
    assert.deepEqual(Object.keys(visit.cases[0]).sort(),['id','reference_number','status']);
    assert.equal(visit.revision,1);
    assert.deepEqual(await write(group.key,'visit',0),visit);
    assert.deepEqual(await read(),[visit]);
  });
  // A visit plan is a live shortcut. Stale assignments and resolved reports must disappear.
  const [{cases}]=await actor(admin,read);
  await q('delete from assignments where incident_id=$1',[cases[0].id]);
  await q("update incidents set status='Resolved' where id=$1",[cases[1].id]);
  const [updated]=await actor(admin,read);
  assert.equal(updated.current,10);
  assert.ok(!updated.cases.some(c=>c.id===cases[0].id || c.id===cases[1].id));
  await actor(tech,async () => assert.deepEqual((await q('select * from cropwatch_private.fieldlens_plans')).rows,[]));
  await actor(second,async () => {
    await assert.rejects(write(group.key,'visit',0),{code:'CW409'});
    const changed=await write(group.key,'coverage',1);
    assert.deepEqual([changed.revision,changed.choice,changed.cases],[2,'coverage',[]]);
  });
  await actor(admin,()=>assert.rejects(write(group.key,'monitor',1),{code:'CW409'}));
  assert.equal((await q("select * from audit_events where action='fieldlens_plan'")).rows.length,2);
  assert.equal((await q('select * from case_actions')).rows.length,0);
  await t.test('FieldLens requests stay scoped and reuse independent approval, delivery and audit', async t => {
    const reviewer=await identity('technician','Independent reviewer');
    const rpc=(user,op,a={},name='cw_fieldlens_advisories')=>actor(user,async()=>
      (await q('select '+name+'($1,$2) result',[op,a])).rows[0].result);
    const board=(user,op,a)=>rpc(user,op,a,'cw_bulletins');
    const request={key:group.key,revision:2};
    for(const user of [tech,farmers[0],null]) await assert.rejects(rpc(user,'request',request),{code:'42501'});
    await assert.rejects(rpc(farmers[0],'list'),{code:'42501'});
    await assert.rejects(rpc(admin,'request',{...request,revision:1}),{code:'CW409'});
    await actor(tech,()=>assert.rejects(q('select * from cropwatch_private.fieldlens_briefs'),{code:'42501'}));
    assert.equal(await rpc(admin,'request',request),true);
    assert.equal(await rpc(admin,'request',request),true);
    assert.equal((await rpc(admin,'list'))[0].key,group.key);
    assert.deepEqual(await rpc(tech,'list'),[]);
    const grant=(person,scope,enabled=true)=>board(admin,'permission',{profile:person.id,scope,enabled,review:true});
    await grant(tech,'1600301000');
    assert.deepEqual(await rpc(tech,'list'),[]);
    await grant(tech,group.area);
    const [entry]=await rpc(tech,'list');
    assert.equal(entry.state,'requested');
    assert.deepEqual(Object.keys(entry).sort(),['advisoryId','area','crop','earlier','id','recent','requestedAt','sign','state']);
    const draft={id:randomUUID(),brief:entry.id,area:group.area,crop:entry.crop,category:'Crop health',
      title:'Check the leaves',message:'Check your rice plants and report any changes.'};
    await assert.rejects(rpc(tech,'draft',{...draft,area:''}),{code:'CW409'});
    await assert.rejects(rpc(reviewer,'draft',draft),{code:'42501'});
    await grant(reviewer,'region');
    await board(farmers[0],'subscribe',{city:group.area});
    const change=await review(10,1);
    assert.deepEqual(await rpc(tech,'list'),[]);
    await assert.rejects(rpc(tech,'draft',draft),{code:'CW409'});
    await q("update incidents set status='Rejected' where id=$1",[change]);
    assert.equal(await rpc(tech,'draft',draft),draft.id);
    assert.equal(await rpc(tech,'draft',draft),draft.id);
    await assert.rejects(rpc(reviewer,'draft',{...draft,id:randomUUID()}),{code:'CW409'});
    assert.deepEqual(await rpc(reviewer,'list'),[]);
    await assert.rejects(board(tech,'edit',{...draft,revision:1,area:'1600301000'}),{code:'CW409'});
    await board(tech,'edit',{...draft,revision:1,message:'Check your rice leaves for marks.'});
    await board(tech,'review',{id:draft.id,revision:2});
    assert.equal((await rpc(reviewer,'list'))[0].state,'review');
    await assert.rejects(board(tech,'approve',{id:draft.id,revision:3}),{code:'42501'});
    await assert.rejects(board(admin,'approve',{id:draft.id,revision:3}),{code:'42501'});
    assert.deepEqual((await board(farmers[0],'list')).items,[]);
    await grant(reviewer,'region',false);
    assert.deepEqual(await rpc(reviewer,'list'),[]);
    await assert.rejects(board(reviewer,'approve',{id:draft.id,revision:3}),{code:'42501'});
    await grant(reviewer,'region');
    await board(reviewer,'approve',{id:draft.id,revision:3});
    assert.equal((await rpc(admin,'list'))[0].state,'published');
    const [published]=(await board(farmers[0],'list')).items;
    assert.equal(published.id,draft.id);
    assert.ok(!JSON.stringify(published).includes(entry.id));
    assert.deepEqual((await board(farmers[1],'list')).items,[]);
    assert.deepEqual((await q('select recipient_id from notifications where advisory_id=$1',[draft.id])).rows,
      [{recipient_id:farmers[0].id}]);
    assert.equal((await q("select * from audit_events where action like 'fieldlens_advisory_%'")).rows.length,2);
    await t.test('FieldLens responses protect private observations, assignment changes, retries and closed notices',async()=>{
      const id=draft.id;
      const follow=(user,op,a={id})=>rpc(user,op,a,'cw_fieldlens_followups');
      const observe=(user,revision,observation='seen',report=null)=>follow(user,'save',{id,revision,observation,report});
      const mine=()=>follow(farmers[0],'mine');
      const stats=async()=> (await follow(admin,'outcomes',{}))[0];
      await actor(farmers[0],()=>assert.rejects(q('select * from cropwatch_private.fieldlens_followups'),{code:'42501'}));
      for(const user of [tech,admin,null,farmers[1]]) await assert.rejects(observe(user,0),{code:'42501'});
      await assert.rejects(follow(farmers[0],'outcomes',{}),{code:'42501'});
      assert.equal(await follow(farmers[1],'mine'),null);
      const matching=await review(0,0);
      const another=await review(1,0);
      const wrong=await review(0,0,'holes','Corn');
      const previous=await review(0,0);
      await q("update incidents set observed_on=current_date-2 where id=$1",[previous]);
      const outside=await review(0,0);
      await q("update incidents set observed_on=(now() at time zone 'Asia/Manila')::date where id=any($1::uuid[])",
        [[matching,another,wrong,outside]]);
      await q("update incidents set province_code='1600300000',municipality_code='1600301000',barangay_code='1600301001' where id=$1",[outside]);
      assert.deepEqual((await mine()).reports.map(x=>x.id),[matching]);
      for(const invalid of [another,wrong,previous,outside]) await assert.rejects(observe(farmers[0],0,'seen',invalid),{code:'CW409'});
      await assert.rejects(observe(farmers[0],0,'clear',matching),{code:'22023'});
      const first=await observe(farmers[0],0,'seen',matching);
      assert.equal(first.revision,1);
      assert.deepEqual(await observe(farmers[0],0,'seen',matching),first);
      await assert.rejects(observe(farmers[0],0,'unsure'),{code:'CW409'});
      assert.equal((await stats()).responses,null);
      assert.equal((await stats()).cases[0].reviewed,true);
      const assigned=(await follow(tech,'outcomes',{}))[0];
      assert.equal(assigned.cases[0].id,matching);
      assert.equal(assigned.responses,undefined);
      assert.deepEqual(await follow(reviewer,'outcomes',{}),[]);
      await assert.rejects(follow(reviewer,'case',{id:matching}),{code:'42501'});
      await q('update assignments set technician_id=$1 where incident_id=$2',[reviewer.id,matching]);
      assert.deepEqual(await follow(tech,'outcomes',{}),[]);
      await assert.rejects(follow(tech,'case',{id:matching}),{code:'42501'});
      assert.equal((await follow(reviewer,'case',{id:matching}))[0].observation,'seen');
      await observe(farmers[0],1,'unsure');
      assert.equal((await mine()).report,null);
      assert.deepEqual(await follow(reviewer,'case',{id:matching}),[]);
      for(let n=1;n<10;n++){
        await board(farmers[n],'subscribe',{city:group.area});
        await observe(farmers[n],0,n<5?'unsure':'clear');
        if(n===3) assert.equal((await stats()).responses,null);
      }
      assert.equal((await stats()).responses,10);
      assert.equal((await stats()).breakdown,null);
      await q("update cropwatch_private.mao_advisories set expires_on=current_date-1 where id=$1",[id]);
      await assert.rejects(observe(farmers[0],2),{code:'CW409'});
      await q("update cropwatch_private.mao_advisories set expires_on=null where id=$1",[id]);
      await board(admin,'archive',{id});
      assert.equal((await mine()).closed,true);
      await assert.rejects(observe(farmers[0],2),{code:'CW409'});
      assert.deepEqual((await stats()).breakdown,{seen:0,unsure:5,clear:5});
      assert.equal((await q('select count(*)::int as total from notifications where advisory_id=$1',[id])).rows[0].total,1);
    });
  });
  await review(10,1);
  await actor(admin,async () => {
    await assert.rejects(write(group.key,'monitor',2),{code:'CW409'});
    const [newGroup]=await read();
    assert.deepEqual([newGroup.current,newGroup.revision,newGroup.choice],[11,0,null]);
  });
  await q('delete from auth.sessions where id=$1',[admin.session]);
  await actor(admin,()=>assert.rejects(read(),{code:'42501'}));
});

test('Phase 9 keeps a staff field log, checks sessions and transfers and preserves the confirmed visit',async t=>{
  const {db,identity,as}=await database(t), q=db.query.bind(db);
  const [farmer,tech,replacement,admin]=await Promise.all(['farmer','technician','technician','administrator']
    .map((role,i)=>identity(role,'Field check '+i)));
  const id=randomUUID();
  await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    values($1,$2,'Rice',current_date-5,'Possible disease','Leaf marks on rice plants.','Assigned',$3,$4,'1630400000',$5,'Ampayon')`,
    [id,farmer.id,randomUUID(),'a'.repeat(64),area]);
  await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '3 days')",
    [id,tech.id,admin.id]);
  const query=(user,entry=null)=>q('select cw_fieldlens_investigations($1,$2,$3,$4) as result',[user.id,user.session,id,entry]);
  const call=(user,entry)=>as('service_role',null,async()=>(await query(user,entry)).rows[0].result);
  for (const role of ['anon','authenticated']) await as(role,tech,async()=>{
    await assert.rejects(query(tech),{code:'42501'});
    await assert.rejects(q('select * from cropwatch_private.fieldlens_investigations'),{code:'42501'});
  });
  for (const user of [farmer,replacement,{...tech,session:farmer.session}]) await assert.rejects(call(user),{code:'42501'});
  const list=(user,bucket='open',page=1)=>as('service_role',null,async()=>
    (await q('select cw_investigation_queue($1,$2,$3,$4) as queue',[user.id,user.session,bucket,page])).rows[0].queue);
  await assert.rejects(list(farmer),{code:'42501'});
  await assert.rejects(list(tech,'all'),{code:'22023'});
  await assert.rejects(list(tech,'open',0),{code:'22023'});
  await as('authenticated',tech,()=>assert.rejects(q("select cw_investigation_queue($1,$2,'open',1)",[tech.id,tech.session]),{code:'42501'}));
  const {today,assignment,earliest}=await call(tech);
  assert.ok(assignment);
  const entry={assignment,day:today,sign:'yellow',extent:'patch',evidence:'different',followup:'photos',notes:'Older leaves near the edge.',inspected:24,affected:6,due:today};
  await assert.rejects(call(admin,entry),{code:'42501'});
  for (const bad of [{inspected:0},{affected:-1},{affected:25},{inspected:1.4},{affected:null},{inspected:10001},
    {due:'2035-01-01'},{due:earliest},{due:'2026-02-30'},{sign:'guess'},{extent:null},{day:'2026-02-31'},{day:'2035-01-01'},{day:'2000-01-01'},
    {notes:'  '},{notes:'a'.repeat(601)},{evidence:'yes'},{followup:'diagnose'}])
    await assert.rejects(call(tech,{...entry,...bad}),{code:'22023'});
  const visit=(user,op,revision,day)=>as('authenticated',user,()=>q('select cw_fieldlens_visits($1,$2)',[op,{id,revision,day}]));
  await visit(tech,'propose',0,today);
  await visit(farmer,'confirm',1);
  assert.deepEqual((await call(tech)).appointment,{day:today,state:'confirmed'});
  assert.equal((await list(tech)).items[0].followup,'visit');
  const saved=await call(tech,entry);
  assert.equal(saved.items[0].inspected,24);
  assert.equal(saved.items[0].affected,6);
  assert.equal((await list(tech,'today')).items[0].followup,'photos');
  assert.equal((await list(replacement)).total,0);
  assert.equal((await list(tech,'open',2)).items.length,0);
  await assert.rejects(call(tech,{...entry,affected:2}),{code:'CW409'});
  assert.equal(saved.items[0].visit,true);
  assert.deepEqual(await call(tech,entry),saved);
  await assert.rejects(call(tech,{...entry,extent:'plant'}),{code:'CW409'});
  const second=await call(tech,{...entry,day:earliest,due:earliest,affected:0});
  const tasks=await list(admin);
  assert.equal(tasks.total,2);
  assert.deepEqual(tasks.items.map(i=>i.state),['overdue','today']);
  assert.deepEqual(Object.keys(tasks.items[0]).sort(),['crop','day','due','followup','id','ref','state']);
  assert.equal((await list(tech,'overdue')).total,1);
  assert.deepEqual(second.items.map(item=>[item.day,item.visit]),[[today,true],[earliest,false]]);
  assert.deepEqual((await call(admin)).items,second.items);
  assert.equal((await call(admin)).assignment,null);
  assert.equal((await q('select state from cropwatch_private.fieldlens_visits')).rows[0].state,'confirmed');
  assert.equal((await q('select status from incidents')).rows[0].status,'Assigned');
  assert.equal((await q('select * from case_actions')).rows.length,0);
  const audit=(await q("select details from audit_events where action='fieldlens_investigation'")).rows;
  assert.equal(audit.length,2);
  assert.ok(!JSON.stringify(audit).includes(entry.notes));
  const finish={assignment,day:earliest,op:'finish',outcome:'Received the additional photos.'};
  await assert.rejects(call(admin,finish),{code:'42501'});
  await assert.rejects(call(tech,{...finish,outcome:' '}),{code:'22023'});
  const done=await call(tech,finish);
  assert.ok(done.items[1].finished);
  assert.equal(done.items[1].notes,entry.notes);
  assert.equal(done.items[1].outcome,finish.outcome);
  assert.deepEqual(await call(tech,finish),done);
  await assert.rejects(call(tech,{...finish,outcome:'Changed'}),{code:'CW409'});
  const receipts=(await q("select details from audit_events where action='fieldlens_investigation_outcome'")).rows;
  assert.equal(receipts.length,1);
  assert.ok(!JSON.stringify(receipts).includes(finish.outcome));
  assert.equal((await list(tech)).total,1);
  assert.equal((await list(admin,'finished')).total,1);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[replacement.id,id]);
  await assert.rejects(call(tech),{code:'42501'});
  assert.equal((await list(tech)).total,0);
  assert.equal((await list(replacement)).total,0);
  assert.equal((await list(admin,'finished')).total,0);
  await assert.rejects(call(replacement,{...finish,day:today}),{code:'CW409'});
  assert.equal((await call(replacement)).items[0].current,false);
  await assert.rejects(call(replacement,entry),{code:'CW409'});
  await q("update incidents set status='Resolved' where id=$1",[id]);
  assert.equal((await call(replacement)).assignment,null);
  await assert.rejects(call(replacement,entry),{code:'CW409'});
  await q('delete from auth.sessions where id=$1',[admin.session]);
  await assert.rejects(call(admin),{code:'42501'});
  await assert.rejects(list(admin),{code:'42501'});
});

test('Phase 9 web and Android routes share persisted reminders, outcomes and role enforcement through SQL',async t=>{
  const {db,identity,as}=await database(t), q=db.query.bind(db);
  const users={};
  for(const role of ['farmer','technician','administrator']) users[role]=await identity(role,'Investigation '+role);
  const id=randomUUID(), tech=users.technician;
  await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    values($1,$2,'Rice',current_date-16,'Possible disease','Marks near the edges.','Under Investigation',$3,$4,'1630400000',$5,'Ampayon')`,
    [id,users.farmer.id,randomUUID(),'b'.repeat(64),area]);
  await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '16 days')",
    [id,tech.id,users.administrator.id]);
  // Replace only the transport to PostgREST. Use the actual routing and migration for both clients.
  const service={async rpc(name,{p_actor,p_session,p_case,entry,bucket,page_no}) {
    return as('service_role',null,async()=>{
      try {
        const result=name==='cw_fieldlens_investigations'
          ? await q('select cw_fieldlens_investigations($1,$2,$3,$4) value',[p_actor,p_session,p_case,entry])
          : await q('select cw_investigation_queue($1,$2,$3,$4) value',[p_actor,p_session,bucket,page_no]);
        return {data:result.rows[0].value};
      } catch(error){return {error};}
    });
  }};
  const app=express();
  app.use(express.json());
  function auth(req,res,next) {
    const role=req.get('role'), user=users[role];
    if (!user) return res.sendStatus(401);
    req.actor={id:user.id,role};
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:user.session})).toString('base64url')+'.x'};
    req.db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{phone:'+639123456789'}})})})})};
    next();
  }
  for(const prefix of ['/api/mobile','/api','/off'])
    app.use(prefix,incidentRoutes({service},auth,null,true,true,true,true,prefix!=='/off'));
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  if (!server.listening) await new Promise(resolve=>server.once('listening',resolve));
  const web='/api', android='/api/mobile', path='/incidents/'+id+'/investigations', queue='/fieldlens/investigations';
  const call=(base,target,role='technician',method='GET',body)=>fetch('http://127.0.0.1:'+server.address().port+base+target,
    {method,headers:{role,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  for(const base of [web,android]){
    assert.equal((await call(base,queue,'farmer')).status,403);
    for(const query of ['?filter=invalid','?page=0','?filter=today&filter=open','?page=1000001'])
      assert.equal((await call(base,queue+query)).status,422);
  }
  assert.equal((await call('/off',queue)).status,404);
  const {assignment,today}=await (await call(web,path)).json();
  const entry={assignment,day:today,sign:'yellow',extent:'plant',evidence:'different',followup:'photos',
    notes:'Older leaves only',inspected:20,affected:4,due:today};
  for(const bad of [{affected:21},{affected:'1'},{due:'bad'},{inspected:[]},{affected:null}]){
    assert.equal((await call(android,path,'technician','POST',{...entry,...bad})).status,422);
  }
  const post=await call(android,path,'technician','POST',{...entry,op:'finish',finished:true,outcome:'spoof'});
  assert.equal(post.status,200);
  const receipt=await post.json();
  assert.equal(receipt.items[0].outcome,null);
  assert.deepEqual(await (await call(web,path,'technician','POST',entry)).json(),receipt);
  const listed=await call(web,queue+'?filter=today','administrator');
  assert.equal(listed.headers.get('cache-control'),'private, no-store');
  assert.equal((await listed.json()).total,1);
  const finish={assignment,day:today,outcome:'Reviewed a second angle.'};
  for (const role of ['administrator','farmer']) assert.equal((await call(web,path+'/outcome',role,'PUT',finish)).status,403);
  assert.equal((await call(android,path+'/outcome','technician','PUT',{...finish,outcome:' '})).status,422);
  const complete=await (await call(web,path+'/outcome','technician','PUT',finish)).json();
  assert.equal(complete.items[0].outcome,finish.outcome);
  assert.deepEqual(await (await call(android,path+'/outcome','technician','PUT',finish)).json(),complete);
  assert.equal((await call(web,path+'/outcome','technician','PUT',{...finish,outcome:'Overwrite'})).status,409);
  assert.equal((await (await call(android,queue)).json()).total,0);
  assert.equal((await (await call(android,queue+'?filter=finished')).json()).total,1);
  // A full page plus a backfilled day. Each reminder stays separate.
  for(let n=1;n<=17;n++){
    const day=new Date(Date.parse(today+'T00:00:00Z')-n*86400000).toISOString().slice(0,10);
    const result=await call(web,path,'technician','POST',{...entry,day});
    assert.equal(result.status,n===17?422:200);
  }
  const first=await (await call(web,queue)).json();
  assert.equal(first.total,16);
  assert.equal(first.items.length,15);
  const next=await (await call(android,queue+'?page=2')).json();
  assert.equal(next.items.length,1);
  const days=[...first.items,...next.items].map(row=>row.day);
  assert.equal(new Set(days).size,16);
  assert.deepEqual(days,[...days].sort());
  await q("update incidents set status='Resolved' where id=$1",[id]);
  assert.equal((await (await call(web,queue,'administrator')).json()).total,0);
  assert.equal((await (await call(web,path,'administrator')).json()).items.length,17);
  await q('delete from auth.sessions where id=$1',[tech.session]);
  assert.equal((await call(android,path)).status,403);
});

test('Phase 10 restricts source decisions, keeps audit history and exposes only current approved material',async t=>{
  const {db,identity,as}=await database(t);
  const tech=await identity('technician','Guide author'),admin=await identity('administrator','Guide reviewer');
  const farmer=await identity('farmer','Reader');
  const rpc=(who,op,a={})=>as('service_role',null,async()=>(
    await db.query('select public.cw_fieldlens_knowledge($1,$2,$3,$4) as data',
      [who?.id??null,who?.session??null,op,a])).rows[0].data);
  const noAccess={code:'42501'};
  const row={id:randomUUID(),title:'Leaf spots',publisher:'Local office',scope:'Caraga',rights:'office',
    crop:'Rice',topic:'Crop Health',language:'en',proof:'private approval record',url:'',
    summary:'Record which leaves have spots and when they appeared.',
    published:'2025-01-01',expires:(await db.query("select ((now() at time zone 'Asia/Manila')::date+60)::text d")).rows[0].d};
  for (const role of ['anon','authenticated']) {
    await assert.rejects(as(role,farmer,()=>db.query("select public.cw_fieldlens_knowledge(null,null,'catalog','{}')")),noAccess);
    await assert.rejects(as(role,farmer,()=>db.query('select * from cropwatch_private.knowledge_sources')),noAccess);
  }
  await assert.rejects(rpc(farmer,'desk'),noAccess);
  await assert.rejects(rpc({...tech,session:admin.session},'submit',row),noAccess);
  await assert.rejects(rpc(tech,'submit',{...row,expires:'2025-01-02'}),{code:'22023'});
  assert.deepEqual(await rpc(tech,'submit',row),{id:row.id});
  assert.deepEqual(await rpc(tech,'submit',row),{id:row.id});
  assert.deepEqual(await rpc(null,'catalog'),[]);
  const decision={id:row.id,revision:1,reason:'Rights and applicability reviewed',checked:true};
  await assert.rejects(rpc(tech,'approve',decision),noAccess);
  await assert.rejects(rpc(admin,'approve',{...decision,checked:false}),{code:'22023'});
  await rpc(admin,'approve',decision);
  await assert.rejects(rpc(admin,'return',decision),{code:'CW409'});
  await rpc(admin,'draft',{id:row.id,revision:2,advisory:'Please document this for review.'});
  const [publicRow]=await rpc(null,'catalog');
  assert.equal(publicRow.summary,row.summary);
  for (const key of ['proof','advisory','author','history','reason','actor']) assert.ok(!(key in publicRow));
  const {knowledgeDrafts}=await import('../src/routes/knowledge.js');
  const drafts=await knowledgeDrafts({rpc:async(_,{op})=>({data:await rpc(tech,op)})},
    {actor:tech,authSession:{token:'x.'+Buffer.from(JSON.stringify({session_id:tech.session})).toString('base64url')+'.x'}});
  assert.equal(drafts[0].id,row.id);
  assert.match(drafts[0].message,/Leaf spots · Local office/);
  const count={crop:'Rice',subject:'spot',lang:'fil',covered:true};
  await rpc(null,'count',count);await rpc(null,'count',{...count,covered:false});
  await assert.rejects(rpc(null,'count',{...count,subject:'unrestricted private text'}),{code:'23514'});
  const desk=await rpc(admin,'desk');
  assert.deepEqual(desk.counts,[{crop:'Rice',subject:'spot',lang:'fil',questions:2,gaps:1}]);
  assert.deepEqual(desk.items[0].history.map(item=>item.action),['submit','approve','draft']);
  assert.ok(!('counts' in await rpc(tech,'desk')));
  const colleague=await identity('technician','Another technician');
  const shared=(await rpc(colleague,'desk')).items[0];
  assert.equal(shared.advisory,'Please document this for review.');
  assert.ok(!('proof' in shared));
  assert.ok(shared.history.every(entry=>!entry.reason));
  await db.query("update cropwatch_private.knowledge_sources set expires=(now() at time zone 'Asia/Manila')::date-1");
  assert.deepEqual(await rpc(null,'catalog'),[]);
  await rpc(admin,'retire',{...decision,revision:3});
  assert.equal((await rpc(admin,'desk')).items[0].state,'retired');
  const own={...row,id:randomUUID()};
  await rpc(admin,'submit',own);
  await assert.rejects(rpc(admin,'approve',{...decision,id:own.id}),noAccess);
  const peer=await identity('administrator','Second reviewer');
  await rpc(peer,'return',{...decision,id:own.id});
  assert.deepEqual(await rpc(null,'catalog'),[]);
  await db.query('delete from auth.sessions where id=$1',[peer.session]);
  await assert.rejects(rpc(peer,'desk'),noAccess);
});

test('Phase 11 recovery plans use one protected case history across web, mobile, notifications and transfers',async t=>{
  const {db,identity,as}=await database(t),q=db.query.bind(db);
  const users={};
  for (const [key,role] of Object.entries({farm:'farmer',other:'farmer',tech:'technician',next:'technician',admin:'administrator'}))
    users[key]={...await identity(role,'Recovery '+key),role};
  const id=randomUUID(),{farm,tech,admin}=users;
  await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    values($1,$2,'Rice',current_date-2,'Possible disease','Small spots','Under Investigation',$3,$4,'1630400000',$5,'Ampayon')`,
    [id,farm.id,randomUUID(),'c'.repeat(64),area]);
  await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '2 days')",
    [id,tech.id,admin.id]);
  await q(`insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,
    observed_on,sign,extent,evidence,followup,notes,inspected,affected)
    select incident_id,technician_id,assigned_at,current_date-1,'spots','patch','consistent','monitor','CONFIDENTIAL',25,4
    from assignments where incident_id=$1`,[id]);
  const rpc='select cw_fieldlens_recovery($1,$2,$3,$4) value';
  for(const role of ['anon','authenticated']){
    await as(role,farm,async()=>{
      await assert.rejects(q('select * from cropwatch_private.recovery_events'),{code:'42501'});
      await assert.rejects(q(rpc,[farm.id,farm.session,id,null]),{code:'42501'});
    });
  }
  const service={async rpc(name,{p_actor,p_session,p_case,a}){
    assert.equal(name,'cw_fieldlens_recovery');
    return as('service_role',null,async()=>{
      try{return {data:(await q(rpc,[p_actor,p_session,p_case,a])).rows[0].value};}
      catch(error){return {error};}
    });
  }};
  function auth(req,res,next){
    const user=users[req.get('who')];
    if(!user) return res.sendStatus(401);
    req.actor=user;
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:user.session})).toString('base64url')+'.x'};
    req.db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{phone:'+639123456789'}})})})})};
    next();
  }
  const app=express();app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off'])
    app.use(prefix,incidentRoutes({service},auth,null,true,true,true,true,true,true,prefix!=='/off'));
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1'); t.after(()=>server.close());
  if(!server.listening) await new Promise(resolve=>server.once('listening',resolve));
  const path='/incidents/'+id+'/recovery',list='/fieldlens/recovery';
  async function request(who,body,status=200,route=path,base='/api'){
    const res=await fetch('http://127.0.0.1:'+server.address().port+base+route,
      {method:body?'PUT':'GET',headers:{who,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
    const text=await res.text();
    assert.equal(res.status,status,text.slice(0,270));
    if(status===200) assert.equal(res.headers.get('cache-control'),'private, no-store');
    return status===404?null:JSON.parse(text);
  }
  const android='/api/mobile';
  await request('tech',null,404,path,'/off');await request('farm',null,404,list,'/off');
  await request('other',null,403);await request('next',null,403);
  const first=await request('tech'), {today,assignment}=first;
  assert.equal(first.baseline.affected,4);assert.equal(first.state,null);
  assert.equal((await request('farm')).baseline,null);
  const share={action:'share',revision:0,assignment,task:'count',message:'Check the same plants.',due:today};
  for(const who of ['farm','admin']) await request(who,share,403);
  for(const diff of [{task:'fake'},{revision:-1},{message:'  '},{message:'x'.repeat(401)},{due:'2027-02-31'},{due:'2100-01-01'}])
    await request('tech',{...share,...diff},422);
  await request('tech',{...share,assignment:'stale'},409);
  const sent=await request('tech',{...share,notes:'PRIVATE',staffId:admin.id},200,path,android);
  assert.equal(sent.state,'waiting');assert.deepEqual(await request('tech',share),sent);
  await request('tech',{...share,message:'Different'},409);
  await request('tech',{...share,revision:1},409);
  const visible=await request('farm');
  assert.doesNotMatch(JSON.stringify(visible),/PRIVATE|CONFIDENTIAL|spots|inspected":25/);
  assert.equal(visible.items[0].message,share.message);
  for(const who of ['other','next'])assert.equal((await request(who,null,200,list)).total,0);
  for(const query of ['?page=0','?page=1000001','?filter=x','?filter=open&filter=all'])
    await request('farm',null,422,list+query);
  assert.equal((await request('farm',null,200,list+'?filter=waiting',android)).total,1);
  const update={action:'update',assignment,revision:1,message:'More marks after rain',change:'worse',inspected:25,affected:7};
  for(const diff of [{affected:26},{inspected:0},{inspected:null},{affected:'3'},{change:'fake'}])
    await request('farm',{...update,...diff},422);
  await request('tech',update,403);
  const responded=await request('farm',update,200,path,android);
  assert.deepEqual(await request('farm',update),responded);
  assert.equal(responded.state,'review');
  await request('farm',{...update,affected:5},409);
  const queue=await request('admin',null,200,list+'?filter=urgent');
  assert.equal(queue.counts.urgent,1);assert.equal(queue.items[0].id,id);
  assert.doesNotMatch(JSON.stringify(queue),/rain|CONFIDENTIAL|farmer_id|message/);
  await request('tech',{...share,revision:2,task:'compare'});
  await request('farm',{...update,revision:3,change:'better',affected:2});
  const finish={action:'finish',revision:4,assignment,message:'Keep watching for new marks.'};
  const done=await request('tech',finish,200,path,android);
  assert.equal(done.state,'finished');assert.equal(done.items.length,5);
  assert.deepEqual(await request('tech',finish),done);
  assert.equal((await request('admin',null,200,list)).total,0);
  assert.equal((await request('farm',null,200,list+'?filter=finished')).total,1);
  assert.equal((await q("select count(*)::int n from notifications where event_type='field_recovery'")).rows[0].n,5);
  assert.equal((await q("select count(*)::int n from audit_events where action='fieldlens_recovery'")).rows[0].n,5);
  assert.equal((await q('select status from incidents where id=$1',[id])).rows[0].status,'Under Investigation');
  await request('tech',{...share,revision:5});
  await q("update cropwatch_private.recovery_events set due=due-1 where revision=6");
  assert.equal((await request('tech',null,200,list+'?filter=overdue')).total,1);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[users.next.id,id]);
  await request('tech',null,403);await request('farm',{...update,revision:6},409);
  const transferred=await request('next');
  assert.equal(transferred.state,'inactive');assert.equal(transferred.baseline,null);
  assert.ok(transferred.items.every(row=>row.current===false));
  await request('next',{...share,revision:6},409);
  const fresh=await request('next',{...share,revision:6,assignment:transferred.assignment});
  assert.equal(fresh.items[0].current,true);assert.equal(fresh.items[1].current,false);
  const withdrawn=await request('next',{action:'withdraw',message:'New visit needed',revision:7,assignment:transferred.assignment});
  assert.equal(withdrawn.state,'withdrawn');
  await q("update incidents set status='Resolved' where id=$1",[id]);
  assert.equal((await request('farm')).active,false);
  await request('next',{...share,revision:8,assignment:transferred.assignment},409);
  await q('delete from auth.sessions where id=$1',[farm.session]);
  await request('farm',null,403);await request('farm',null,403,list);
});

test('FieldLens case alerts reach only opted-in Android and web sessions that still have access',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db),admin=await identity('administrator','Office');
  const farmer=await identity('farmer','Owner'),tech=await identity('technician','Assigned technician');
  const other=await identity('farmer','Unrelated farmer'),id=randomUUID();
  const service=fn=>as('service_role',null,fn);
  await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    values($1,$2,'Rice',current_date,'Not sure','Test observations','Assigned',$3,$4,'1630400000',$5,'Ampayon')`,
    [id,farmer.id,randomUUID(),'a'.repeat(64),area]);
  await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
  for(const user of [farmer,tech,other]) {
    await service(()=>q('select cw_mobile_push_register($1,$2,$3,$4,$5)',
      [user.id,user.session,randomUUID(),'ExpoPushToken[fixture_'+user.id+']','a'.repeat(64)]));
    await service(()=>q('select cw_web_push_register($1,$2,$3,$4,$5)',
      [user.id,user.session,'https://example.invalid/'+user.id,'A'.repeat(87),'b'.repeat(22)]));
  }
  const notify=(user,type)=>q('insert into notifications(recipient_id,incident_id,title,message,event_type) values($1,$2,$3,$4,$5)',
    [user.id,id,'Private title','Private field notes',type]);
  await q("update account_preferences set language='ceb', case_updates=false where profile_id=$1",[farmer.id]);
  await notify(farmer,'field_recovery');
  await q("update account_preferences set case_updates=true where profile_id=$1",[farmer.id]);
  await notify(other,'field_recovery');
  await notify(tech,'field_recovery');
  await notify(farmer,'field_recovery');
  await notify(farmer,'field_visit');
  await notify(farmer,'unknown_kind');
  for (const table of ['mobile_deliveries','web_push_deliveries']) {
    const counted=await q('select count(*)::int n from cropwatch_private.'+table);
    assert.equal(counted.rows[0].n,3,table);
  }
  await q('delete from assignments where incident_id=$1',[id]);
  for(const kind of ['mobile','web']){
    const claimed=await service(()=>q('select * from cw_'+kind+'_push_preview_claim(10)'));
    assert.deepEqual(claimed.rows.map(x=>x.preview_type).sort(),['field_recovery','field_visit']);
    for (const job of claimed.rows){
      assert.equal(job.locale,'ceb');
      assert.ok((job.endpoint || job.push_token).includes(farmer.id));
      assert.doesNotMatch(JSON.stringify(job),/Private/);
    }
  }
});

test('Phase 13 links only consenting rice drafts across web and mobile, isolates reviews and erases research independently',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const farm=await identity('farmer','Study farmer'), peer=await identity('farmer','Another farmer');
  const tech=await identity('technician','Assigned technician'), other=await identity('technician','Other technician');
  const admin=await identity('administrator','Office');
  const users={farm,peer,tech,other,admin};
  farm.role=peer.role='farmer';
  tech.role=other.role='technician';
  admin.role='administrator';
  const sql='select cw_fieldlens_study($1,$2,$3,$4) as value';
  for(const role of ['anon','authenticated']){
    await as(role,farm,async()=>{
      await assert.rejects(q('select * from cropwatch_private.fieldlens_trials'),{code:'42501'});
      await assert.rejects(q(sql,[farm.id,farm.session,null,{action:'mine'}]),{code:'42501'});
    });
  }
  const service={async rpc(name,{p_actor,p_session,p_ref,a}){
    assert.equal(name,'cw_fieldlens_study');
    assert.doesNotMatch(JSON.stringify(a),/private text|farmer_id|actor_id/);
    return as('service_role',null,async()=>{
      try{return {data:(await q(sql,[p_actor,p_session,p_ref,a])).rows[0].value};}
      catch(error){return {error};}
    });
  }};
  function auth(req,res,next){
    const actor=users[req.get('who')];
    if(!actor) return res.sendStatus(401);
    req.actor=actor;
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:actor.session})).toString('base64url')+'.x'};
    next();
  }
  const app=express();
  app.use(express.json());
  for(const base of ['/api/mobile','/api','/off'])
    app.use(base,incidentRoutes({service},auth,null,true,true,true,true,true,true,true,base!=='/off'));
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  if(!server.listening) await new Promise(resolve=>server.once('listening',resolve));
  const root='/fieldlens/study',key=randomUUID(),draft=root+'/drafts/'+key,mobile='/api/mobile';
  async function request(who,path=root,body=null,status=200,base='/api'){
    const response=await fetch('http://127.0.0.1:'+server.address().port+base+path,{
      method:body?'PUT':'GET',headers:{who,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,
    });
    const text=await response.text();
    assert.equal(response.status,status,text.slice(0,240));
    if(status===200)assert.equal(response.headers.get('cache-control'),'private, no-store');
    return status===200?JSON.parse(text):null;
  }
  await request('farm',draft,null,404,'/off');
  await request('guest',draft,null,401);
  await request('tech',root,null,403);
  await request('admin',draft,null,403);
  assert.deepEqual(await request('farm',draft),{});
  assert.equal((await request('farm')).count,0);
  const join={action:'join',lang:'ceb',protocol:'rice-v1'};
  await request('farm',draft,{...join,lang:'bad'},422);
  const first=await request('farm',draft,{...join,farmer_id:peer.id,arm:'fixed',note:'private text'});
  assert.equal(first.question,null);
  assert.deepEqual(await request('farm',draft,join,200,mobile),first);
  assert.deepEqual(await request('peer',draft),{});
  const show={action:'show',trial:first.trial,lang:'ceb',detail:'short',topic:'holes'};
  await request('peer',draft,show,409);
  await request('farm',draft,{...show,detail:'private text'},422);
  const result=await request('farm',draft,show,200,mobile);
  assert.ok(['holes','other'].includes(result.question));
  assert.deepEqual(await request('farm',draft,{...show,topic:'spots'}),result);
  const second=root+'/drafts/'+randomUUID();
  const next=await request('farm',second,join);
  assert.equal((await request('farm',second,{...show,trial:next.trial})).question,result.question);
  assert.equal((await request('farm')).count,2);
  await request('farm',second,{action:'leave',trial:next.trial});
  await request('farm',second,{...show,trial:next.trial},409);

  const id=randomUUID(),path='/incidents/'+id+'/study';
  await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    values($1,$2,'Rice',current_date,'Possible disease','Holes along the edges.','Under Investigation',$3,$4,'1630400000',$5,'Ampayon')`,
    [id,farm.id,key,'a'.repeat(64),area]);
  await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
  await request('farm',draft,join,409);
  await request('other',path,null,403);
  await request('admin',path,null,403);
  await request('farm',path,null,403);
  const review=await request('tech',path);
  assert.equal(review.trial,first.trial);
  assert.deepEqual(Object.keys(review).sort(),['assignment','trial']);
  const decision={...review,action:'review',best:'none',outcome:'mandatory'};
  await request('tech',path,{...decision,best:'constructor'},422);
  await request('tech',path,{...decision,assignment:'2024-01-01'},409);
  await q('update assignments set technician_id=$2,assigned_at=clock_timestamp() where incident_id=$1',[id,other.id]);
  await request('tech',path,decision,403);
  await request('other',path,decision,409);
  const current={...decision,...await request('other',path)};
  assert.deepEqual(await request('other',path,current,200,mobile),{done:true});
  await request('other',path,current,409);
  assert.deepEqual(await request('other',path),{done:true});
  assert.deepEqual(await request('admin'),{groups:[],evaluation:null});
  const samples=(await service.rpc('cw_fieldlens_study',{p_actor:admin.id,p_session:admin.session,p_ref:null,a:{action:'summary'}})).data;
  assert.equal(samples.length,1);
  assert.equal(samples[0].outcome,'mandatory');
  assert.equal(samples[0].topic,'holes');
  assert.equal(samples[0].best,'none');
  assert.doesNotMatch(JSON.stringify(samples),/Holes along|[a-f0-9]{8}-/);
  assert.equal((await request('farm',root,{action:'withdraw'},200,mobile)).count,0);
  assert.deepEqual(await request('other',path),{});
  await request('other',path,current,409);
  assert.equal((await q('select status from incidents where id=$1',[id])).rows[0].status,'Under Investigation');
  await q('delete from auth.sessions where id=$1',[farm.session]);
  await request('farm',root,null,403);
});

test('Phase 14 isolates consent, validates actual frames and maps masked reviews to paired results',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const farm=await identity('farmer','Study farmer'), peer=await identity('farmer','Another farmer');
  const tech=await identity('technician','Assigned technician'), other=await identity('technician','Other technician');
  const admin=await identity('administrator','Office');
  const users={farm,peer,tech,other,admin};
  farm.role=peer.role='farmer';
  tech.role=other.role='technician';
  admin.role='administrator';
  const sql='select cw_fieldlens_framing($1,$2,$3,$4) as value';
  for(const role of ['anon','authenticated']){
    await as(role,farm,async()=>{
      await assert.rejects(q('select * from cropwatch_private.framing_trials'),{code:'42501'});
      await assert.rejects(q(sql,[farm.id,farm.session,null,{action:'mine'}]),{code:'42501'});
    });
  }
  const service={async rpc(name,{p_actor,p_session,p_case,a}){
    assert.equal(name,'cw_fieldlens_framing');
    assert.doesNotMatch(JSON.stringify(a),/private text|farmer_id|actor_id/);
    return as('service_role',null,async()=>{
      try{return {data:(await q(sql,[p_actor,p_session,p_case,a])).rows[0].value};}
      catch(error){return {error};}
    });
  }};
  function auth(req,res,next){
    const actor=users[req.get('who')];
    if(!actor) return res.sendStatus(401);
    req.actor=actor;
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:actor.session})).toString('base64url')+'.x'};
    next();
  }
  const app=express();
  app.use(express.json());
  for(const base of ['/api/mobile','/api','/off'])
    app.use(base,incidentRoutes({service},auth,null,true,true,true,true,true,true,true,true,base!=='/off'));
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  if(!server.listening) await new Promise(resolve=>server.once('listening',resolve));
  const root='/fieldlens/framing',mobile='/api/mobile';
  async function request(who,path=root,body=null,status=200,base='/api'){
    const response=await fetch('http://127.0.0.1:'+server.address().port+base+path,{
      ...(body instanceof FormData ? {method:'POST',headers:{who},body} :
        {method:body?'PUT':'GET',headers:{who,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),
    });
    const text=await response.text();
    assert.equal(response.status,status,text.slice(0,240));
    if(status===200)assert.equal(response.headers.get('cache-control'),'private, no-store');
    return status===200?JSON.parse(text):null;
  }
  async function makeCase(owner) {
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,'Rice',current_date,'Possible disease','Holes along the edges.','Under Investigation',$3,$4,'1630400000',$5,'Ampayon')`,
      [id,owner.id,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
    return id;
  }
  const id=await makeCase(farm),path='/incidents/'+id+'/framing';
  const start={action:'start',protocol:'framing-v1'};
  await request('farm',path,null,404,'/off');
  await request('guest',path,null,401);
  await request('peer',path,null,403);
  await request('admin',path,null,403);
  await request('other',path,null,403);
  await request('farm',root,null,403);
  await request('farm',path,{action:'start'},422);
  assert.deepEqual(await request('farm',path),{state:'ready'});
  assert.deepEqual(await request('tech',path),{state:'hidden'});
  const sharp=(await import('sharp')).default;
  const tag=await sharp(await readFile(new URL('../public/assets/fieldlens-marker.svg',import.meta.url)))
    .resize(150,150).png().toBuffer();
  async function jpeg(background,marker=false){
    return (await sharp({create:{width:640,height:420,channels:3,background}})
      .composite(marker?[{input:tag,left:60,top:120}]:[]).withMetadata().jpeg().toBuffer()).toString('base64');
  }
  const frames={referencePhoto:await jpeg('#126330'),ordinaryPhoto:await jpeg('#405a16'),guidedPhoto:await jpeg('#648757',true)};
  const form=(trial,params={})=>{
    const data=new FormData();
    for(const [key,v] of Object.entries({trial,ordinary:'4100',guided:'5600',...frames,...params})) data.append(key,v);
    return data;
  };
  await request('farm',path,form(randomUUID()),409);
  const first=await request('farm',path,{...start,farmer_id:peer.id,note:'private text'});
  assert.equal(first.state,'capture');
  assert.equal(typeof first.guidedFirst,'boolean');
  const {trial}=first;
  assert.deepEqual(await request('farm',path,start,200,mobile),first);
  await request('farm',path,form(trial,{guided:'0'}),422);
  await request('farm',path,form(trial,{guidedPhoto:'not an image'}),422);
  await request('farm',path,form(trial,{guidedPhoto:frames.ordinaryPhoto}),422);
  await request('farm',path,form(trial,{aligned:'true'}),422);
  await request('farm',path,form(randomUUID()),409);
  const sent=await request('farm',path,form(trial),200,mobile);
  assert.equal(sent.state,'waiting');
  assert.equal(sent.aligned,true);
  assert.equal(sent.images,undefined);
  await request('farm',path,form(trial),409);
  assert.deepEqual((await request('tech')).items.map(x=>x.id),[id]);
  assert.deepEqual(await request('other'),{items:[]});
  const review=await request('tech',path);
  assert.deepEqual(Object.keys(review).sort(),['expires','images','state','trial']);
  assert.equal(review.state,'review');
  const row=async()=>(await q('select * from cropwatch_private.framing_trials where incident_id=$1',[id])).rows[0];
  const stored=await row();
  assert.equal(stored.ordinary_aligned,false);
  assert.deepEqual(review.images,[stored.previews[0],stored.previews[stored.guided_a?2:1],stored.previews[stored.guided_a?1:2]]);
  for(const image of review.images)assert.equal((await sharp(Buffer.from(image,'base64')).metadata()).exif,undefined);
  const rate={action:'rate',trial,a:'yes',b:'unsure'};
  await request('tech',path,{...rate,b:'skip'},422);
  await request('tech',path,{...rate,trial:randomUUID()},409);
  assert.deepEqual(await request('tech',path,rate,200,mobile),{state:'done'});
  await request('tech',path,rate,409);
  assert.equal((await row()).previews,null);
  assert.equal((await row()).guided_rating,stored.guided_a?'yes':'unsure');
  assert.deepEqual(await request('tech',path),{state:'done'});
  assert.deepEqual(await request('admin'),{pending:true});
  const rpc=async(actor,id,a)=>(await service.rpc('cw_fieldlens_framing',
    {p_actor:actor.id,p_session:actor.session,p_case:id,a})).data;
  for(let n=1;n<=4;n++){
    const owner=await identity('farmer','Participant '+n), caseId=await makeCase(owner);
    const {trial}=await rpc(owner,caseId,start);
    const waiting=await rpc(owner,caseId,{action:'submit',trial,ordinary:5000,guided:4000,ordinaryAligned:true,aligned:false,previews:stored.previews});
    assert.equal(waiting.state,'waiting');
    if(n===4)assert.deepEqual(await request('admin'),{pending:true});
    assert.deepEqual(await rpc(tech,caseId,{action:'rate',trial,a:'no',b:'no'}),{state:'done'});
  }
  const metrics=await request('admin',root,null,200,mobile);
  assert.deepEqual(metrics,{farmers:5,pairs:5,both:0,neither:4,deltaMs:-1000,
    ordinary:{aligned:4,yes:+!stored.guided_a,unsure:+stored.guided_a,ms:5000},
    guided:{aligned:1,yes:+stored.guided_a,unsure:+!stored.guided_a,ms:4000}});
  const withdraw={action:'withdraw',trial};
  await request('farm',path,withdraw);
  assert.deepEqual(await request('admin'),{pending:true});
  const next=await request('farm',path,start);
  await request('farm',path,withdraw,409);
  const miss=await request('farm',path,form(next.trial,{guidedPhoto:await jpeg('#814042')}));
  assert.equal(miss.aligned,false);
  await q("update cropwatch_private.framing_trials set uploaded=now()-interval '8 days' where incident_id=$1",[id]);
  assert.deepEqual(await request('tech'),{items:[]});
  await request('tech',path,{...rate,trial:next.trial},409);
  await q('select cropwatch_private.expire_framing()');
  assert.equal((await row()).previews,null);
  assert.equal((await request('farm',path)).state,'expired');
  await request('farm',path,{...withdraw,trial:next.trial});
  const final=await request('farm',path,start);
  await request('farm',path,form(final.trial));
  await q('update assignments set technician_id=$2,assigned_at=clock_timestamp() where incident_id=$1',[id,other.id]);
  await request('tech',path,null,403);
  assert.deepEqual(await request('other',path),{state:'hidden'});
  await request('other',path,{...rate,trial:final.trial},409);
  assert.equal((await request('farm',path)).state,'inactive');
  await q("update incidents set status='Resolved' where id=$1",[id]);
  await request('farm',path,{...withdraw,trial:final.trial});
  assert.equal(await row(),undefined);
  assert.equal((await q('select count(*) from incident_photos where incident_id=$1',[id])).rows[0].count,0);
  await q('delete from auth.sessions where id=$1',[farm.session]);
  await request('farm',path,null,403);
});

test('Phase 15 privately replays authorized months and deduplicates both reports and later field checks',async t=>{
  const {fieldRoutes,analyticsCsv}=await import('../src/routes/field-tools.js');
  const {replayWindow,replayRequest,replayPath}=await import('../public/assets/fieldlens-replay.js');
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const admin=await identity('administrator','Replay admin'),tech=await identity('technician','Replay technician');
  const farmers=[];
  for(let n=0;n<12;n++) farmers.push(await identity('farmer','Participant '+n));
  const users={admin:{...admin,role:'administrator'},tech:{...tech,role:'technician'},farmer:{...farmers[0],role:'farmer'}};
  async function review(index, months, sign='spots', crop='Rice', status='Under Investigation') {
    const id=randomUUID(), photo=randomUUID(), owner=farmers[index].id;
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Leaf marks on rice plants.',$4,$5,$6,'1630400000',$7,'Ampayon')`,
      [id,owner,crop,status,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values($1,$2,$3)',[id,tech.id,admin.id]);
    await q("insert into incident_photos(id,incident_id,object_path,content_type,size_bytes) values ($1,$2,$3,'image/webp',42)",
      [photo,id,owner+'/'+photo+'.webp']);
    await q(`insert into fieldlens_reviews(incident_id,reviewer_id,photo_id,sign,created_at)
      values($1,$2,$3,$4,(date_trunc('month',now() at time zone 'Asia/Manila')-
        make_interval(months=>$5)+make_interval(days=>$6)) at time zone 'Asia/Manila')`,[id,tech.id,photo,sign,months,7*(index%4)]);
    return id;
  }

  const place='1630400000',window=replayWindow(),run=replayRequest(place,window.through);
  const sql='select public.cw_fieldlens_replay($1,$2,$3,$4,$5,$6) as data';
  const query=(actor,body=run)=>q(sql,[actor.id,actor.session,body.area,body.through,body.protocol,body.confirmed]);
  const call=(actor,body)=>as('service_role',null,async()=>(await query(actor,body)).rows[0].data);
  const receipt=async()=>(await q('select * from cropwatch_private.fieldlens_replay_runs')).rows;
  for(const role of ['anon','authenticated']){
    await as(role,admin,async()=>{
      await assert.rejects(query(admin),{code:'42501'});
      await assert.rejects(q('select * from cropwatch_private.fieldlens_replay_runs'),{code:'42501'});
    });
  }
  for(const actor of [tech,farmers[0],{...admin,session:tech.session}])await assert.rejects(call(actor),{code:'42501'});
  await assert.rejects(call(admin,{...run,confirmed:false}),{code:'42501'});
  await assert.rejects(call(admin,{...run,through:'2000-01'}),{code:'CW409'});
  assert.equal((await receipt()).length,0);
  const ids=[];
  for(let i=0;i<10;i++){
    ids.push(await review(i,2,'spots',i%2?'Rice':'RICE'));
    if(i<5){
      await review(i,3);
      await review(i,14);
      await review(i+5,14,'wilt');
      await review(i,1,'holes'); // Latest complete month is reserved for outcomes.
      await review(i,0,'holes');
      await review(i,2,'mixed');
    }
    if(i<4)await review(i,2,'holes');
  }
  const repeat=await review(0,2);
  async function check(id,evidence='consistent',day=1,lag=1,sign='spots'){
    await q(`insert into cropwatch_private.fieldlens_investigations
      (incident_id,technician_id,assigned_at,observed_on,recorded_at,sign,extent,evidence,followup,notes)
      select $1,$2,now()-interval '6 months',d::date,(d+make_interval(months=>1-$5)) at time zone 'Asia/Manila',
        $6,'plant',$3,'monitor','PRIVATE NOTE' from
        (select date_trunc('month',now() at time zone 'Asia/Manila')-interval '1 month'+make_interval(days=>$4) d) x`,
      [id,tech.id,evidence,day,lag,sign]);
  }
  for(let i=0;i<4;i++)await check(ids[i],i<3?'consistent':'different');
  await check(repeat,'different',2);
  await check(ids[5],'unchecked');
  await check(ids[6],'consistent',3,0); // Backfilled one month late.
  await check(ids[7],'consistent',1,1,'mixed');
  let rows=await call(admin);
  const row=rows.find(x=>x.month===window.through);
  assert.deepEqual(row,{month:window.through,sign:'spots',crop:'rice',current:10,previous:5,
    annual:5,reporters:10,annualReporters:10,covered:true,verdict:'unknown'});
  assert.equal(rows.length,2);
  assert.equal(rows[1].previous,null);
  assert.equal(rows[1].annual,null);
  await check(ids[4],'different');
  assert.equal((await call(admin))[0].verdict,'support');
  await check(ids[8],'different');
  assert.equal((await call(admin))[0].verdict,'split');
  assert.deepEqual(await call(admin,{...run,area:'1600301000'}),[]);
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_replay');
    const {p_actor:id,p_session:session,p_area:area,p_through:through,p_protocol:protocol,p_confirmed:confirmed}=args;
    try{return {data:await call({id,session},{area,through,protocol,confirmed})};}catch(error){return {error};}
  }};
  function auth(req,res,next){
    const actor=users[req.get('who')];
    if(!actor)return res.sendStatus(401);
    req.actor=actor;
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:actor.session})).toString('base64url')+'.x'};
    req.db={rpc:async name=>({data:name==='cw_case_analytics'?{days:90,counts:{},groups:[],timing:{},geography:[]}:[]})};
    next();
  }
  const app=express();
  app.use(express.json());
  for(const base of ['/api/mobile','/api','/off']){
    const config=readConfig({APP_ORIGIN:'http://localhost:3000',CROPWATCH_FIELDLENS_REVIEW:'1',
      CROPWATCH_FIELDLENS_PATTERNS:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_INVESTIGATIONS:'1',
      CROPWATCH_FIELDLENS_REPLAY:base==='/off'?'0':'1'});
    app.use(base,fieldRoutes(config,auth,{service}));
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  if(!server.listening)await new Promise(resolve=>server.once('listening',resolve));
  async function request(who,body,status=200,base='/api'){
    const res=await fetch('http://127.0.0.1:'+server.address().port+base+(body?replayPath:'/analytics'),{
      headers:{who,'Content-Type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
    const text=await res.text();
    assert.equal(res.status,status,text.slice(0,120));
    if(status===200){
      assert.match(res.headers.get('cache-control'),/no-store/);
      assert.doesNotMatch(text,/PRIVATE NOTE|Leaf marks on rice plants|[a-f0-9]{8}-[a-f0-9]{4}-/);
      return JSON.parse(text);
    }
  }
  const before=(await receipt()).length;
  const summary=await request('admin');
  assert.deepEqual(summary.fieldlensReplay,window);
  assert.doesNotMatch(analyticsCsv(summary),/replay|seasonal/i);
  assert.equal((await request('tech')).fieldlensReplay,undefined);
  assert.equal((await request('admin',null,200,'/off')).fieldlensReplay,undefined);
  await request('admin',run,404,'/off');
  await request('guest',run,401);
  await request('tech',run,403);
  await request('farmer',run,403,'/api/mobile');
  await request('admin',{...run,confirmed:'yes'},422);
  await request('admin',{...run,area:'9999999999'},422);
  await request('admin',{...run,through:'2020-10'},409);
  assert.equal((await receipt()).length,before);
  const web=await request('admin',{...run,p_actor:tech.id,notes:'PRIVATE NOTE'});
  assert.deepEqual(await request('admin',run,200,'/api/mobile'),web);
  assert.equal(web.paired,1);
  assert.deepEqual(web.monthly,{flags:1,checked:0,supported:0,missed:0});
  assert.equal(web.rows[0].seasonal,true);
  assert.equal(web.rows[0].verdict,'split');
  assert.equal((await receipt()).length,before+2);
  assert.equal((await receipt())[0].administrator,admin.id);
  assert.equal((await q('select count(*) from cropwatch_private.fieldlens_plans')).rows[0].count,0);
  await q('delete from auth.sessions where id=$1',[admin.session]);
  await request('admin',run,403);
});

test('Phase 16 enforces two independent permissions, time and farmer exclusions, paired totals and withdrawal',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const tech=await identity('technician','Study reviewer'), admin=await identity('administrator','Study office');
  const other=await identity('technician','Second reviewer'),peer=await identity('farmer','Other farmer');
  const owners=await Promise.all(Array.from({length:6},(_,i)=>identity('farmer','Owner '+i)));
  const query=(actor,op,id,a={},base=false)=>q('select '+(base?'cw_fieldlens_comparison':'cw_fieldlens_match_study')+
    '($1,$2,$3,$4,$5) as result',[actor.id,actor.session,id,op,a]);
  const call=(...args)=>as('service_role',null,async()=>(await query(...args)).rows[0].result);
  const allow=(who,id,allowed=true,revision=0,comparisonRevision=1)=>call(who,'save',id,{allowed,revision,comparisonRevision});
  const compare=(who,id,allowed=true,revision=0)=>call(who,'save',id,{allowed,revision},true);
  const counts=()=>call(admin,'summary',null);
  const search=id=>call(tech,'search',id);
  async function report(owner,earlier=false,sign='spots',enroll=true){
    const id=randomUUID(),photo=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,'Rice',current_date,'Possible disease','Leaf marks on two plants.','Under Investigation',
      $3,$4,'1630400000',$5,'Ampayon')`,[id,owner.id,randomUUID(),'b'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,tech.id,admin.id]);
    await q("insert into incident_photos(id,incident_id,object_path,content_type,size_bytes) values ($1,$2,$3,'image/webp',44)",
      [photo,id,owner.id+'/'+photo+'.webp']);
    await as('authenticated',tech,()=>q('select cw_record_fieldlens($1,$2,$3)',[id,sign,['photos/'+photo]]));
    if(earlier)await q("update incidents set status='Verified',verified_at=now() where id=$1",[id]);
    if(enroll){await compare(owner,id);await allow(owner,id);}
    return id;
  }
  const a=await report(peer,true,'holes'), b=await report(peer,true), same=await report(owners[0],true);
  const hidden=await report(peer,true,'spots',false);
  await compare(peer,hidden);
  const target=await report(owners[0],false,'spots',false);
  const future=await report(peer,true);
  assert.deepEqual(await search(target),{state:'permission'});
  await assert.rejects(allow(owners[0],target),{code:'CW409'});
  await compare(owners[0],target);
  assert.equal((await search(target)).state,'permission');
  assert.equal((await allow(owners[0],target)).allowed,true);
  await assert.rejects(allow(peer,target,false,1),{code:'42501'});
  await assert.rejects(call(other,'search',target),{code:'42501'});
  await assert.rejects(call({...tech,session:admin.session},'search',target),{code:'42501'});
  await assert.rejects(call(tech,'summary',null),{code:'42501'});
  await as('authenticated',admin,async()=>{
    for(const table of ['match_ratings','match_permissions'])
      await assert.rejects(q('select * from cropwatch_private.'+table),{code:'42501'});
    await assert.rejects(query(admin,'summary',null),{code:'42501'});
  });
  const first=await search(target);
  assert.equal(first.state,'ready');
  assert.deepEqual(first.candidates.map(c=>c.id),[b,a]);
  assert.ok(!JSON.stringify(first).includes('Leaf marks'));
  const rate=async(id,aiVote,recentVote,snapshot)=>
    call(tech,'rate',id,{snapshot:snapshot||(await search(id)).snapshot,ai:a,recent:b,aiVote,recentVote,shared:false});
  await allow(peer,b,false,1);
  await allow(peer,b,true,2);
  await assert.rejects(rate(target,'yes','no',first.snapshot),{code:'CW409'});
  await rate(target,'yes','no');
  assert.equal((await search(target)).state,'rated');
  await assert.rejects(rate(target,'no','yes',first.snapshot),{code:'CW409'});
  const trials=[['yes','yes'],['no','yes'],['no','no'],['unsure','yes'],['yes','no']];
  for(const [i,votes] of trials.entries()){
    const id=await report(owners[i+1]);
    if(i===4)assert.deepEqual(await counts(),{state:'small'});
    await rate(id,...votes);
  }
  assert.deepEqual(await counts(),{state:'results',total:6,paired:5,shared:0,both:1,aiOnly:2,recentOnly:1,neither:1});
  await allow(owners[0],target,false,1);
  assert.deepEqual(await counts(),{state:'small'});
  assert.equal((await call(owners[0],'permission',target,{},true)).allowed,true);
  await compare(peer,a,false,1);
  assert.equal((await q('select count(*)::int n from cropwatch_private.match_ratings')).rows[0].n,0);
  await compare(peer,a,true,2);
  assert.equal((await call(peer,'permission',a)).allowed,false);
  await assert.rejects(allow(peer,a,true,2,1),{code:'CW409'});
  assert.equal((await q('select count(*)::int n from cropwatch_private.comparison_feedback')).rows[0].n,0);
});

test('Phase 23 evidence is service-only, session checked, scoped by request date and excludes rice',async t=>{
  const {evidenceSummary}=await import('../src/routes/fieldlens-evidence.js');
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const admin=await identity('administrator','Evidence office');
  const tech=await identity('technician','Evidence technician');
  const rpc=(actor,days=30)=>q('select cw_fieldlens_evidence($1,$2,$3) result',[actor.id,actor.session,days]);
  const read=(actor,days)=>as('service_role',null,async()=>(await rpc(actor,days)).rows[0].result);
  for(const role of ['authenticated','anon'])await as(role,admin,()=>assert.rejects(rpc(admin),{code:'42501'}));
  await assert.rejects(read(tech),{code:'42501'});
  await assert.rejects(read({...admin,session:tech.session}),{code:'42501'});
  await assert.rejects(read(admin,7),{code:'22023'});
  async function report(farmer,crop,older,offset=0){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Yellow leaves by the fence.','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'b'.repeat(64),area]);
    async function action(ask,message,hours,visibility='farmer'){
      const actor=ask?tech:farmer;
      const active='Under Investigation',waiting='Needs More Information';
      await q(`insert into case_actions(incident_id,actor_id,actor_role,action_key,payload_hash,action_type,
        visibility,message,status_before,status_after,created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()-make_interval(hours=>$11))`,
        [id,actor.id,ask?'technician':'farmer',randomUUID(),'c'.repeat(64),ask?'request_info':'clarify',
          visibility,message,ask?active:waiting,ask?waiting:active,hours+offset]);
    }
    await action(true,'Private staff note',150,'staff');
    if(older){
      await action(true,'How many rows?',120);
      await action(false,'Two rows.',72);
    }
    await action(true,'Which part? When? How many rows? Send a photo.',60);
    await action(false,older?'It was yesterday.':'I will check.',older?48:24);
    // Only a photo from this reporting farmer on the latest reply qualifies.
    const owner=older?farmer:tech,photo=randomUUID(),path=owner.id+'/'+photo+'.webp';
    await q(`insert into cropwatch_private.staged_media(id,owner_id,scope_key,object_path,digest,original_name,content_type,size_bytes)
      values ($1,$2,$3,$4,$5,'private.webp','image/webp',99)`,[photo,owner.id,randomUUID(),path,'a'.repeat(64)]);
    await q(`insert into case_attachments(id,incident_id,action_id,uploaded_by,object_path,original_name,content_type,size_bytes)
      select $1,$2,id,$3,$4,'private.webp','image/webp',99 from case_actions
      where incident_id=$2 and action_type='clarify' order by created_at desc limit 1`,[photo,id,owner.id,path]);
    return id;
  }
  const first=await identity('farmer','First farmer');
  for(const crop of ['Rice',' PALAY ','humay','\tRiCe\n'])await report(first,crop,true);
  const id=await report(first,'Corn',true);
  await report(first,'Corn',false,24*40);
  for(let i=1;i<10;i++){
    if(i===4)assert.deepEqual(await read(admin),[]);
    await report(await identity('farmer','Farmer '+i),'Corn',i<5);
  }
  const rows=await read(admin);
  assert.equal(rows.length,10);
  assert.equal((await read(admin,90)).length,11);
  assert.doesNotMatch(JSON.stringify(rows),new RegExp([first.id,id,tech.id,'Private staff note','private.webp'].join('|')));
  const summary=evidenceSummary(rows,30);
  assert.deepEqual(summary.response,{n:15,total:15});
  assert.equal(summary.medianHours,36);
  assert.deepEqual(summary.withinDay,{n:5,total:15});
  assert.deepEqual(summary.repeat,{n:5,total:10});
  assert.deepEqual(summary.gaps,{part:{n:0,total:10},change:null,extent:{n:5,total:10},time:{n:5,total:10},photo:{n:5,total:10}});
  assert.doesNotMatch(JSON.stringify(summary),/farmer|yesterday|photo\.|subject|reporter|fence|created_at/i);
  await q('delete from auth.sessions where id=$1',[admin.session]);
  await assert.rejects(read(admin),{code:'42501'});
});

test('Phase 18 protects dashboard and CSV while Phase 19 shares the office plan across web and mobile',async t=>{
  const {fieldRoutes}=await import('../src/routes/field-tools.js');
  const {researchPath}=await import('../public/assets/fieldlens-research.js');
  const {db,identity,as}=await database(t);
  const admin=await identity('administrator','Office');
  const technician=await identity('technician','Technician');
  const farmer=await identity('farmer','Farmer');
  const users={administrator:admin,technician,farmer};
  const names={
    cw_fieldlens_study:['p_actor','p_session','p_ref','a'],
    cw_fieldlens_framing:['p_actor','p_session','p_case','a'],
    cw_fieldlens_match_study:['p_actor','p_session','p_case','op','a'],
    cw_fieldlens_question_review:['p_actor','p_session','p_ref','a'],
    cw_fieldlens_pilot:['p_actor','p_session','a'],
  };
  const service={async rpc(name,args){
    const keys=names[name];
    assert.deepEqual(Object.keys(args).sort(),[...keys].sort());
    const params=keys.map((k,i)=>k+'=> $'+(i+1)).join(',');
    try{
      const result=await db.query('select public.'+name+'('+params+') as result',keys.map(k=>args[k]));
      return {data:result.rows[0].result};
    }catch(error){return {error};}
  }};
  const app=express();
  const auth=(req,res,next)=>{
    const role=req.get('who'),user=users[role];
    if(!user)return res.sendStatus(401);
    req.actor={...user,role};
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:user.session})).toString('base64url')+'.x'};
    req.db={rpc:async name=>({data:name==='cw_case_analytics'?{geography:[],groups:[],counts:{},timing:{}}:[]})};
    next();
  };
  app.use(express.json());
  for(const base of ['/api/mobile','/api','/off','/legacy']){
    app.use(base,fieldRoutes({fieldLensReview:true,fieldLensStudy:true,fieldLensQuestionReview:true,fieldLensPilot:base!=='/legacy',
      fieldLensResearch:base!=='/off',fieldLensFraming:true,fieldLensMatchStudy:true,fieldLensComparison:true,
      fieldLensReplay:true,fieldLensPatterns:true,fieldLensInvestigations:true},auth,{service}));
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  async function get(base,path=researchPath,who='administrator',status=200){
    const response=await fetch(origin+base+path,{headers:{who}});
    assert.equal(response.status,status,base+path);
    if(status===200){
      assert.match(response.headers.get('cache-control'),/no-store/);
      return response.json();
    }
  }
  // Phase 19 shares the real administrator session and research endpoint on both clients.
  const plan={revision:0,target:32,retention:75,baseline:25};
  async function save(base,body,expected,who='administrator'){
    const res=await fetch(origin+base+researchPath+'/pilot',{method:'PUT',
      headers:{who,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal(res.status,expected);
    if(expected===200){
      assert.match(res.headers.get('cache-control'),/no-store/);
      return res.json();
    }
  }
  const rpc=(actor,a)=>db.query('select cw_fieldlens_pilot($1,$2,$3)',[actor.id,actor.session,a]);
  for(const role of ['anon','authenticated'])await as(role,admin,async()=>{
    await assert.rejects(db.query('select * from cropwatch_private.fieldlens_pilot'),{code:'42501'});
    await assert.rejects(rpc(admin,null),{code:'42501'});
  });
  await as('service_role',null,async()=>{
    await assert.rejects(db.query('select * from cropwatch_private.fieldlens_pilot'),{code:'42501'});
    for(const actor of [farmer,technician,{...admin,session:farmer.session}])
      await assert.rejects(rpc(actor,plan),{code:'42501'});
    for(const body of [{...plan,target:19},{...plan,baseline:101},{...plan,retention:0},{...plan,note:'PII'},
      {...plan,revision:null},{...plan,target:'25'},{...plan,retention:52.1},{}]){
      await assert.rejects(rpc(admin,body),{code:'22023'});
      await save('/api',body,422);
    }
    await save('/legacy',plan,404);
    await save('/off',plan,404);
    await save('/api',plan,401,'unknown');
    for(const role of ['farmer','technician'])await save('/api/mobile',plan,403,role);
    assert.equal((await get('/legacy')).pilot,undefined);
    assert.deepEqual((await get('/api')).pilot,{state:'ok',data:{revision:0}});
    const first=await save('/api',plan,200);
    assert.deepEqual(first,{...plan,revision:1,updated:first.updated});
    assert.ok(Date.parse(first.updated));
    assert.deepEqual(await save('/api/mobile',plan,200),first);
    assert.deepEqual((await get('/api/mobile')).pilot.data,first);
    await save('/api/mobile',{...plan,target:24},409);
    const second=await save('/api/mobile',{...plan,revision:1,target:40},200);
    assert.equal(second.revision,2);
    assert.equal(second.target,40);
    assert.deepEqual((await get('/api')).pilot.data,second);
    await save('/api',plan,409);
  });
  await get('/off',researchPath,'administrator',404);
  await get('/api',researchPath,'none',401);
  await get('/api',researchPath+'?days=90','administrator',422);
  for(const role of ['farmer','technician']){
    await get('/api',researchPath,role,403);
    await get('/api/mobile',researchPath+'/export',role,403);
  }
  assert.equal((await get('/api','/analytics','technician')).fieldlensResearch,undefined);
  assert.equal((await get('/api','/analytics')).fieldlensResearch,true);
  assert.equal((await get('/off','/analytics')).fieldlensResearch,undefined);
  await as('service_role',null,async()=>{
    const d=await get('/api');
    assert.deepEqual(d.framing,{state:'ok',data:{pending:true}});
    assert.deepEqual(d.matches,{state:'ok',data:{state:'small'}});
    assert.equal(d.labels.data.total,0);
    assert.deepEqual(d.rice.data.groups,[]);
    assert.ok(d.replay.data.through);
    await get('/api/mobile',researchPath+'/export','administrator',409);
  });
  const participants=[];
  for(let i=0;i<10;i++){
    const user=await identity('farmer','Research '+i);
    participants.push(user);
    await db.query('insert into cropwatch_private.fieldlens_trials(farmer,draft,arm,lang) values($1,$2,$3,$4)',
      [user.id,randomUUID(),i%2?'fixed':'model','en']);
  }
  await as('service_role',null,async()=>{
    const d=await get('/api/mobile');
    assert.equal(d.rice.data.groups[0].model.starts,5);
    assert.equal(d.rice.data.groups[0].model.submitted,undefined);
    assert.equal(d.rice.data.groups[0].model.reviewedFarmers,undefined);
    for(const base of ['/api','/api/mobile']){
      const file=await get(base,researchPath+'/export');
      assert.match(file.csv,/"starts"/);
      assert.doesNotMatch(file.csv,/replay|submitted|[a-f0-9]{8}-[a-f0-9]{4}-/);
    }
  });
  // Release both groups, then exercise a real Phase 13 withdrawal at the privacy boundary.
  await db.query(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
    submission_hash,municipality_code,barangay_code,barangay_name)
    select gen_random_uuid(),farmer,'Rice',current_date,'Possible disease','Leaves have spots.','Under Investigation',
      draft,repeat('a',64),'1630400000',$1,'Ampayon' from cropwatch_private.fieldlens_trials`,[area]);
  await db.query(`update cropwatch_private.fieldlens_trials set reviewer=$1,reviewed=clock_timestamp(),
    outcome=case when arm='fixed' then 'missing' else 'mandatory' end,best='holes'`,[technician.id]);
  await as('service_role',null,async()=>{
    const snapshot=await get('/api/mobile');
    const {fixed,model}=snapshot.rice.data.groups[0];
    assert.equal(fixed.reviewedFarmers,5);
    assert.equal(model.reviewedFarmers,5);
    assert.equal(model.mandatory,5);
    assert.equal(model.missing,0);
    assert.equal((await get('/legacy')).rice.data.groups[0].model.reviewedFarmers,undefined);
    const member=participants[0];
    await db.query('select cw_fieldlens_study($1,$2,null,$3)',[member.id,member.session,{action:'withdraw'}]);
    for(const base of ['/api','/api/mobile']){
      const fresh=await get(base);
      assert.deepEqual(fresh.rice.data.groups,[]);
      assert.equal(fresh.pilot.data.revision,2);
      await get(base,researchPath+'/export','administrator',409);
    }
  });
  assert.equal((await db.query('select count(*)::int n from cropwatch_private.fieldlens_replay_runs')).rows[0].n,0);
  await db.query('delete from auth.sessions where id=$1',[admin.session]);
  await as('service_role',null,async()=>{
    await get('/api',researchPath,'administrator',403);
    await save('/api/mobile',{...plan,revision:2},403);
  });
});

test('Phase 17 keeps two reviews independent through the web and Android APIs and evaluates only complete examples',async t=>{
  const {db,identity,as}=await database(t);
  const {reviewRoot}=await import('../public/assets/fieldlens-question-review.js');
  const {observation}=await import('../public/assets/fieldlens-study.js');
  const {calibrate}=await import('../scripts/validate-fieldlens-study.js');
  const q=db.query.bind(db),users={};
  for(const [name,role] of Object.entries({office:'administrator',a:'technician',b:'technician',c:'technician',farmer:'farmer'}))
    users[name]={...await identity(role,'Person '+name),role};
  const query=(actor,ref,a)=>q('select cw_fieldlens_question_review($1,$2,$3,$4) as result',[actor.id,actor.session,ref,a]);
  const call=(actor,ref,a)=>as('service_role',null,async()=>(await query(actor,ref,a)).rows[0].result);
  const service={async rpc(name,{p_actor:id,p_session:session,p_ref,a}){
    assert.equal(name,'cw_fieldlens_question_review');
    try{return {data:await call({id,session},p_ref,a)}}catch(error){return {error}}
  }};
  const auth=(req,res,next)=>{
    const user=users[req.get('who')];
    if(!user)return res.sendStatus(401);
    req.actor=user;req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:user.session})).toString('base64url')+'.b'};
    next();
  };
  const app=express();
  app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off'])
    app.use(prefix,incidentRoutes({service},auth,()=>{},true,false,false,false,false,false,false,true,false,false,prefix!=='/off'));
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>server.close());
  async function request(who,id='',body=null,status=200,prefix='/api'){
    const r=await fetch('http://127.0.0.1:'+server.address().port+prefix+reviewRoot+(id?'/'+id:''),{
      method:body?'PUT':'GET',headers:{who,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const raw=await r.text();
    assert.equal(r.status,status,raw.slice(0,180));
    if(status===200){assert.match(r.headers.get('cache-control'),/no-store/);return JSON.parse(raw);}
  }
  const {a,b,c,office,farmer}=users;
  const payload={action:'approve',order:1,subject:302,lang:'en',note:'Brown spots on several rice leaves.',
    one:a.id,two:b.id,approved:true};
  await as('authenticated',office,async()=>{
    await assert.rejects(query(office,null,{action:'list'}),{code:'42501'});
    await assert.rejects(q('select * from cropwatch_private.question_examples'),{code:'42501'});
  });
  await assert.rejects(call(farmer,null,{action:'list'}),{code:'42501'});
  await request('unknown','',null,401);
  await request('farmer','',null,403);
  await request('office','',null,404,'/off');
  await request('a','',payload,403);
  for(const invalid of [{approved:false},{one:b.id},{two:farmer.id},{lang:'xx'},{subject:0},
    {note:'Call 0917 222 3333'},{note:'Leaf spots near Brgy. North'},{note:'Where on the leaf do you see the marks?'}])
    await request('office','',{...payload,...invalid},422);
  const {id}=await request('office','',{...payload,topic:'wilt',first:'other',actor:farmer.id});
  await request('office','',payload,409);
  await request('office','',{...payload,order:3},409);
  const example=async()=> (await q('select * from cropwatch_private.question_examples where id=$1',[id])).rows[0];
  const row=await example();
  assert.equal(row.topic,observation(null,payload.note,'en').topic);
  assert.equal(row.approved_by,office.id);
  assert.equal(row.label_a,null);
  assert.deepEqual(await request('a'),{items:[{id,lang:'en'}]});
  assert.deepEqual(await request('c'),{items:[]});
  await request('c',id,null,403);
  await request('b',id,{action:'resolve',choice:'spots'},403);
  const label={action:'label',choice:'spots'};
  await request('a',id,label);
  await request('a',id,label);
  await request('a',id,{...label,choice:'other'},409);
  assert.deepEqual(await request('a'),{items:[]});
  assert.deepEqual(await request('b',id,null,200,'/api/mobile'),{id,note:payload.note,lang:'en'});
  assert.equal((await request('office',id)).first,undefined);
  await request('office',id,{action:'resolve',choice:'spots'},409);
  await request('b',id,{...label,choice:'none'},200,'/api/mobile');
  assert.equal((await request('office')).summary.unresolved,1);
  assert.equal((await request('office',id)).second,'none');
  const rows=[{order:1,subject:302,lang:'en',detail:row.detail,topic:row.topic,first:'spots',second:'none',resolution:'spots'}];
  let last;
  for(let i=2;i<=30;i++){
    const topic=i%2?'holes':'spots';
    const args={...payload,order:i,subject:301+i,topic,detail:'medium',note:'An approved rice leaf observation '+i};
    last=(await call(office,null,args)).id;
    await call(a,last,{action:'label',choice:topic});
    await call(b,last,{action:'label',choice:topic});
    rows.push({order:i,subject:args.subject,lang:'en',detail:'medium',topic,first:topic,second:topic});
  }
  const waiting=(await request('office')).summary;
  assert.equal(waiting.paired,30);assert.equal(waiting.evaluation,null);
  await request('office',last,{action:'resolve',choice:'holes'},409);
  await request('office',id,{action:'resolve',choice:'spots'},200,'/api/mobile');
  await request('office',id,{action:'resolve',choice:'none'},409);
  const result=await request('office');
  assert.equal(result.summary.agreements,29);
  assert.equal(result.summary.evaluation.test,6);
  assert.deepEqual(result.summary.evaluation,calibrate(rows).evaluation);
  assert.doesNotMatch(JSON.stringify(result.items),/note|first|second|topic|subject|detail/);
  await request('office',id,{action:'erase',received:1,resolution:null},409);
  await request('office',id,{action:'erase',received:2,resolution:'spots'});
  assert.equal(await example(),undefined);
  assert.equal((await request('office')).summary.evaluation,null);
  await request('b',id,label,409);
  await q('delete from auth.sessions where id=$1',[a.session]);
  await request('a','',null,403);
});
test('Phase 26 ranks a complete, private, assignment-scoped snapshot before paging',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,tech,other,admin]=await Promise.all(
    ['farmer','technician','technician','administrator'].map((r,i)=>identity(r,'Priorities '+i)));
  const rpc=(actor,page=1,bucket='action',flags=[true,true,true,true])=>q(
    'select cw_fieldlens_priorities($1,$2,$3,$4,$5,$6,$7,$8) result',[actor.id,actor.session,bucket,page,...flags]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  for(const role of ['authenticated','anon'])await as(role,tech,()=>assert.rejects(rpc(tech),{code:'42501'}));
  for(const user of [farmer,admin,{...tech,session:other.session}])await assert.rejects(read(user),{code:'42501'});
  await assert.rejects(read(tech,0),{code:'22023'});
  const today="(now() at time zone 'Asia/Manila')::date";
  async function add(crop='Corn',state='confirmed',days=2){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private description','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'b'.repeat(64),area]);
    await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '5 days')",[id,tech.id,admin.id]);
    await q(`insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
      select incident_id,technician_id,assigned_at,${today}+$2::int,$3,1 from assignments where incident_id=$1`,[id,days,state]);
    return id;
  }
  const current=await add('Corn','requested');
  const recovery=async (revision,action,progress=null)=>q(`insert into cropwatch_private.recovery_events
    (incident_id,revision,actor_id,technician_id,assigned_at,action,task,due,message,progress)
    select incident_id,$2,$3,technician_id,assigned_at,$4,'photo',${today},'Private plan',$5
    from assignments where incident_id=$1`,[current,revision,progress?farmer.id:tech.id,action,progress]);
  async function exchange(ask,hours){
    const active='Under Investigation',waiting='Needs More Information';
    await q(`insert into case_actions(incident_id,actor_id,actor_role,action_key,payload_hash,action_type,
      visibility,message,status_before,status_after,created_at)
      values ($1,$2,$3,$4,$5,$6,'farmer','Private evidence',$7,$8,now()-make_interval(hours=>$9))`,
      [current,ask?tech.id:farmer.id,ask?'technician':'farmer',randomUUID(),'c'.repeat(64),ask?'request_info':'clarify',
        ask?active:waiting,ask?waiting:active,hours]);
  }
  await exchange(true,3); await exchange(false,2);
  await recovery(1,'share');await recovery(2,'update','worse');
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0rice\u00a0'])await add(crop);
  const waiting=await add('Corn','proposed');
  const late=await add('Corn','confirmed',-1),due=await add('Corn','confirmed',0);
  const done=await add('Corn','completed',-2);
  await add('Corn','cancelled');
  for(let i=0;i<17;i++)await add();
  const now=performance.now(),first=await read(tech);
  t.diagnostic('Snapshot ms '+Math.round(performance.now()-now)+', bytes '+Buffer.byteLength(JSON.stringify(first)));
  assert.deepEqual(first.counts,{action:21,waiting:1});
  assert.deepEqual(first.items.slice(0,4).map(x=>x.id),[current,done,late,due]);
  assert.equal(first.items[3].reasons[0].date,first.today);
  assert.equal(first.items.length,15);
  assert.equal(new Set([...first.items,...(await read(tech,2)).items].map(x=>x.id)).size,21);
  assert.equal((await read(tech,1,'waiting')).items[0].id,waiting);
  assert.doesNotMatch(JSON.stringify(first),new RegExp(['Private',farmer.id,tech.id,'farmer_id','crop','session'].join('|')));
  const reasons=async(flags,bucket='action')=>(await read(tech,1,bucket,flags)).items.find(x=>x.id===current)?.reasons.map(r=>r.code);
  assert.deepEqual(await reasons(),['worse','reply','reschedule']);
  assert.deepEqual(await reasons([false,false,false,true]),['reply']);
  await recovery(3,'finish');
  assert.deepEqual(await reasons(),['reply','reschedule']);
  await exchange(true,1);
  await q("update incidents set status='Needs More Information' where id=$1",[current]);
  assert.deepEqual(await reasons(),['reschedule','answerDue']);
  await q("update cropwatch_private.fieldlens_visits set state='cancelled' where incident_id=$1",[current]);
  assert.deepEqual(await reasons(undefined,'waiting'),['answerDue']);
  await q(`insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,
    observed_on,sign,extent,evidence,followup,notes,due_on)
    select incident_id,technician_id,assignment_time,visit_day,'spots','plant','consistent','monitor','Private note',${today}
    from cropwatch_private.fieldlens_visits where incident_id=$1`,[done]);
  assert.deepEqual((await read(tech)).items.find(x=>x.id===done).reasons.map(r=>r.code),['check']);
  await q("update cropwatch_private.fieldlens_investigations set outcome='Done',finished_at=now() where incident_id=$1",[done]);
  assert.equal((await read(tech)).items.some(x=>x.id===done),false);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id in ($2,$3)',[other.id,current,late]);
  assert.equal((await read(tech,1,'waiting')).counts.waiting,1);
  assert.deepEqual((await read(other)).counts,{action:0,waiting:0});
  await q("update assignments set technician_id=$1,assigned_at=now() where incident_id=$2",[tech.id,late]);
  assert.equal((await read(tech)).items.some(x=>x.id===late),false);
  await q("update incidents set status='Closed' where id=$1",[due]);
  assert.equal((await read(tech)).items.some(x=>x.id===due),false);
  const before=(await read(tech)).counts.action;
  // Cross the typical PostgREST row cap. The final inserted case is due first.
  await q(`with cases as (
    insert into incidents(farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
    select $1,'Corn',current_date,'Possible disease','For testing only','Assigned',gen_random_uuid(),
      repeat('b',64),'1630400000',$4,'Ampayon' from generate_series(1,1001) returning id
  ), owners as (
    insert into assignments(incident_id,technician_id,assigned_by)
      select id,$2,$3 from cases returning *
  ) insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
    select incident_id,technician_id,assigned_at,${today}+3,'confirmed',1 from owners`,[farmer.id,tech.id,admin.id,area]);
  const urgent=await add('Corn','confirmed',-2);
  const started=performance.now(),large=await read(tech);
  t.diagnostic('1000+ assignments ms '+Math.round(performance.now()-started)+', bytes '+Buffer.byteLength(JSON.stringify(large)));
  assert.equal(large.counts.action,before+1002);
  assert.equal(large.items[0].id,urgent);
  const lastPage=Math.ceil(large.counts.action/15);
  assert.equal((await read(tech,lastPage)).items.length,large.counts.action-15*(lastPage-1));
  await q("update profiles set active=false where id=$1",[farmer.id]);
  assert.deepEqual((await read(tech)).counts,{action:0,waiting:0});
  await q('delete from auth.sessions where id=$1',[tech.session]);
  await assert.rejects(read(tech),{code:'42501'});
});
test('Phase 27 compares completed Manila periods, pairs only the next exchange and suppresses both sides',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const admin=await identity('administrator','Trends office'),tech=await identity('technician','Trends tech');
  const rpc=(actor,days=30)=>q('select cw_fieldlens_trends($1,$2,$3) result',[actor.id,actor.session,days]);
  const read=(actor=admin,days)=>as('service_role',null,async()=>(await rpc(actor,days)).rows[0].result);
  for(const role of ['anon','authenticated'])await as(role,admin,()=>assert.rejects(rpc(admin),{code:'42501'}));
  await assert.rejects(read(tech),{code:'42501'});
  await assert.rejects(read({...admin,session:tech.session}),{code:'42501'});
  await assert.rejects(read(admin,29),{code:'22023'});
  const empty=await read();
  const stop=Date.parse(empty.through+'T00:00:00+08:00')+86400000;
  assert.equal(empty.reply,null);assert.equal(empty.follow,null);assert.equal(empty.repeat,null);
  assert.equal(empty.through,(await q("select ((now() at time zone 'Asia/Manila')::date-10)::text as d")).rows[0].d);
  const active='Under Investigation',waiting='Needs More Information';
  async function report(farmer,crop='Corn'){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'b'.repeat(64),area]);
    return async(type,hours,actor=type==='clarify'?farmer:tech)=>{
      const staff=type==='assessment'||type==='staff_message';
      await q(`insert into case_actions(incident_id,actor_id,actor_role,action_key,payload_hash,action_type,
        visibility,message,status_before,status_after,created_at)
        values ($1,$2,$3,$4,$5,$6,$7,'Private action',$8,$9,$10)`,
        [id,actor.id,actor===tech?'technician':'farmer',randomUUID(),'e'.repeat(64),type,staff?'staff':'farmer',
          type==='clarify'?waiting:active,type==='request_info'?waiting:active,new Date(stop+hours*3600000).toISOString()]);
    };
  }
  const farmers=[];
  for(let i=0;i<15;i++)farmers.push(await identity('farmer','Trends '+i));
  const duplicate=await report(farmers[0]);
  await duplicate('request_info',0);
  await duplicate('request_info',-60*24-1);
  for(const crop of ['Rice',' PALAY ','\u00a0Humay\u00a0']){
    const rice=await report(farmers[0],crop);
    await rice('request_info',-1);await rice('request_info',-32*24);
  }
  for(const start of [-60*24,-30*24]){
    for(const [i,farmer] of farmers.entries()){
      const event=await report(farmer);
      await event('request_info',start);
      await event('staff_message',start+1);
      const elapsed=i<5?24:i<10?168:169;
      await event('clarify',start+elapsed);
      await event('assessment',start+elapsed+(i<5?48:49));
    }
  }
  const result=await read();
  for(const period of ['previous','recent']){
    assert.deepEqual(result.reply[period],{n:10,total:15,median:96});
    assert.deepEqual(result.follow[period],{n:5,total:10});
    assert.deepEqual(result.repeat[period],{n:0,total:15});
  }
  assert.deepEqual(Object.keys(result).sort(),['days','follow','repeat','reply','through']);
  assert.doesNotMatch(JSON.stringify(result),new RegExp(['Private',tech.id,farmers[0].id].join('|')));
  assert.equal((await read(admin,365)).reply,null);
  // A single farmer making five requests cannot clear the privacy threshold.
  for(let i=0;i<5;i++)await duplicate('request_info',-200+i);
  const protectedPair=await read();
  assert.equal(protectedPair.repeat,null);
  assert.equal(protectedPair.reply.recent.total,20);
  await duplicate('clarify',-195);
  assert.equal((await read()).reply.recent.n,11);
  // A change on just one side can withhold a pair. Never leak the reply
  // count through the follow-up denominator after suppressing replies.
  await q("update case_actions set visibility='staff' where actor_id=any($1::uuid[]) and created_at>$2",
    [farmers.slice(0,7).map(f=>f.id),new Date(stop-30*86400000).toISOString()]);
  const small=await read();
  assert.equal(small.reply,null);assert.equal(small.follow,null);
  await q('delete from auth.sessions where id=$1',[admin.session]);
  await assert.rejects(read(),{code:'42501'});
});
test('Phase 28 keeps farmer actions private, current, study-safe and grouped before paging',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,tech,other,admin]=await Promise.all(
    ['farmer','technician','farmer','administrator'].map((r,i)=>identity(r,'Actions '+i)));
  const rpc=(actor,page=1,bucket='action',flags=[true,true])=>q(
    'select cw_fieldlens_farmer_actions($1,$2,$3,$4,$5,$6) result',[actor.id,actor.session,bucket,page,...flags]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  for(const role of ['authenticated','anon'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  for(const user of [tech,admin,{...farmer,session:other.session}])await assert.rejects(read(user),{code:'42501'});
  await assert.rejects(read(farmer,0),{code:'22023'});
  const today="(now() at time zone 'Asia/Manila')::date";
  async function add(crop='Corn',state='confirmed',days=2,owner=farmer){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private description','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,owner.id,crop,randomUUID(),'b'.repeat(64),area]);
    if(!state){
      await q("update incidents set status='Needs More Information' where id=$1",[id]);
      return id;
    }
    await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '5 days')",[id,tech.id,admin.id]);
    await q(`insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
      select incident_id,technician_id,assigned_at,${today}+$2::int,$3,1 from assignments where incident_id=$1`,[id,days,state]);
    return id;
  }
  const current=await add('Corn','requested');
  const recovery=async (revision,action,progress=null)=>q(`insert into cropwatch_private.recovery_events
    (incident_id,revision,actor_id,technician_id,assigned_at,action,task,due,message,progress)
    select incident_id,$2,$3,technician_id,assigned_at,$4,'photo',${today},'Private plan',$5
    from assignments where incident_id=$1`,[current,revision,progress?farmer.id:tech.id,action,progress]);
  const office=await add('Corn',null);
  const missed=await add('Corn','confirmed',-2);
  const proposal=await add('Corn','proposed',1);
  const confirmed=await add('Corn','confirmed',0);
  const foreign=await add('Corn','proposed',0,other);
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0'])await add(crop,null);
  await add('Rice','proposed');
  await add('Corn','cancelled');
  await add('Corn','completed');
  await recovery(1,'share');
  let first=await read(farmer);
  assert.deepEqual(first.counts,{action:4,waiting:1});
  assert.deepEqual(first.items.map(x=>x.id),[office,missed,current,proposal]);
  assert.deepEqual(first.items.map(x=>x.reasons.map(r=>r.code)),[['question'],['missed'],['photo','newDate'],['proposal']]);
  assert.equal(first.items[2].reasons[0].date,first.today);
  assert.equal(first.items[2].reasons[1].date,null);
  assert.deepEqual((await read(other)).items.map(x=>x.id),[foreign]);
  assert.doesNotMatch(JSON.stringify(first),new RegExp(['Private',farmer.id,tech.id,foreign,'farmer_id','session','arm'].join('|')));
  const waiting=()=>read(farmer,1,'waiting');
  assert.deepEqual((await waiting()).items.map(x=>x.id),[confirmed]);
  assert.deepEqual((await read(farmer,1,'action',[false,false])).items.map(x=>x.id),[office]);
  assert.deepEqual((await read(farmer,1,'action',[false,true])).items.map(x=>x.id),[office,current]);
  await recovery(2,'update','help');
  assert.deepEqual((await waiting()).items[1].reasons.map(r=>r.code).sort(),['newDate','submitted']);
  await recovery(3,'finish');
  assert.deepEqual((await waiting()).items[1].reasons.map(r=>r.code),['newDate']);
  await recovery(4,'share');
  await q('update assignments set assigned_at=now() where incident_id=$1',[current]);
  assert.deepEqual((await waiting()).counts,{action:3,waiting:1});
  await q("update incidents set status='Closed' where id=$1",[proposal]);
  await q("update incidents set status='Under Investigation' where id=$1",[office]);
  assert.deepEqual((await read(farmer)).items.map(x=>x.id),[missed]);
  for(let i=0;i<16;i++)await add('Corn','proposed',3);
  first=await read(farmer);
  assert.equal(first.items.length,15);
  assert.equal(first.items[0].id,missed);
  assert.equal(new Set([...first.items,...(await read(farmer,2)).items].map(x=>x.id)).size,17);
  assert.deepEqual(first.items,(await read(farmer)).items);
  await q('update profiles set active=false where id=$1',[tech.id]);
  assert.deepEqual((await read(farmer)).counts,{action:0,waiting:0});
  await q('update profiles set active=false where id=$1',[farmer.id]);
  await assert.rejects(read(farmer),{code:'42501'});
});
test('Phase 29 office desk isolates study data, ranks the full week and retires stale work',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,tech,other,admin]=await Promise.all(
    ['farmer','technician','farmer','administrator'].map((r,i)=>identity(r,'Desk '+i)));
  const rpc=(actor,page=1,bucket='action',flags=[true,true,true])=>q(
    'select cw_fieldlens_admin_desk($1,$2,$3,$4,$5,$6,$7) result',[actor.id,actor.session,bucket,page,...flags]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  for(const role of ['authenticated','anon'])await as(role,admin,()=>assert.rejects(rpc(admin),{code:'42501'}));
  for(const user of [tech,farmer,{...admin,session:other.session}])await assert.rejects(read(user),{code:'42501'});
  await assert.rejects(read(admin,0),{code:'22023'});
  const today="(now() at time zone 'Asia/Manila')::date";
  async function add(crop='Corn',state='confirmed',days=2,owner=farmer){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private description','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,owner.id,crop,randomUUID(),'b'.repeat(64),area]);
    if(!state){
      await q("update incidents set status='Submitted' where id=$1",[id]);
      return id;
    }
    await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '5 days')",[id,tech.id,admin.id]);
    await q(`insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
      select incident_id,technician_id,assigned_at,${today}+$2::int,$3,1 from assignments where incident_id=$1`,[id,days,state]);
    return id;
  }
  const current=await add('Corn','requested');
  const recovery=async (revision,action,progress=null)=>q(`insert into cropwatch_private.recovery_events
    (incident_id,revision,actor_id,technician_id,assigned_at,action,task,due,message,progress)
    select incident_id,$2,$3,technician_id,assigned_at,$4,'photo',${today},'Private plan',$5
    from assignments where incident_id=$1`,[current,revision,progress?farmer.id:tech.id,action,progress]);
  const intake=await add('Corn',null);
  const assign=await add('Corn',null);
  await q("update incidents set status='Under Review' where id=$1",[assign]);
  const missed=await add('Corn','confirmed',-2);
  const done=await add('Corn','completed',-1);
  const due=await add('Corn','proposed',0);
  const tomorrow=await add('Corn','confirmed',1);
  const week=await add('Corn','proposed',7,other);
  const outside=await add('Corn','confirmed',8);
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0']){
    await add(crop,null);
    await add(crop,'confirmed',0);
  }
  await add('Corn','cancelled');
  await add('Corn','completed',-6);
  await recovery(1,'share');
  let first=await read(admin);
  const codes=(snapshot,id)=>snapshot.items.find(x=>x.id===id)?.reasons.map(r=>r.code);
  assert.deepEqual(first.counts,{action:6,waiting:2});
  assert.deepEqual(codes(first,intake),['intake']);
  assert.deepEqual(codes(first,assign),['assign']);
  assert.deepEqual(codes(first,due),['proposal']);
  assert.deepEqual(codes(first,current),['updateDue','reschedule']);
  await recovery(2,'update','help');
  first=await read(admin);
  assert.deepEqual(first.items.slice(0,4).map(x=>x.id),[current,missed,done,due]);
  assert.deepEqual(codes(first,current),['help','reschedule']);
  assert.equal(first.items[0].reasons[1].date,null);
  assert.equal(first.items[3].reasons[0].date,first.today);
  assert.doesNotMatch(JSON.stringify(first),new RegExp(['Private',farmer.id,tech.id,outside,'farmer_id','crop','session','arm'].join('|')));
  const waiting=()=>read(admin,1,'waiting');
  assert.deepEqual((await waiting()).items.map(x=>x.id),[tomorrow,week]);
  const limited=await read(admin,1,'action',[false,false,false]);
  assert.deepEqual(limited.counts,{action:2,waiting:0});
  assert.deepEqual(codes(await read(admin,1,'action',[true,false,false]),current),['reschedule']);
  assert.deepEqual(codes(await read(admin,1,'action',[false,true,true]),current),['help']);
  await recovery(3,'finish');
  assert.deepEqual(codes(await read(admin),current),['reschedule']);
  const check=async(id,days,earlier=0)=>q(`insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,
    observed_on,sign,extent,evidence,followup,notes,due_on)
    select incident_id,technician_id,assignment_time,least(visit_day,${today})-$3::int,'spots','plant','consistent','monitor','Private note',${today}+$2::int
    from cropwatch_private.fieldlens_visits where incident_id=$1`,[id,days,earlier]);
  await check(done,3);
  assert.equal(codes(await read(admin),done),undefined);
  assert.deepEqual(codes(await waiting(),done),['check']);
  await check(missed,3);await check(missed,3,1);
  let mixed=(await read(admin)).items.find(x=>x.id===missed);
  assert.deepEqual(mixed.reasons.map(r=>r.code),['visit','check']);
  assert.equal(mixed.reasons[1].count,2);
  assert.equal(codes(await waiting(),missed),undefined);
  await q("update cropwatch_private.fieldlens_investigations set outcome='Done',finished_at=now() where incident_id=$1",[done]);
  assert.equal(codes(await waiting(),done),undefined);
  await recovery(4,'share');
  await q('update assignments set assigned_at=now() where incident_id in ($1,$2)',[current,missed]);
  first=await read(admin);
  for(const id of [current,missed])assert.equal(codes(first,id),undefined);
  await q("update incidents set status='Resolved' where id=$1",[due]);
  assert.equal(codes(await read(admin),due),undefined);
  await q('update profiles set active=false where id=$1',[other.id]);
  assert.equal(codes(await waiting(),week),undefined);
  await q('update profiles set active=false where id=$1',[tech.id]);
  assert.deepEqual(codes(await read(admin),tomorrow),['transfer']);
  assert.deepEqual((await waiting()).items,[]);
  await q('update profiles set active=true where id=$1',[tech.id]);
  for(let i=0;i<16;i++)await add('Corn','confirmed',3);
  const page1=await waiting(),page2=await read(admin,2,'waiting');
  assert.equal(page1.items.length,15);
  assert.equal(page1.items[0].id,tomorrow);
  assert.equal(new Set([...page1.items,...page2.items].map(x=>x.id)).size,17);
  assert.deepEqual(page1.items,(await waiting()).items);
  await q('update profiles set active=false where id=$1',[admin.id]);
  await assert.rejects(read(admin),{code:'42501'});
});
test('Phase 30 planner scopes every day, groups by case, excludes rice and follows the current assignment',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,tech,other,admin]=await Promise.all(
    ['farmer','technician','farmer','administrator'].map((r,i)=>identity(r,'Planner '+i)));
  const second=await identity('technician','Second tech');
  const roles=new Map([[farmer.id,'farmer'],[other.id,'farmer'],[tech.id,'technician'],[second.id,'technician'],[admin.id,'administrator']]);
  const rpc=(actor,day=0,page=1,flags=[true,true,true],role=roles.get(actor.id))=>q(
    'select cw_fieldlens_week($1,$2,$3,$4,$5,$6,$7,$8) result',[actor.id,actor.session,role,day,page,...flags]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  for(const role of ['authenticated','anon'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...farmer,session:other.session}),{code:'42501'});
  await assert.rejects(read(farmer,0,1,undefined,'administrator'),{code:'42501'});
  for(const day of [-2,7,null])await assert.rejects(read(tech,day),{code:'22023'});
  await assert.rejects(read(admin,0,0),{code:'22023'});
  const today="(now() at time zone 'Asia/Manila')::date";
  async function add(crop='Corn',state='confirmed',days=2,owner=farmer){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private description','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,owner.id,crop,randomUUID(),'b'.repeat(64),area]);
    await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '5 days')",[id,tech.id,admin.id]);
    await q(`insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
      select incident_id,technician_id,assigned_at,${today}+$2::int,$3,1 from assignments where incident_id=$1`,[id,days,state]);
    return id;
  }
  const current=await add('Corn','confirmed',0);
  const recovery=async (revision,action,progress=null)=>q(`insert into cropwatch_private.recovery_events
    (incident_id,revision,actor_id,technician_id,assigned_at,action,task,due,message,progress)
    select incident_id,$2,$3,technician_id,assigned_at,$4,'photo',${today},'Private plan',$5
    from assignments where incident_id=$1`,[current,revision,progress?farmer.id:tech.id,action,progress]);
  const past=await add('Corn','proposed',-1);
  const later=await add('Corn','proposed',6);
  const foreign=await add('Corn','confirmed',0,other);
  await add('Corn','confirmed',7);
  for(const state of ['requested','completed','cancelled'])await add('Corn',state,0);
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0'])await add(crop,'confirmed',0);
  await recovery(1,'share');
  async function check(offset,days){
    await q(`insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,
      observed_on,sign,extent,evidence,followup,notes,due_on)
      select incident_id,technician_id,assigned_at,${today}-$2::int,'spots','plant','consistent','monitor','Private note',${today}+$3::int
      from assignments where incident_id=$1`,[current,offset,days]);
  }
  await check(1,0);await check(2,0);await check(3,2);
  const counts=x=>x.days.map(d=>d.count);
  const reasons=(x,id)=>x.items.find(i=>i.id===id)?.reasons.map(r=>r.code);
  const mine=await read(farmer);
  assert.deepEqual(counts(mine),[1,1,0,0,0,0,0,1]);
  assert.equal(mine.days[0].date,null);
  assert.equal(mine.days[1].date,mine.today);
  assert.deepEqual(reasons(mine,current),['confirmed','photo']);
  assert.deepEqual(reasons(await read(farmer,-1),past),['missed']);
  assert.deepEqual(reasons(await read(farmer,6),later),['proposal']);
  assert.deepEqual(reasons(await read(tech,6),later),['confirm']);
  assert.deepEqual((await read(other)).items.map(x=>x.id),[foreign]);
  assert.doesNotMatch(JSON.stringify(mine),new RegExp(['Private',farmer.id,tech.id,foreign,'crop','session','check','arm'].join('|')));
  for(const actor of [admin,tech]){
    const now=await read(actor);
    assert.deepEqual(counts(now),[1,2,0,1,0,0,0,1]);
    assert.deepEqual(reasons(now,current),['check','updateDue','visit']);
    assert.equal(now.items.find(x=>x.id===current).reasons[0].count,2);
    assert.deepEqual(reasons(await read(actor,2),current),['check']);
    assert.deepEqual(reasons(await read(actor,0,1,[false,false,true]),current),['updateDue']);
  }
  assert.deepEqual(counts(await read(second)),Array(8).fill(0));
  await recovery(2,'update','help');
  assert.deepEqual(reasons(await read(farmer),current),['confirmed']);
  await q("update cropwatch_private.fieldlens_investigations set outcome='Done',finished_at=now() where incident_id=$1",[current]);
  assert.deepEqual(reasons(await read(tech),current),['visit']);
  await recovery(3,'share');
  await q("update assignments set assigned_at=now(),technician_id=$1 where incident_id=$2",[second.id,current]);
  for(const actor of [farmer,tech,second,admin])assert.equal(reasons(await read(actor),current),undefined);
  await q("update incidents set status='Closed' where id=$1",[past]);
  assert.equal((await read(admin,-1)).items.length,0);
  for(let i=0;i<16;i++)await add('Corn','confirmed',3);
  const first=await read(tech,3),last=await read(tech,3,2);
  assert.equal(counts(first)[4],16);
  assert.equal(first.items.length,15);
  assert.equal(new Set([...first.items,...last.items].map(x=>x.id)).size,16);
  assert.deepEqual(first.items,(await read(tech,3)).items);
  await q('update profiles set active=false where id=$1',[tech.id]);
  await assert.rejects(read(tech),{code:'42501'});
  assert.deepEqual(counts(await read(admin)),Array(8).fill(0));
});

test('Phase 31 compares only the right schedule and rejects stale or protected targets',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [owner,other,tech,second,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Visit guide '+i)));
  const add=async (farmer=owner,worker=tech,state='confirmed',offset=0,crop='Corn')=>{
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Assigned',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'a'.repeat(64),area]);
    await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '3 days')",[id,worker.id,admin.id]);
    if(state) await q(`insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
      select incident_id,technician_id,assigned_at,(now() at time zone 'Asia/Manila')::date+$2::int,$3,2 from assignments where incident_id=$1`,[id,offset,state]);
    return id;
  };
  const target=await add();
  const rpc=(actor,id=target)=>q('select cw_fieldlens_visit_guide($1,$2,$3) result',[actor.id,actor.session,id]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const denied=(...args)=>assert.rejects(read(...args),{code:'42501'});
  for(const role of ['anon','authenticated'])await as(role,owner,()=>assert.rejects(rpc(owner),{code:'42501'}));
  await denied(other);await denied(second);await denied({...owner,session:other.session});
  const fresh=await add(owner,tech,null);
  assert.equal((await read(tech,fresh)).revision,0);
  await denied(owner,fresh);await denied(admin,fresh);
  await add(other,tech,'proposed');
  await add(owner,second,'confirmed');
  await add(owner,tech,'confirmed',30);
  await add(owner,tech,'confirmed',31);
  await add(owner,tech,'confirmed',-1);
  for(const state of ['completed','cancelled','requested'])await add(owner,tech,state);
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0']){
    const id=await add(owner,tech,'confirmed',0,crop);
    for(const actor of [owner,tech,admin])await denied(actor,id);
  }
  const moved=await add();
  await q('update assignments set assigned_at=now() where incident_id=$1',[moved]);
  await denied(owner,moved);await denied(admin,moved);
  const closed=await add();
  await q("update incidents set status='Closed' where id=$1",[closed]);
  await denied(tech,closed);
  for(const actor of [owner,tech,admin]){
    const data=await read(actor);
    assert.equal(data.days.length,31);
    assert.equal(data.revision,2);
    assert.deepEqual(data.days[0],{date:data.today,confirmed:actor===owner?1:0,proposed:actor===owner?0:1});
    assert.equal(data.days[30].confirmed,1);
    assert.equal(data.days.reduce((sum,d)=>sum+d.confirmed+d.proposed,0),2);
    assert.deepEqual(Object.keys(data).sort(),['asOf','days','revision','role','today']);
    for(const privateValue of [target,owner.id,other.id,tech.id,'Private note'])assert.ok(!JSON.stringify(data).includes(privateValue));
  }
  await q('update profiles set active=false where id=$1',[second.id]);
  assert.equal((await read(owner)).days[0].confirmed,0);
  await q('update profiles set active=false where id=$1',[owner.id]);
  for(const actor of [owner,tech,admin])await denied(actor);
});

test('Phase 32 requires two participants and retires agreements with their confirmed dates',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [owner,other,tech,next,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Visit times '+i)));
  const add=async (farmer=owner,worker=tech,crop='Corn')=>{
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Assigned',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,worker.id,admin.id]);
    return id;
  };
  const id=await add();
  const tomorrow=(await q("select ((now() at time zone 'Asia/Manila')::date+1)::text as d")).rows[0].d;
  const date=(user,op,revision,day,ref=id)=>as('authenticated',user,()=>q('select cw_fieldlens_visits($1,$2)',[op,{id:ref,revision,day}]));
  const confirm=async(ref,farmer=owner,worker=tech)=>{
    await date(worker,'propose',0,tomorrow,ref);
    await date(farmer,'confirm',1,null,ref);
  };
  const rpc=(user,action='read',revision=null,slot=null,ref=id,visit=2)=>q(
    'select cw_fieldlens_visit_time($1,$2,$3,$4,$5,$6,$7) result',[user.id,user.session,ref,action,visit,revision,slot]);
  const call=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const denied=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const stale=(...args)=>assert.rejects(call(...args),{code:'CW409'});
  await date(tech,'propose',0,tomorrow);
  await denied(owner,'offer',0,8);
  await date(owner,'confirm',1);
  for(const role of ['anon','authenticated']){
    await as(role,owner,()=>assert.rejects(rpc(owner),{code:'42501'}));
    await as(role,owner,()=>assert.rejects(q('select * from cropwatch_private.fieldlens_visit_times'),{code:'42501'}));
    await as(role,owner,()=>assert.rejects(q('select * from cropwatch_private.scheduled_visit_times'),{code:'42501'}));
  }
  await denied(other);await denied(next);await denied({...owner,session:other.session});
  await denied(admin,'offer',0,8);
  await assert.rejects(call(tech,'offer',0,11),{code:'22023'});
  await assert.rejects(call(owner,'clear',0,10),{code:'22023'});
  await stale(owner,'offer',0,10,id,1);
  const first=await call(tech,'offer',0,8);
  assert.equal(first.changed,true);
  assert.equal(first.offeredBy,'technician');
  assert.equal((await call(tech,'offer',0,8)).changed,false);
  await stale(tech,'agree',1,8);
  await stale(owner,'agree',1,10);
  assert.equal((await call(owner,'offer',1,10)).offeredBy,'farmer');
  await stale(owner,'agree',2,10);
  await stale(tech,'agree',1,8);
  assert.equal((await call(tech,'agree',2,10)).state,'agreed');
  assert.equal((await call(tech,'agree',2,10)).changed,false);
  const view=await call(admin);
  assert.equal(view.slot,10);assert.equal(view.day,tomorrow);
  const list=(actor,ids)=>as('service_role',null,async()=>(await q(
    'select cw_fieldlens_visit_time_list($1,$2,$3) result',[actor.id,actor.session,ids])).rows[0].result);
  assert.deepEqual(await list(tech,[id]),[{id,slot:10,state:'agreed',day:tomorrow,offeredBy:null}]);
  assert.deepEqual(await list(other,[id]),[]);
  await assert.rejects(list(admin,Array(16).fill(id)),{code:'22023'});
  await assert.rejects(list({...admin,session:owner.session},[id]),{code:'42501'});
  assert.equal(view.offeredBy,null);
  for(const value of [id,tech.id,owner.id,'Private note'])assert.ok(!JSON.stringify(view).includes(value));
  const alerts=await q("select * from notifications where incident_id=$1 and event_key like 'visit-time:%'",[id]);
  assert.equal(alerts.rows.length,3);
  assert.equal((await q("select * from audit_events where action='fieldlens_visit_time'")).rows.length,3);
  await stale(owner,'offer',3,13);
  const otherCase=await add(other),sameFarmer=await add(owner,next);
  await confirm(otherCase,other);await confirm(sameFarmer,owner,next);
  await stale(tech,'offer',0,10,otherCase);
  await stale(owner,'offer',0,10,sameFarmer);
  await call(other,'offer',0,10,otherCase);
  await stale(tech,'agree',1,10,otherCase);
  await call(next,'offer',0,10,sameFarmer);
  await stale(owner,'agree',1,10,sameFarmer);
  assert.equal((await call(owner,'clear',3)).state,'cleared');
  assert.equal((await call(owner,'clear',3)).changed,false);
  assert.equal((await call(tech,'agree',1,10,otherCase)).state,'agreed');
  assert.equal((await call(owner,'agree',1,10,sameFarmer)).state,'agreed');
  await call(owner,'offer',4,13);
  await date(owner,'reschedule',2);await denied(owner);
  await date(tech,'cancel',3);await denied(admin);
  await date(tech,'propose',4,tomorrow);await date(owner,'confirm',5);
  assert.equal((await call(tech)).revision,0);
  await stale(tech,'agree',5,13);
  await call(tech,'offer',0,15,id,6);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[next.id,id]);
  for(const actor of [owner,tech,next,admin])await denied(actor);
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0']){
    const ref=await add(owner,tech,crop);await confirm(ref);
    for(const actor of [owner,tech,admin])await denied(actor,'read',null,null,ref);
  }
  const elapsed=await add();await confirm(elapsed);
  await q("update cropwatch_private.fieldlens_visits set visit_day=current_date-2 where incident_id=$1",[elapsed]);
  await stale(owner,'offer',0,8,elapsed);
  await q("update incidents set status='Closed' where id=$1",[sameFarmer]);
  await denied(owner,'read',null,null,sameFarmer);
  await q('update profiles set active=false where id=$1',[other.id]);
  await denied(tech,'read',null,null,otherCase);
  assert.deepEqual(await list(admin,[sameFarmer,id,otherCase]),[]);
});

test('Phase 33 limits updates to today’s confirmed visit, with independent participants and no study access',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [owner,other,tech,next,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Visit check-ins '+i)));
  const add=async (farmer=owner,worker=tech,crop='Corn')=>{
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Assigned',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,worker.id,admin.id]);
    return id;
  };
  const id=await add();
  const today=(await q("select ((now() at time zone 'Asia/Manila')::date)::text as d")).rows[0].d;
  const date=(user,op,revision,day,ref=id)=>as('authenticated',user,()=>q('select cw_fieldlens_visits($1,$2)',[op,{id:ref,revision,day}]));
  const confirm=async(ref,farmer=owner,worker=tech)=>{
    await date(worker,'propose',0,today,ref);
    await date(farmer,'confirm',1,null,ref);
  };
  const rpc=(actor,status='read',revision=null,visit=2,ids=[id])=>q(
    'select cw_fieldlens_visit_checkins($1,$2,$3,$4,$5,$6) result',[actor.id,actor.session,ids,status,visit,revision]);
  const call=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const denied=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const stale=(...args)=>assert.rejects(call(...args),{code:'CW409'});
  await date(tech,'propose',0,today);
  await denied(owner,'ready',0);
  await date(owner,'confirm',1);
  for(const role of ['anon','authenticated']){
    await as(role,owner,()=>assert.rejects(rpc(owner),{code:'42501'}));
    await as(role,owner,()=>assert.rejects(q('select * from cropwatch_private.fieldlens_visit_checkins'),{code:'42501'}));
  }
  await denied({...owner,session:other.session});
  await denied(admin,'ready',0);
  for(const user of [other,next]){
    assert.deepEqual((await call(user)).items,[]);
    await denied(user,'delayed',0);
  }
  for(const args of [[tech,'ready',0],[owner,'arrived',0],[owner,'ready',null],[tech,'on_way',-1],
    [owner,'read',null,2,Array(16).fill(id)],[owner,'ready',0,2,[id,id]]])
    await assert.rejects(call(...args),{code:'22023'});
  await stale(owner,'clear',0);await stale(owner,'ready',0,1);
  assert.equal((await call(owner,'ready',0)).changed,true);
  assert.equal((await call(owner,'ready',0)).changed,false);
  await stale(owner,'delayed',0);
  const result=await call(tech,'on_way',0);
  assert.equal(result.items[0].farmer.status,'ready');
  assert.equal(result.items[0].technician.revision,1);
  await call(tech,'arrived',1);await stale(tech,'on_way',0);
  const view=(await call(admin)).items[0];
  for(const value of [owner.id,tech.id,'Private note'])assert.ok(!JSON.stringify(view).includes(value));
  assert.equal(view.technician.status,'arrived');
  assert.equal(view.farmer.revision,1);
  await call(owner,'unavailable',1);
  await call(owner,'clear',2);
  assert.equal((await call(owner,'clear',2)).changed,false);
  await stale(owner,'clear',3);
  assert.equal((await q("select * from notifications where incident_id=$1 and event_key like 'visit-checkin:%'",[id])).rows.length,5);
  assert.equal((await q("select * from audit_events where action='fieldlens_visit_checkin'")).rows.length,5);
  await date(tech,'cancel',2);await denied(tech,'arrived',2);
  await date(tech,'propose',3,today);await date(owner,'confirm',4);
  assert.deepEqual((await call(admin)).items,[{id,day:today,visitRevision:5,technician:null,farmer:null}]);
  await stale(tech,'on_way',0,2);
  await call(tech,'delayed',0,5);
  const blocked=[];
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0']){
    const ref=await add(owner,tech,crop);await confirm(ref);blocked.push(ref);
    await denied(owner,'ready',0,2,[ref]);
  }
  for(const delta of [-1,1]){
    const ref=await add();await confirm(ref);blocked.push(ref);
    await q('update cropwatch_private.fieldlens_visits set visit_day=visit_day+$2::int where incident_id=$1',[ref,delta]);
    await stale(owner,'ready',0,2,[ref]);
  }
  await date(tech,'complete',5);await denied(owner,'ready',0,5);
  const moved=await add();await confirm(moved);
  await call(owner,'ready',0,2,[moved]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[next.id,moved]);
  await denied(next,'arrived',0,2,[moved]);
  for(const user of [admin,owner,tech,next])assert.deepEqual((await call(user,'read',null,2,[...blocked,id,moved])).items,[]);
});

test('Phase 34 isolates post-visit feedback and pages outstanding requests before slicing',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [owner,other,tech,next,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Visit feedback '+i)));
  const add=async (farmer=owner,worker=tech,crop='Corn')=>{
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Assigned',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,worker.id,admin.id]);
    return id;
  };
  const id=await add();
  const today=(await q("select ((now() at time zone 'Asia/Manila')::date)::text as d")).rows[0].d;
  const date=(user,op,revision,day,ref=id)=>as('authenticated',user,()=>q('select cw_fieldlens_visits($1,$2)',[op,{id:ref,revision,day}]));
  const confirm=async(ref,farmer=owner,worker=tech)=>{
    await date(worker,'propose',0,today,ref);
    await date(farmer,'confirm',1,null,ref);
  };
  const rpc=(actor,action='read',revision=null,visit=3,ids=[id],page=null)=>q(
    'select cw_fieldlens_visit_feedback($1,$2,$3,$4,$5,$6,$7) result',[actor.id,actor.session,ids,action,visit,revision,page]);
  const call=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const list=(actor,page=null,ids=[id])=>call(actor,'list',null,null,ids,page);
  const denied=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const stale=(...args)=>assert.rejects(call(...args),{code:'CW409'});
  const complete=async(ref,farmer=owner,worker=tech)=>{
    await confirm(ref,farmer,worker);await date(worker,'complete',2,null,ref);
  };
  await confirm(id);
  await denied(owner,'confirmed',0);
  await date(tech,'complete',2);
  for(const role of ['anon','authenticated']){
    await as(role,owner,()=>assert.rejects(rpc(owner),{code:'42501'}));
    for(const name of ['completed_visit_feedback','fieldlens_visit_feedback'])
      await as(role,owner,()=>assert.rejects(q('select * from cropwatch_private.'+name),{code:'42501'}));
  }
  for(const user of [other,next,{...owner,session:other.session}])await denied(user);
  await denied(owner,'acknowledge',0);await denied(tech,'confirmed',0);await denied(admin,'acknowledge',0);
  for(const args of [[owner,'bad',0],[owner,'confirmed',-1],[owner,'confirmed',null],
    [owner,'list',null,null,Array(16).fill(id)],[owner,'list',null,null,[],0],[owner,'confirmed',0,3,[id,id]]])
    await assert.rejects(call(...args),{code:'22023'});
  assert.equal((await call(admin)).revision,0);
  await stale(tech,'acknowledge',0);await stale(owner,'withdraw',0);await stale(owner,'confirmed',0,2);
  assert.equal((await call(owner,'confirmed',0)).changed,true);
  assert.equal((await call(owner,'confirmed',0)).changed,false);
  await stale(tech,'acknowledge',1);
  await call(owner,'follow_up',1);
  const first=(await call(admin));
  assert.equal(first.response,'follow_up');
  assert.equal(first.acknowledged,null);
  for(const value of [id,tech.id,owner.id,'Private note'])assert.ok(!JSON.stringify(first).includes(value));
  assert.deepEqual(await list(tech),{total:1,items:[{id,day:today,response:'follow_up',seen:false}]});
  assert.deepEqual(await list(other),{total:0,items:[]});
  assert.deepEqual(await list(next,1),{total:0,items:[]});
  await call(owner,'wrong_date',2);await stale(tech,'acknowledge',2);
  const ack=await call(tech,'acknowledge',3);
  assert.ok(ack.acknowledged);assert.equal(ack.response,'wrong_date');
  assert.equal((await call(tech,'acknowledge',3)).changed,false);
  await stale(tech,'acknowledge',4);
  await stale(owner,'wrong_date',3);
  assert.equal((await list(admin)).items[0].seen,true);
  assert.deepEqual(await list(admin,1),{total:0,items:[]});
  assert.equal((await call(owner,'not_visited',4)).acknowledged,null);
  assert.equal((await list(admin,1)).items[0].response,'not_visited');
  await call(owner,'withdraw',5);await stale(tech,'acknowledge',5);
  assert.deepEqual(await list(owner),{total:0,items:[]});
  assert.equal((await call(owner,'withdraw',5)).changed,false);
  const alerts=(await q("select * from notifications where incident_id=$1 and event_key like 'visit-feedback:%'",[id])).rows;
  assert.equal(alerts.length,6);
  assert.equal(alerts.filter(row=>row.recipient_id===owner.id).length,1);
  assert.doesNotMatch(JSON.stringify(alerts),/wrong_date|not_visited|follow_up/);
  assert.equal((await q("select * from audit_events where action='fieldlens_visit_feedback'")).rows.length,6);
  assert.deepEqual((await q('select state,revision from cropwatch_private.fieldlens_visits where incident_id=$1',[id])).rows,
    [{state:'completed',revision:3}]);
  for(const crop of ['Rice',' PALAY ','hUmAy','\u00a0Rice\u00a0']){
    const ref=await add(owner,tech,crop);await complete(ref);
    for(const actor of [owner,tech,admin])await denied(actor,'read',null,3,[ref]);
    await denied(owner,'follow_up',0,3,[ref]);
  }
  await call(owner,'follow_up',6);
  for(let i=0;i<15;i++){
    const ref=await add(other);await complete(ref,other);await call(other,'wrong_date',0,3,[ref]);
  }
  const a=await list(admin,1,[]),b=await list(tech,2,[]);
  assert.equal(a.total,16);assert.equal(a.items.length,15);assert.equal(a.items[0].id,id);
  assert.equal(b.total,16);assert.equal(b.items.length,1);
  assert.ok(a.items.every(row=>row.id!==b.items[0].id));
  assert.equal((await list(owner,1)).total,1);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[next.id,id]);
  for(const actor of [owner,tech,next,admin])await denied(actor);
  assert.equal((await list(admin,1)).total,15);
  await q("update incidents set status='Closed' where id=$1",[b.items[0].id]);
  assert.equal((await list(admin,1)).total,14);
  await q('update profiles set active=false where id=$1',[other.id]);
  assert.deepEqual(await list(admin,1),{total:0,items:[]});
});

test('Phase 35 orders scoped follow-ups, preserves feedback and requires farmer confirmation',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [owner,other,tech,next,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Visit resolution '+i)));
  const add=async (farmer=owner,worker=tech,crop='Corn')=>{
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Assigned',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,worker.id,admin.id]);
    return id;
  };
  const id=await add();
  const today=(await q("select ((now() at time zone 'Asia/Manila')::date)::text as d")).rows[0].d;
  const date=(user,op,revision,day,ref=id)=>as('authenticated',user,()=>q('select cw_fieldlens_visits($1,$2)',[op,{id:ref,revision,day}]));
  const confirm=async(ref,farmer=owner,worker=tech)=>{
    await date(worker,'propose',0,today,ref);
    await date(farmer,'confirm',1,null,ref);
  };
  const feedback=(user,action,revision,ref=id)=>as('service_role',null,()=>q(
    'select cw_fieldlens_visit_feedback($1,$2,$3,$4,3,$5,null)',[user.id,user.session,[ref],action,revision]));
  const rpc=(actor,action='read',revision=null,step=null,due=null,feedbackRevision=2,ids=[id],page=null,visit=3)=>q(
    'select cw_fieldlens_visit_resolution($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) result',
    [actor.id,actor.session,ids,action,visit,feedbackRevision,revision,step,due,page]);
  const call=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const list=(actor,page=null,ids=[id])=>call(actor,'list',null,null,null,null,ids,page);
  const denied=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const stale=(...args)=>assert.rejects(call(...args),{code:'CW409'});
  await confirm(id);
  await denied(owner);await date(tech,'complete',2);await denied(tech);
  await feedback(owner,'follow_up',0);await denied(admin);
  await feedback(tech,'acknowledge',1);
  for(const role of ['anon','authenticated']){
    await as(role,owner,()=>assert.rejects(rpc(owner),{code:'42501'}));
    for(const name of ['visit_resolution_cases','fieldlens_visit_resolution'])
      await as(role,owner,()=>assert.rejects(q('select * from cropwatch_private.'+name),{code:'42501'}));
  }
  for(const user of [other,next,{...owner,session:other.session}])await denied(user);
  await denied(tech,'resolve',0);await denied(owner,'plan',0,'contact',today);await denied(admin,'report',0);
  for(const args of [[owner,'bad'],[tech,'plan',0,'other',today],[tech,'plan',0,'review',null],
    [tech,'report',1,'contact',today],[owner,'list',null,null,null,null,Array(16).fill(id)]])
    await assert.rejects(call(...args),{code:'22023'});
  const start=await call(admin);assert.equal(start.stage,'open');assert.equal(start.revision,0);
  for(const value of [id,tech.id,owner.id,'Private note'])assert.ok(!JSON.stringify(start).includes(value));
  assert.equal((await list(admin)).total,1);assert.equal((await list(other)).total,0);
  await stale(tech,'report',0);await stale(owner,'resolve',0);await stale(tech,'plan',0,'contact',today,1);
  await stale(tech,'plan',0,'contact',today,2,[id],null,2);
  for(const delta of [-1,31]){
    const day=(await q("select ($1::date+$2::int)::text as d",[today,delta])).rows[0].d;
    await stale(tech,'plan',0,'contact',day);
  }
  const planned=await call(tech,'plan',0,'contact',today);
  assert.equal(planned.stage,'planned');assert.equal(planned.changed,true);
  assert.equal((await call(tech,'plan',0,'contact',today)).changed,false);
  await stale(tech,'plan',1,'contact',today);await stale(tech,'plan',0,'office',today);
  await call(tech,'plan',1,'office',today);
  await stale(tech,'report',1);await stale(owner,'resolve',2);
  assert.equal((await call(tech,'report',2)).stage,'reported');
  assert.equal((await call(tech,'report',2)).changed,false);
  assert.equal((await list(owner,1)).total,1);
  await stale(tech,'plan',3,'contact',today);
  assert.equal((await call(owner,'reopen',3)).stage,'reopened');
  await stale(tech,'report',4);
  await call(tech,'plan',4,'review',today);await call(tech,'report',5);
  assert.equal((await call(owner,'resolve',6)).stage,'resolved');
  assert.equal((await call(owner,'resolve',6)).changed,false);
  assert.equal((await list(admin,1)).total,0);assert.equal((await list(tech)).items[0].stage,'resolved');
  assert.equal((await call(owner,'reopen',7)).stage,'reopened');
  const alerts=(await q("select * from notifications where incident_id=$1 and event_key like 'visit-resolution:%'",[id])).rows;
  assert.equal(alerts.length,8);assert.equal(alerts.filter(row=>row.recipient_id===tech.id).length,3);
  assert.equal((await q("select * from audit_events where action='fieldlens_visit_resolution'")).rows.length,8);
  assert.deepEqual((await q('select state,revision from cropwatch_private.fieldlens_visits where incident_id=$1',[id])).rows,
    [{state:'completed',revision:3}]);
  await feedback(owner,'wrong_date',2);await denied(tech);await feedback(tech,'acknowledge',3);
  const fresh=await call(admin);assert.equal(fresh.revision,0);assert.equal(fresh.step,null);
  await stale(tech,'plan',0,'contact',today,2);
  await call(tech,'plan',0,'contact',today,4);
  await feedback(owner,'withdraw',4);await denied(tech);assert.equal((await list(admin)).total,0);
  await feedback(owner,'not_visited',5);await feedback(tech,'acknowledge',6);
  await call(tech,'plan',0,'review',today,7);
  await q('update cropwatch_private.fieldlens_visit_resolution set due=due-1 where incident_id=$1',[id]);
  for(const crop of ['Rice',' PALAY ','hUmAy']){
    await q('update incidents set crop=$1 where id=$2',[crop,id]);await denied(owner);
    assert.equal((await list(admin)).total,0);
  }
  await q("update incidents set crop='Corn' where id=$1",[id]);
  for(let i=0;i<15;i++){
    const ref=await add(other);await confirm(ref,other);await date(tech,'complete',2,null,ref);
    await feedback(other,'follow_up',0,ref);await feedback(tech,'acknowledge',1,ref);
  }
  const a=await list(admin,1,[]),b=await list(tech,2,[]);
  assert.equal(a.total,16);assert.equal(a.overdue,1);assert.equal(a.items.length,15);assert.equal(a.items[0].id,id);
  assert.equal(b.items.length,1);assert.ok(a.items.every(row=>row.id!==b.items[0].id));
  assert.equal((await list(owner,1)).total,1);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[next.id,id]);
  for(const actor of [owner,tech,next,admin])await denied(actor);
  assert.equal((await list(admin,1)).overdue,0);
  await q("update incidents set status='Closed' where id=$1",[b.items[0].id]);
  assert.equal((await list(admin,1)).total,14);
  await q('update profiles set active=false where id=$1',[other.id]);
  assert.equal((await list(admin,1)).total,0);
});

test('Phase 36 scopes and orders live post-visit tasks across roles, feedback revisions and pages',async t=>{
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [owner,other,tech,next,admin]=await Promise.all(
    ['farmer','farmer','technician','technician','administrator'].map((role,i)=>identity(role,'Visit resolution '+i)));
  const add=async (farmer=owner,worker=tech,crop='Corn')=>{
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private note','Assigned',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,farmer.id,crop,randomUUID(),'a'.repeat(64),area]);
    await q('insert into assignments(incident_id,technician_id,assigned_by) values ($1,$2,$3)',[id,worker.id,admin.id]);
    return id;
  };
  const rpc=(user,role,filter='all',page=1)=>q(
    'select cw_fieldlens_visit_tasks($1,$2,$3,$4,$5) result',[user.id,user.session,role,filter,page]);
  const list=(user,...args)=>as('service_role',null,async()=>(await rpc(user,...args)).rows[0].result);
  for(const role of ['authenticated','anon'])
    await as(role,owner,()=>assert.rejects(rpc(owner,'farmer'),{code:'42501'}));
  await assert.rejects(list(owner,'administrator'),{code:'42501'});
  await assert.rejects(list({...owner,session:other.session},'farmer'),{code:'42501'});
  for(const args of [['bad'],['all',0],[null],['technician',1000001]])
    await assert.rejects(list(admin,'administrator',...args),{code:'22023'});
  const insert=async(stage,delta=0,farmer=owner,crop='Corn')=>{
    const id=await add(farmer,tech,crop);
    await q(`insert into cropwatch_private.fieldlens_visits
      (incident_id,technician_id,assignment_time,visit_day,state,revision,updated_at)
      select incident_id,technician_id,assigned_at,(now() at time zone 'Asia/Manila')::date,'completed',3,now()
      from assignments where incident_id=$1`,[id]);
    await q(`insert into cropwatch_private.fieldlens_visit_feedback
      values($1,3,2,$2,now(),case when $3 then null else now() end)`,
      [id,['withdraw','confirmed'].includes(stage)?stage:'wrong_date',['pending','withdraw','confirmed'].includes(stage)]);
    if(['resolved','reopened','planned','reported'].includes(stage))
      await q(`insert into cropwatch_private.fieldlens_visit_resolution values($1,3,2,4,$2,'office',
        (now() at time zone 'Asia/Manila')::date+$3::int,now())`,[id,stage,delta]);
    return id;
  };
  for(const stage of ['withdraw','confirmed','resolved'])await insert(stage);
  for(const crop of ['Rice',' PALAY ','\u00a0huMaY '])await insert('pending',0,owner,crop);
  assert.equal((await list(admin,'administrator')).counts.all,0);
  const reported=await insert('reported',-2), late=await insert('planned',-1);
  await insert('open');await insert('pending');await insert('reopened',-3);
  await insert('planned',0);await insert('planned',4);
  const farmer=await list(owner,'farmer');
  assert.deepEqual(farmer.counts,{all:7,technician:6,farmer:1,overdue:1});
  assert.equal(farmer.items[0].id,reported);assert.equal(farmer.items[0].crop,'Corn');
  const staff=await list(tech,'technician');
  assert.deepEqual(staff.items.map(x=>x.stage),['planned','planned','reopened','pending','open','planned','reported']);
  assert.equal(staff.items[0].id,late);
  assert.equal(staff.items[2].due,null);
  for(const item of staff.items)assert.deepEqual(Object.keys(item).sort(),['day','due','id','ref','stage']);
  for(const value of [tech.id,owner.id,'wrong_date','office','Private note'])assert.ok(!JSON.stringify(farmer).includes(value));
  assert.equal((await list(next,'technician')).counts.all,0);
  assert.equal((await list(other,'farmer')).counts.all,0);
  for(let i=0;i<12;i++)await insert('pending',0,other);
  const a=await list(admin,'administrator','technician'),b=await list(tech,'technician','technician',2);
  assert.equal(a.items.length,15);assert.equal(b.items.length,3);
  assert.equal(a.counts.all,19);assert.equal(a.counts.technician,18);
  assert.equal(new Set([...a.items,...b.items].map(x=>x.id)).size,18);
  assert.deepEqual((await list(admin,'administrator','farmer')).items.map(x=>x.id),[reported]);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=revision+1 where incident_id=$1',[reported]);
  assert.equal((await list(owner,'farmer')).counts.farmer,0);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[next.id,late]);
  assert.equal((await list(admin,'administrator')).counts.overdue,0);
  assert.equal((await list(next,'technician')).counts.all,0);
  await q("update incidents set status='Closed' where id=$1",[reported]);
  assert.equal((await list(owner,'farmer')).counts.all,5);
  await q('update profiles set active=false where id=$1',[tech.id]);
  assert.equal((await list(admin,'administrator')).counts.all,0);
  await assert.rejects(list(tech,'technician'),{code:'42501'});
});

async function deadlineFixture(t){
  const {db,identity,as}=await database(t);
  const q=db.query.bind(db);
  const [farmer,tech,other,admin]=await Promise.all(
    ['farmer','technician','farmer','administrator'].map((r,i)=>identity(r,'Planner '+i)));
  const second=await identity('technician','Second tech');
  const today="(now() at time zone 'Asia/Manila')::date";
  async function add(crop='Corn',state='confirmed',days=2,owner=farmer){
    const id=randomUUID();
    await q(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
      submission_hash,municipality_code,barangay_code,barangay_name)
      values($1,$2,$3,current_date,'Possible disease','Private description','Under Investigation',$4,$5,'1630400000',$6,'Ampayon')`,
      [id,owner.id,crop,randomUUID(),'b'.repeat(64),area]);
    await q("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '5 days')",[id,tech.id,admin.id]);
    await q(`insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,visit_day,state,revision)
      select incident_id,technician_id,assigned_at,${today}+$2::int,$3,1 from assignments where incident_id=$1`,[id,days,state]);
    return id;
  }
  const current=await add('Corn','completed',-3);
  const recovery=async (revision,action,progress=null)=>q(`insert into cropwatch_private.recovery_events
    (incident_id,revision,actor_id,technician_id,assigned_at,action,task,due,message,progress)
    select incident_id,$2,$3,technician_id,assigned_at,$4,'photo',${today},'Private plan',$5
    from assignments where incident_id=$1`,[current,revision,progress?farmer.id:tech.id,action,progress]);
  async function check(offset,days){
    await q(`insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,
      observed_on,sign,extent,evidence,followup,notes,due_on)
      select incident_id,technician_id,assigned_at,${today}-$2::int,'spots','plant','consistent','monitor','Private note',${today}+$3::int
      from assignments where incident_id=$1`,[current,offset,days]);
  }
  const deadline=async (id,days=0,stage='planned')=>{
    await q("insert into cropwatch_private.fieldlens_visit_feedback values ($1,1,2,'wrong_date',now(),now())",[id]);
    await q(`insert into cropwatch_private.fieldlens_visit_resolution values ($1,1,2,1,$2,'office',${today}+$3::int,now())`,[id,stage,days]);
    return id;
  };
  return {q,as,farmer,tech,other,admin,second,today,add,current,check,recovery,deadline};
}

test('Phase 37 merges current deadlines with the weekly plan before paging and keeps legacy counts intact',async t=>{
  const {q,as,farmer,tech,other,admin,second,add,current,check,recovery,deadline,today}=await deadlineFixture(t);
  const roles=new Map([[farmer.id,'farmer'],[other.id,'farmer'],[tech.id,'technician'],[second.id,'technician'],[admin.id,'administrator']]);
  const rpc=(actor,day=0,page=1,flags=[false,true,true],role=roles.get(actor.id))=>q(
    'select cw_fieldlens_visit_deadlines($1,$2,$3,$4,$5,$6,$7,$8) result',[actor.id,actor.session,role,day,page,...flags]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  for(const role of ['authenticated','anon'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...farmer,session:other.session}),{code:'42501'});
  await assert.rejects(read(farmer,0,1,undefined,'administrator'),{code:'42501'});
  for(const day of [-2,7,null])await assert.rejects(read(tech,day),{code:'22023'});
  await assert.rejects(read(admin,0,0),{code:'22023'});

  await check(1,0);await check(2,0);await check(3,2);
  const counts=x=>x.days.map(d=>d.count);
  const reasons=(x,id)=>x.items.find(i=>i.id===id)?.reasons.map(r=>r.code);
  await recovery(1,'share');

  const only=(user,day=0,page=1)=>read(user,day,page,[true,true,true]);
  const legacy=user=>as('service_role',null,async()=>(await q(
    'select cw_fieldlens_week($1,$2,$3,0,1,true,true,true) result',[user.id,user.session,roles.get(user.id)])).rows[0].result);
  await assert.rejects(read(admin,0,1,[null,true,true]),{code:'22023'});
  const confirmed=await add('Corn','confirmed',0);
  await add('Tomato','proposed',2);
  for(const actor of [farmer,tech,admin]){
    const ordinary=await legacy(actor), now=await read(actor);
    assert.deepEqual(now.days,ordinary.days);assert.deepEqual(now.items,ordinary.items);
    assert.equal(now.role,roles.get(actor.id));assert.equal(now.onlyDeadlines,false);
  }
  await deadline(current);
  const oldest=await deadline(await add('Corn','completed',-4),-3);
  await deadline(await add('Corn','completed',-3),-1);
  await deadline(await add('Corn','completed',-1),6);
  await deadline(await add('Corn','completed',-1),7);
  for(const stage of ['reported','resolved','reopened'])
    await deadline(await add('Corn','completed',-2),-1,stage);
  for(const crop of ['Rice',' PALAY ','\u00a0huMaY '])await deadline(await add(crop,'completed',-1));
  assert.deepEqual(counts(await only(other)),Array(8).fill(0));
  assert.deepEqual(counts(await only(second)),Array(8).fill(0));
  for(const actor of [admin,farmer,tech]){
    const combined=await read(actor),filtered=await only(actor);
    assert.deepEqual(counts(combined),[2,2,0,actor===farmer?1:2,0,0,0,1]);
    assert.deepEqual(counts(filtered),[2,1,0,0,0,0,0,1]);
    assert.equal(filtered.onlyDeadlines,true);assert.deepEqual(reasons(filtered,current),['visitDeadline']);
    assert.deepEqual(reasons(combined,confirmed),[actor===farmer?'confirmed':'visit']);
    assert.deepEqual(reasons(combined,current),actor===farmer?['photo','visitDeadline']:['check','updateDue','visitDeadline']);
    assert.equal((await only(actor,-1)).items[0].id,oldest);
    assert.doesNotMatch(JSON.stringify(filtered),/Private|wrong_date|office|feedback|session|crop|farmer_id|technician_id/);
    assert.ok(!reasons(await legacy(actor),current).includes('visitDeadline'));
  }
  await q(`update cropwatch_private.fieldlens_visit_resolution set due=${today}+2 where incident_id=$1`,[current]);
  assert.equal((await only(farmer)).items.length,0);assert.equal((await only(tech,2)).items[0].id,current);
  assert.deepEqual(reasons(await read(tech,2),current),['check','visitDeadline']);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=3 where incident_id=$1',[current]);
  assert.equal((await only(admin,2)).items.length,0);
  for(let i=0;i<16;i++)await deadline(await add('Corn','completed',-1,other));
  const a=await only(tech),b=await only(tech,0,2);
  assert.equal(a.days[1].count,16);assert.equal(a.items.length,15);assert.equal(b.items.length,1);
  assert.ok(!a.items.some(x=>x.id===b.items[0].id));
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,oldest]);
  assert.equal((await only(admin,-1)).days[0].count,1);
  assert.equal((await only(second,-1)).items.length,0);
  await q("update incidents set status='Closed' where id=$1",[a.items[0].id]);
  assert.equal((await only(admin)).days[1].count,15);
  await q('update profiles set active=false where id=$1',[other.id]);
  assert.equal((await only(tech)).days[1].count,0);
});

test('Phase 38 compares permitted commitments without exposing other farmers or the rice study',async t=>{
  const {q,as,farmer,tech,other,admin,second,today,add,current,check,recovery,deadline}=await deadlineFixture(t);
  const rpc=(actor,id=current,checks=true,plans=true)=>q(
    'select cw_fieldlens_deadline_guide($1,$2,$3,$4,$5) result',[actor.id,actor.session,id,checks,plans]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const deny=(...args)=>assert.rejects(read(...args),{code:'42501'});
  await deny(tech);
  await deadline(current);
  for(const role of ['authenticated','anon'])await as(role,tech,()=>assert.rejects(rpc(tech),{code:'42501'}));
  for(const actor of [other,second,{...tech,session:farmer.session}])await deny(actor);
  await add('Corn','confirmed',0,other);
  const proposal=await add('Corn','proposed',0);
  await check(2,0);await recovery(1,'share');
  await deadline(await add('Corn','completed',-2,other));
  await deadline(await add('Tomato','completed',-3));
  await deadline(await add('Corn','completed',-3),0,'reported');
  await add('Tomato','proposed',30);
  for(const crop of ['Rice',' PALAY ','\u00a0huMaY ']){
    const rice=await deadline(await add(crop,'completed',-1));
    for(const actor of [tech,admin,farmer])await deny(actor,rice);
    await add(crop,'confirmed',0);
  }
  const guide=await read(tech),date=guide.today;
  assert.equal(guide.days.length,31);assert.equal(guide.days[30].proposed,1);
  assert.deepEqual(guide.days[0],{date,confirmed:1,proposed:1,checks:1,plans:1,followups:2});
  assert.deepEqual((await read(admin)).days,[guide.days[0]]);
  assert.deepEqual((await read(farmer)).days,[{date,confirmed:0,proposed:1,checks:0,plans:1,followups:1}]);
  assert.doesNotMatch(JSON.stringify(guide),/private|farmer|incident|wrong_date|office|session|ref"|notes/i);
  assert.deepEqual((await read(tech,current,false,false)).days[0],{...guide.days[0],checks:0,plans:0});
  await recovery(2,'update','better');
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,proposal]);
  assert.deepEqual((await read(tech)).days[0],{...guide.days[0],plans:0,proposed:0});
  await q(`update cropwatch_private.fieldlens_visit_resolution set due=${today}-1 where incident_id=$1`,[current]);
  assert.ok((await read(farmer)).days[0].date<date);
  await q("update cropwatch_private.fieldlens_visit_resolution set stage='reported' where incident_id=$1",[current]);
  for(const actor of [tech,admin,farmer])await deny(actor);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=3 where incident_id=$1',[current]);
  await deny(farmer);await deny(admin);
  assert.equal((await read(tech)).revision,0);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,current]);
  for(const actor of [tech,second,admin,farmer])await deny(actor);
});

test('Phase 39 binds requests to the current plan and atomically reschedules only on technician approval',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,current,deadline,add}=await deadlineFixture(t);
  const date=async n=>(await q(`select (${today}+$1::int)::text as day`,[n])).rows[0].day;
  const [now,tomorrow,later]=await Promise.all([date(0),date(1),date(30)]);
  const rpc=(actor,action='read',revision=0,day=null,plan=1,id=current,feedback=2,visit=1)=>q(
    'select cw_fieldlens_date_request($1,$2,$3,$4,$5,$6,$7,$8,$9) result',
    [actor.id,actor.session,id,action,visit,feedback,plan,revision,day]);
  const call=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const denied=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const stale=(...args)=>assert.rejects(call(...args),{code:'CW409'});
  const planner=day=>as('service_role',null,async()=>(await q(
    "select cw_fieldlens_visit_deadlines($1,$2,'farmer',$3,1,true,true,true) result",
    [farmer.id,farmer.session,day])).rows[0].result.items.length);
  const audit=async()=>(await q("select details from audit_events where action='fieldlens_date_request'")).rows;
  await denied(tech);await deadline(current);
  for(const role of ['anon','authenticated']){
    await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
    await as(role,farmer,()=>assert.rejects(q('select * from cropwatch_private.visit_date_requests'),{code:'42501'}));
  }
  for(const actor of [other,second,{...farmer,session:tech.session}])await denied(actor);
  for(const crop of [' Rice','PALAY ','\u00a0Humay']){
    const rice=await deadline(await add(crop,'completed',-1));
    for(const actor of [tech,farmer,admin])await denied(actor,'read',0,null,1,rice);
    await denied(farmer,'request',0,tomorrow,1,rice);
  }
  for(const actor of [tech,admin])await denied(actor,'request',0,tomorrow);
  for(const actor of [farmer,admin])await denied(actor,'accept',0);
  for(const d of [now,await date(-1),await date(31)])await stale(farmer,'request',0,d);
  await stale(farmer,'request',0,tomorrow,1,current,1);
  await stale(farmer,'request',0,tomorrow,1,current,2,2);
  await stale(tech,'accept');await stale(farmer,'withdraw');
  assert.equal((await call(admin)).dateRequest.state,'none');
  const pending=await call(farmer,'request',0,later);
  assert.equal(pending.changed,true);assert.equal(pending.dateRequest.date,later);assert.equal(pending.due,now);
  assert.equal((await call(farmer,'request',0,later)).changed,false);
  assert.equal((await audit()).length,1);
  assert.deepEqual((await call(admin)).dateRequest,pending.dateRequest);
  assert.equal((await call(farmer,'request',1,tomorrow)).dateRequest.revision,2);
  await stale(tech,'accept',1);
  assert.equal((await call(farmer,'withdraw',2)).dateRequest.date,null);
  await stale(tech,'accept',2);await stale(tech,'keep',3);
  await call(farmer,'request',3,tomorrow);
  const kept=await call(tech,'keep',4);assert.equal(kept.dateRequest.state,'kept');assert.equal(kept.due,now);
  await stale(tech,'accept',5);
  await call(farmer,'request',5,tomorrow);
  assert.equal(await planner(0),1);assert.equal(await planner(1),0);
  const accepted=await call(tech,'accept',6);
  assert.equal(accepted.due,tomorrow);assert.equal(accepted.revision,2);assert.equal(accepted.step,'office');
  assert.equal(accepted.dateRequest.state,'accepted');assert.equal((await call(tech,'accept',6)).changed,false);
  assert.equal(await planner(0),0);assert.equal(await planner(1),1);
  assert.equal((await audit()).length,7);assert.doesNotMatch(JSON.stringify(await audit()),/requested|pending|\d{4}-\d\d-\d\d/);
  await stale(farmer,'withdraw',6);
  await call(farmer,'request',7,later,2);
  await q(`update cropwatch_private.visit_date_requests set requested=${today}-1 where incident_id=$1`,[current]);
  await stale(tech,'accept',8,null,2);
  await q('update cropwatch_private.fieldlens_visit_resolution set revision=3 where incident_id=$1',[current]);
  assert.equal((await call(tech)).dateRequest.state,'none');await stale(tech,'accept',8,null,2);
  await q("update cropwatch_private.fieldlens_visit_resolution set stage='reported' where incident_id=$1",[current]);
  await denied(farmer);
  await q("update cropwatch_private.fieldlens_visit_resolution set stage='planned' where incident_id=$1",[current]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,current]);
  for(const actor of [tech,farmer,admin,second])await denied(actor);
});

test('Phase 40 counts only current date requests, pages before display and separates expired dates from overdue plans',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,current,deadline,add}=await deadlineFixture(t);
  const roles=new Map([[tech.id,'technician'],[second.id,'technician'],[farmer.id,'farmer'],[other.id,'farmer'],[admin.id,'administrator']]);
  const rpc=(actor,filter='pending',page=1,role=roles.get(actor.id))=>q(
    'select cw_fieldlens_date_inbox($1,$2,$3,$4,$5) result',[actor.id,actor.session,role,filter,page]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const create=async(offset,state='pending',due=2,owner=farmer,crop='Corn')=>{
    const id=await deadline(await add(crop,'completed',-3,owner),due);
    await q(`insert into cropwatch_private.visit_date_requests
      values($1,1,2,1,1,$2,case when $2='withdrawn' then null else ${today}+$3::int end,now())`,
      [id,state,offset]);
    return id;
  };
  for(const role of ['anon','authenticated'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...tech,session:farmer.session}),{code:'42501'});
  await assert.rejects(read(farmer,'pending',1,'administrator'),{code:'42501'});
  for(const args of [['unknown'],['pending',0],[null],['expired',1000001]])
    await assert.rejects(read(tech,...args),{code:'22023'});
  await deadline(current);
  const empty={pending:0,expired:0,decisions:0};
  assert.deepEqual((await read(tech)).counts,empty);
  const expired=await create(-2),overdue=await create(1,'pending',-1);
  await create(0);await create(1,'withdrawn');
  const kept=await create(3,'kept'),accepted=await create(4,'accepted',4);
  for(const crop of ['Rice',' PALAY ','\u00a0Humay'])await create(-3,'pending',1,farmer,crop);
  for(const actor of [tech,farmer,admin]){
    const list=await read(actor);
    assert.deepEqual(list.counts,{pending:3,expired:1,decisions:2});
    assert.equal(list.items[0].id,expired);assert.equal(list.items[1].id,overdue);
    assert.deepEqual((await read(actor,'expired')).items.map(x=>x.id),[expired]);
    assert.equal(list.items[1].crop,actor===farmer?'Corn':undefined);
    const decisions=await read(actor,'decisions');
    assert.deepEqual(decisions.items.map(x=>x.id),[accepted,kept]);
    assert.equal(decisions.items[0].requested,decisions.items[0].due);
    assert.doesNotMatch(JSON.stringify(list),/farmer_id|technician_id|session|wrong_date|office|Private|notes|feedback/i);
  }
  for(const actor of [other,second])assert.deepEqual((await read(actor)).counts,empty);
  for(let n=0;n<16;n++)await create(1,'pending',2,other);
  const page1=await read(tech),page2=await read(tech,'pending',2);
  assert.equal(page1.items.length,15);assert.equal(page2.items.length,4);
  assert.equal(new Set([...page1.items,...page2.items].map(x=>x.id)).size,19);
  assert.equal((await read(farmer)).counts.pending,3);
  assert.equal((await read(other)).counts.pending,16);
  await q('update profiles set active=false where id=$1',[other.id]);
  assert.equal((await read(admin)).counts.pending,3);
  await q('update cropwatch_private.fieldlens_visit_resolution set revision=2 where incident_id=$1',[overdue]);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=3 where incident_id=$1',[kept]);
  await q("update cropwatch_private.fieldlens_visit_resolution set stage='reported' where incident_id=$1",[accepted]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,expired]);
  assert.deepEqual((await read(admin)).counts,{pending:1,expired:0,decisions:0});
  assert.deepEqual((await read(second)).counts,empty);
  await q("update incidents set status='Closed' where id=$1",[(await read(tech)).items[0].id]);
  assert.deepEqual((await read(tech)).counts,empty);
});

test('Phase 41 compares only the farmer’s other active commitments on all 31 request dates',async t=>{
  const {q,as,farmer,tech,other,admin,second,today,add,current,check,recovery,deadline}=await deadlineFixture(t);
  const rpc=(actor,id=current,plans=true)=>q(
    'select cw_fieldlens_preferred_dates($1,$2,$3,$4) result',[actor.id,actor.session,id,plans]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const deny=(...args)=>assert.rejects(read(...args),{code:'42501'});
  await deny(farmer);
  await deadline(current);
  for(const role of ['authenticated','anon'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  for(const actor of [tech,admin,other,second,{...farmer,session:tech.session}])await deny(actor);
  await add('Corn','confirmed',0,other);
  const proposal=await add('Corn','proposed',0);
  await check(2,0);await recovery(1,'share');
  await deadline(await add('Corn','completed',-2,other));
  await deadline(await add('Tomato','completed',-3));
  await deadline(await add('Corn','completed',-3),0,'reported');
  await add('Tomato','confirmed',30);
  for(const crop of ['Rice',' PALAY ','\u00a0huMaY ']){
    await deny(farmer,await deadline(await add(crop,'completed',-1)));
    await add(crop,'confirmed',0);
  }
  const data=await read(farmer);
  assert.equal(data.days.length,31);assert.equal(data.days[30].confirmed,1);
  assert.equal(data.requestRevision,0);assert.equal(data.due,data.today);
  assert.deepEqual(data.days[0],{date:data.today,confirmed:0,proposed:1,checks:0,plans:1,followups:1});
  assert.doesNotMatch(JSON.stringify(data),/private|incident|wrong_date|office|session|ref"|notes|technician/i);
  assert.equal((await read(farmer,current,false)).days[0].plans,0);
  await q(`insert into cropwatch_private.visit_date_requests values($1,1,2,1,4,'pending',${today}+2,now())`,[current]);
  assert.equal((await read(farmer)).requestRevision,4);
  await q('update cropwatch_private.visit_date_requests set plan_revision=2 where incident_id=$1',[current]);
  assert.equal((await read(farmer)).requestRevision,0);
  await recovery(2,'update','better');
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,proposal]);
  assert.deepEqual((await read(farmer)).days[0],{...data.days[0],plans:0,proposed:0});
  await q("update cropwatch_private.fieldlens_visit_resolution set stage='reported' where incident_id=$1",[current]);
  await deny(farmer);
  await q("update cropwatch_private.fieldlens_visit_resolution set stage='planned' where incident_id=$1",[current]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,current]);
  await deny(farmer);
});

test('Phase 42 keeps the deadline and technician suggestion atomic, scoped, and bound to one revision',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,current,deadline,add}=await deadlineFixture(t);
  const date=async n=>(await q(`select (${today}+$1::int)::text as day`,[n])).rows[0].day;
  const [now,preferred,choice]=await Promise.all([date(0),date(1),date(30)]);
  const rpc=(actor,action='read',revision=0,day=null,id=current,plan=1)=>q(
    'select cw_fieldlens_date_alternative($1,$2,$3,$4,1,2,$5,$6,$7) result',
    [actor.id,actor.session,id,action,plan,revision,day]);
  const call=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const existing=(actor,action,revision,day=null)=>as('service_role',null,async()=>(await q(
    'select cw_fieldlens_date_request($1,$2,$3,$4,1,2,1,$5,$6) result',
    [actor.id,actor.session,current,action,revision,day])).rows[0].result);
  const count=async()=>(await q("select 1 from audit_events where action='fieldlens_date_request'")).rows.length;
  const deny=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const conflict=(...args)=>assert.rejects(call(tech,'suggest',...args),{code:'CW409'});
  await deny(farmer);await deadline(current);
  for(const role of ['anon','authenticated','service_role']){
    await as(role,null,()=>assert.rejects(q('select * from cropwatch_private.visit_date_alternatives'),{code:'42501'}));
    if(role!=='service_role')await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  }
  for(const crop of ['Rice',' PALAY ','\u00a0humay ']){
    const id=await deadline(await add(crop,'completed',-1));
    await deny(tech,'suggest',1,choice,id);await deny(farmer,'read',0,null,id);
  }
  await existing(farmer,'request',0,preferred);
  for(const actor of [other,second,{...tech,session:farmer.session}])await deny(actor);
  for(const actor of [farmer,admin,other,second])await deny(actor,'suggest',1,choice);
  for(const d of [now,preferred,await date(-1),await date(31)])await conflict(1,d);
  await conflict(0,choice);await conflict(1,choice,current,2);
  assert.equal((await call(farmer)).dateRequest.state,'pending');
  assert.equal(await count(),1);
  const decision=await call(tech,'suggest',1,choice);
  assert.equal(decision.changed,true);assert.equal(decision.alternative,choice);
  assert.equal(decision.dateRequest.state,'kept');assert.equal(decision.dateRequest.date,preferred);
  assert.equal(decision.due,now);assert.equal(decision.revision,1);
  assert.equal((await call(tech,'suggest',1,choice)).changed,false);
  await conflict(1,await date(2));assert.equal(await count(),2);
  for(const actor of [farmer,admin,tech])assert.equal((await call(actor)).alternative,choice);
  await existing(farmer,'request',2,choice);
  assert.equal((await call(farmer)).alternative,null);
  await existing(tech,'keep',3);
  assert.equal((await call(farmer)).alternative,null);
  await conflict(3,preferred);
  await existing(farmer,'request',4,preferred);
  await call(tech,'suggest',5,choice);
  await existing(farmer,'request',6,choice);
  assert.equal((await existing(tech,'accept',7)).due,choice);
  assert.equal((await call(admin)).alternative,null);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,current]);
  for(const actor of [tech,second,admin,farmer])await deny(actor);
});

test('Phase 43 lists only current suggestions with scoped counts, Manila dates and stable pages',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,deadline,add}=await deadlineFixture(t);
  const roles=new Map([[tech.id,'technician'],[second.id,'technician'],[farmer.id,'farmer'],[other.id,'farmer'],[admin.id,'administrator']]);
  const rpc=(actor,filter='available',page=1,role=roles.get(actor.id))=>q(
    'select cw_fieldlens_date_suggestions($1,$2,$3,$4,$5) result',[actor.id,actor.session,role,filter,page]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const create=async(offset,owner=farmer,crop='Corn',state='kept')=>{
    const id=await deadline(await add(crop,'completed',-3,owner),3);
    await q(`insert into cropwatch_private.visit_date_requests values($1,1,2,1,2,$2,${today}+4,now())`,[id,state]);
    if(offset!==null)await q(`insert into cropwatch_private.visit_date_alternatives values($1,1,2,1,2,${today}+$2::int)`,[id,offset]);
    return id;
  };
  for(const role of ['anon','authenticated'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...tech,session:farmer.session}),{code:'42501'});
  await assert.rejects(read(farmer,'available',1,'administrator'),{code:'42501'});
  for(const args of [['pending'],['available',0],[null],['today',1000001]])
    await assert.rejects(read(tech,...args),{code:'22023'});
  const empty={available:0,today:0,passed:0};
  await create(null);await create(3);await create(4);await create(1,farmer,'Corn','pending');
  for(const crop of ['Rice',' PALAY ','\u00a0Humay'])await create(1,farmer,crop);
  assert.deepEqual((await read(tech)).counts,empty);
  const later=await create(2),now=await create(0),next=await create(1),old=await create(-2),past=await create(-1);
  for(const actor of [tech,farmer,admin]){
    const list=await read(actor);
    assert.deepEqual(list.counts,{available:3,today:1,passed:2});
    assert.deepEqual(list.items.map(x=>x.id),[now,next,later]);
    assert.equal(list.items[0].suggested,list.today);
    assert.equal(list.items[0].crop,actor===farmer?'Corn':undefined);
    assert.deepEqual((await read(actor,'today')).items.map(x=>x.id),[now]);
    assert.deepEqual((await read(actor,'passed')).items.map(x=>x.id),[past,old]);
    assert.doesNotMatch(JSON.stringify(list),/farmer_id|technician_id|session|office|Private|notes|feedback/i);
  }
  for(const actor of [other,second])assert.deepEqual((await read(actor)).counts,empty);
  for(let i=0;i<16;i++)await create(2,other);
  const first=await read(tech),last=await read(tech,'available',2);
  assert.equal(first.items.length,15);assert.equal(last.items.length,4);
  assert.equal(new Set([...first.items,...last.items].map(x=>x.id)).size,19);
  assert.equal((await read(farmer)).counts.available,3);
  await q('update profiles set active=false where id=$1',[other.id]);
  await q('update cropwatch_private.visit_date_requests set revision=3 where incident_id=$1',[later]);
  await q('update cropwatch_private.fieldlens_visit_resolution set revision=2 where incident_id=$1',[now]);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=3 where incident_id=$1',[past]);
  await q("update assignments set technician_id=$1,assigned_at=now() where incident_id=$2",[second.id,next]);
  await q("update incidents set status='Closed' where id=$1",[old]);
  assert.deepEqual((await read(admin)).counts,empty);
  assert.deepEqual((await read(second)).counts,empty);
});

test('Phase 44 records one scoped farmer decline without moving the deadline or repeating notices',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,current,deadline,add}=await deadlineFixture(t);
  const date=async n=>(await q(`select (${today}+$1::int)::text as day`,[n])).rows[0].day;
  const [now,preferred,choice,expired]=await Promise.all([date(0),date(1),date(2),date(-2)]);
  const rpc=(actor,action='read',revision=null,day=null,id=current,plan=1,visit=1,feedback=2)=>q(
    'select cw_fieldlens_suggestion_reply($1,$2,$3,$4,$5,$6,$7,$8,$9) result',
    [actor.id,actor.session,id,action,visit,feedback,plan,revision,day]);
  const run=task=>as('service_role',null,async()=>(await task()).rows[0].result);
  const call=(...args)=>run(()=>rpc(...args));
  const change=(actor,action,rev,day=null)=>run(()=>q('select '+(action==='suggest'?'cw_fieldlens_date_alternative':
    'cw_fieldlens_date_request')+'($1,$2,$3,$4,1,2,1,$5,$6) result',[actor.id,actor.session,current,action,rev,day]));
  const inbox=()=>run(()=>q("select cw_fieldlens_date_suggestions($1,$2,'farmer','available',1) result",[farmer.id,farmer.session]));
  const deny=(...args)=>assert.rejects(call(...args),{code:'42501'});
  const stale=(...args)=>assert.rejects(call(farmer,'decline',...args),{code:'CW409'});
  await deadline(current);
  for(const role of ['anon','authenticated','service_role']){
    await as(role,null,()=>assert.rejects(q('select * from cropwatch_private.visit_suggestion_replies'),{code:'42501'}));
    if(role!=='service_role')await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  }
  for(const crop of ['Rice',' PALAY ','\u00a0humay ']){
    const id=await deadline(await add(crop,'completed',-1));
    await deny(farmer,'decline',2,choice,id);await deny(tech,'read',null,null,id);
  }
  await change(farmer,'request',0,preferred);await stale(1,choice);
  const offered=await change(tech,'suggest',1,choice);
  assert.equal((await inbox()).counts.available,1);
  for(const actor of [tech,admin,other,second,{...farmer,session:tech.session}])await deny(actor,'decline',2,choice);
  for(const args of [[1,choice],[2,preferred],[2,choice,current,2],[2,choice,current,1,2],[2,choice,current,1,1,3]])
    await stale(...args);
  for(const args of [['decline',0,choice],['decline',2,null],['withdraw',2,choice]])
    await assert.rejects(call(farmer,...args),{code:'22023'});
  const saved=await call(farmer,'decline',2,choice);
  assert.equal(saved.changed,true);assert.equal(saved.alternative,null);
  assert.equal(saved.due,now);assert.equal(saved.revision,1);
  assert.deepEqual(saved.dateRequest,{...offered.dateRequest,revision:3});
  assert.equal(saved.suggestionReply.date,choice);assert.ok(Date.parse(saved.suggestionReply.declinedAt));
  assert.deepEqual(await call(farmer,'decline',2,choice),{...saved,changed:false});
  await stale(2,preferred);await stale(3,choice);
  assert.equal((await inbox()).counts.available,0);
  assert.equal((await change(tech,'read',0)).dateRequest.state,'kept');
  for(const actor of [farmer,admin,tech])assert.deepEqual((await call(actor)).suggestionReply,saved.suggestionReply);
  const audits=(await q("select * from audit_events where action='fieldlens_suggestion_reply'")).rows;
  assert.equal(audits.length,1);assert.equal(audits[0].actor_id,farmer.id);
  const notices=(await q("select * from notifications where incident_id=$1 and event_key like 'visit-date:%'",[current])).rows;
  assert.equal(notices.length,3);assert.ok(notices.some(n=>n.event_key.endsWith(':3') && Object.values(n).includes(tech.id)));
  assert.doesNotMatch(JSON.stringify(audits[0].details),/declined_at|suggested|note|session/);
  await assert.rejects(change(farmer,'request',2,choice),{code:'CW409'});
  await change(farmer,'request',3,preferred);await stale(2,choice);
  assert.equal((await call(tech)).suggestionReply,null);
  await change(tech,'keep',4);await stale(5,choice);
  await change(farmer,'request',5,preferred);await change(tech,'suggest',6,choice);
  await q('update cropwatch_private.visit_date_alternatives set suggested=$1 where incident_id=$2',[expired,current]);
  await stale(2,choice);
  assert.equal((await call(farmer,'decline',7,expired)).suggestionReply.date,expired);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,current]);
  for(const actor of [tech,second,admin,farmer])await deny(actor);
});

test('Phase 45 lists only current replies by official deadline, enforcing scope before counting and paging',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,deadline,add}=await deadlineFixture(t);
  const roles=new Map([[tech.id,'technician'],[second.id,'technician'],[farmer.id,'farmer'],[other.id,'farmer'],[admin.id,'administrator']]);
  const rpc=(actor,filter='declined',page=1,role=roles.get(actor.id))=>q(
    'select cw_fieldlens_declined_dates($1,$2,$3,$4,$5) result',[actor.id,actor.session,role,filter,page]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const create=async(offset,owner=farmer,crop='Corn',state='kept',revision=3)=>{
    const id=await deadline(await add(crop,'completed',-3,owner),offset);
    await q(`insert into cropwatch_private.visit_date_requests values($1,1,2,1,3,$2,${today}+12,now())`,[id,state]);
    if(revision)await q(`insert into cropwatch_private.visit_suggestion_replies
      values($1,1,2,1,$2,${today}+15,now())`,[id,revision]);
    return id;
  };
  for(const role of ['anon','authenticated'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...tech,session:farmer.session}),{code:'42501'});
  await assert.rejects(read(farmer,'late',1,'administrator'),{code:'42501'});
  for(const args of [['available'],['declined',0],[null],['late',1000001]])
    await assert.rejects(read(tech,...args),{code:'22023'});
  const empty={declined:0,late:0,soon:0};
  for(const crop of ['Rice',' PALAY ','\u00a0Humay'])await create(1,farmer,crop);
  await create(0,farmer,'Corn','kept',2);await create(-1,farmer,'Corn','pending');
  await create(1,farmer,'Corn','kept',0);
  assert.deepEqual((await read(tech)).counts,empty);
  const later=await create(7),now=await create(0),last=await create(6),past=await create(-1);
  for(const actor of [tech,farmer,admin]){
    const list=await read(actor);
    assert.deepEqual(list.counts,{declined:4,late:1,soon:2});
    assert.deepEqual(list.items.map(x=>x.id),[past,now,last,later]);
    assert.equal(list.items[1].due,list.today);assert.ok(Date.parse(list.items[1].declinedAt));
    assert.equal(list.items[0].crop,actor===farmer?'Corn':undefined);
    assert.deepEqual((await read(actor,'late')).items.map(x=>x.id),[past]);
    assert.deepEqual((await read(actor,'soon')).items.map(x=>x.id),[now,last]);
    assert.doesNotMatch(JSON.stringify(list),/farmer_id|technician_id|session|office|Private|notes|feedback|revision/i);
  }
  for(const actor of [other,second])assert.deepEqual((await read(actor)).counts,empty);
  for(let i=0;i<16;i++)await create(2,other);
  const first=await read(tech),tail=await read(tech,'declined',2);
  assert.equal(first.items.length,15);assert.equal(tail.items.length,5);
  assert.equal(new Set([...first.items,...tail.items].map(x=>x.id)).size,20);
  assert.equal((await read(farmer)).counts.declined,4);
  await q('update profiles set active=false where id=$1',[other.id]);
  await q('update cropwatch_private.visit_date_requests set revision=4 where incident_id=$1',[later]);
  await q('update cropwatch_private.fieldlens_visit_resolution set revision=2 where incident_id=$1',[now]);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=3 where incident_id=$1',[past]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,last]);
  assert.deepEqual((await read(admin)).counts,empty);
  assert.deepEqual((await read(second)).counts,empty);
});

test('Phase 46 scopes pending replacements to the same active plan and most recent decline',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,deadline,add}=await deadlineFixture(t);
  const roles=new Map([[tech.id,'technician'],[second.id,'technician'],[farmer.id,'farmer'],[other.id,'farmer'],[admin.id,'administrator']]);
  const rpc=(actor,filter='replacements',page=1,id=null,role=roles.get(actor.id))=>q(
    'select cw_fieldlens_replacement_requests($1,$2,$3,$4,$5,$6) result',[actor.id,actor.session,role,filter,page,id]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const create=async(offset,owner=farmer,crop='Corn',state='pending',revision=3)=>{
    const id=await deadline(await add(crop,'completed',-3,owner),3);
    await q(`insert into cropwatch_private.visit_date_requests values($1,1,2,1,4,$2,${today}+$3::int,now())`,[id,state,offset]);
    if(revision)await q(`insert into cropwatch_private.visit_suggestion_replies
      values($1,1,2,1,$2,${today}+5,now()-interval '1 hour')`,[id,revision]);
    return id;
  };
  for(const role of ['anon','authenticated'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...tech,session:farmer.session}),{code:'42501'});
  await assert.rejects(read(farmer,'pending',1,null,'administrator'),{code:'42501'});
  for(const args of [['declined'],['replacements',0],['context'],['pending',1,farmer.id],[null],['expired',1000001]])
    await assert.rejects(read(tech,...args),{code:'22023'});
  for(const crop of ['Rice',' PALAY ','\u00a0Humay'])await create(1,farmer,crop);
  const unchanged=await create(1,farmer,'Corn','pending',4);
  await create(2,farmer,'Corn','pending',0);
  await create(2,farmer,'Corn','kept');
  const stale=await create(2);
  await q('update cropwatch_private.visit_suggestion_replies set feedback_revision=1 where incident_id=$1',[stale]);
  const expired=await create(-1),again=await create(5);
  for(const actor of [tech,farmer,admin]){
    const list=await read(actor);
    assert.deepEqual(list.counts,{pending:5,replacements:2,expired:1,decisions:1});
    assert.deepEqual(list.items.map(x=>x.id),[expired,again]);
    assert.equal(list.items[1].requested,list.items[1].previousDecline.date);
    assert.equal(list.items[0].crop,actor===farmer?'Corn':undefined);
    assert.deepEqual((await read(actor,'expired')).items.map(x=>x.id),[expired]);
    assert.equal((await read(actor,'decisions')).items[0].previousDecline,undefined);
    assert.equal((await read(actor,'pending')).items.filter(x=>x.previousDecline).length,2);
    assert.doesNotMatch(JSON.stringify(list),/farmer_id|technician_id|session|office|Private|notes|feedback|revision/i);
    assert.equal((await read(actor,'context',1,again)).items[0].requestRevision,4);
    assert.deepEqual((await read(actor,'context',1,unchanged)).items,[]);
  }
  for(const actor of [other,second])assert.deepEqual((await read(actor,'context',1,again)).items,[]);
  for(let i=0;i<16;i++)await create(2,other);
  const first=await read(tech),tail=await read(tech,'replacements',2);
  assert.equal(first.items.length,15);assert.equal(tail.items.length,3);
  assert.equal(new Set([...first.items,...tail.items].map(x=>x.id)).size,18);
  assert.equal((await read(farmer)).counts.replacements,2);
  await q('update profiles set active=false where id=$1',[other.id]);
  await q('update cropwatch_private.visit_date_requests set revision=5 where incident_id=$1',[again]);
  assert.equal((await read(tech,'context',1,again)).items[0].requestRevision,5);
  await q('update cropwatch_private.visit_date_requests set revision=6,state=\'withdrawn\',requested=null where incident_id=$1',[again]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,expired]);
  for(const actor of [admin,tech,second])assert.equal((await read(actor)).counts.replacements,0);
});

test('Phase 47 prioritizes eligible requests by Philippine date, current assignment and wait before paging',async t=>{
  const {q,as,farmer,tech,admin,other,second,today,deadline,add}=await deadlineFixture(t);
  const roles=new Map([[tech.id,'technician'],[second.id,'technician'],[farmer.id,'farmer'],[other.id,'farmer'],[admin.id,'administrator']]);
  const rpc=(actor,filter='urgent',page=1,role=roles.get(actor.id))=>q(
    'select cw_fieldlens_date_review($1,$2,$3,$4,$5) result',[actor.id,actor.session,role,filter,page]);
  const read=(...args)=>as('service_role',null,async()=>(await rpc(...args)).rows[0].result);
  const create=async(requested,due,owner=farmer,crop='Corn',state='pending',hours=1)=>{
    const id=await deadline(await add(crop,'completed',-3,owner),due);
    await q(`insert into cropwatch_private.visit_date_requests
      values($1,1,2,1,4,$2,${today}+$3::int,now()-$4::int*interval '1 hour')`,[id,state,requested,hours]);
    return id;
  };
  for(const role of ['anon','authenticated'])await as(role,farmer,()=>assert.rejects(rpc(farmer),{code:'42501'}));
  await assert.rejects(read({...tech,session:farmer.session}),{code:'42501'});
  await assert.rejects(read(farmer,'urgent',1,'administrator'),{code:'42501'});
  for(const args of [['declined'],['urgent',0],['context'],['today'],[null],['expired',1000001]])
    await assert.rejects(read(tech,...args),{code:'22023'});
  for(const crop of ['Rice',' PALAY ','\u00a0Humay'])await create(0,1,farmer,crop);
  const expired=await create(-1,-2);
  await create(5,4);
  await create(0,2,farmer,'Corn','kept');
  await create(1,1,farmer,'Corn','accepted');
  assert.deepEqual((await read(admin)).counts,{pending:2,urgent:0,expired:1,decisions:2,replacements:0});
  const first=await create(0,-1),later=await create(0,2);
  const waiting=await create(0,2,farmer,'Corn','pending',28);
  const late=await create(3,-2),due=await create(30,0);
  await q(`insert into cropwatch_private.visit_suggestion_replies
    values($1,1,2,1,3,${today}+4,now()-interval '2 hours')`,[first]);
  for(const actor of [tech,farmer,admin]){
    const list=await read(actor);
    assert.deepEqual(list.counts,{pending:7,urgent:5,expired:1,decisions:2,replacements:1});
    assert.deepEqual(list.items.map(x=>x.id),[first,waiting,later,late,due]);
    assert.equal(list.items[0].requested,list.today);assert.ok(list.items[0].previousDecline.date);
    assert.equal(list.items[0].crop,actor===farmer?'Corn':undefined);
    assert.deepEqual((await read(actor,'expired')).items.map(x=>x.id),[expired]);
    assert.deepEqual((await read(actor,'replacements')).items.map(x=>x.id),[first]);
    assert.equal((await read(actor,'decisions')).items.length,2);
    assert.doesNotMatch(JSON.stringify(list),/farmer_id|technician_id|session|office|Private|notes|feedback|revision/i);
    const old=await as('service_role',null,async()=>(await q(
      "select cw_fieldlens_replacement_requests($1,$2,$3,'pending',1,null) result",
      [actor.id,actor.session,roles.get(actor.id)])).rows[0].result);
    assert.deepEqual((await read(actor,'pending')).items,old.items);
  }
  for(const actor of [other,second])assert.deepEqual((await read(actor)).items,[]);
  for(let i=0;i<16;i++)await create(0,7,other);
  const head=await read(tech),tail=await read(tech,'urgent',2);
  assert.equal(head.items.length,15);assert.equal(tail.items.length,6);
  assert.equal(new Set([...head.items,...tail.items].map(x=>x.id)).size,21);
  assert.equal((await read(farmer)).counts.urgent,5);
  await q('update profiles set active=false where id=$1',[other.id]);
  await q("update cropwatch_private.visit_date_requests set revision=5,state='withdrawn',requested=null where incident_id=$1",[due]);
  await q("update cropwatch_private.visit_date_requests set revision=5,state='kept' where incident_id=$1",[late]);
  await q('update cropwatch_private.fieldlens_visit_resolution set revision=2 where incident_id=$1',[later]);
  await q('update cropwatch_private.fieldlens_visit_feedback set revision=3 where incident_id=$1',[waiting]);
  await q('update assignments set technician_id=$1,assigned_at=now() where incident_id=$2',[second.id,first]);
  for(const actor of [admin,tech,second,farmer])assert.equal((await read(actor)).counts.urgent,0);
});
