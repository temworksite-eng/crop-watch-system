import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { farmerViews, reviewInput } from '../src/fieldlens.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { defaultViews, signs } from '../public/assets/fieldlens-review.js';
import { reportedAnswer, suggestQuestion, withAnswer } from '../public/assets/fieldlens.js';

const farmer = randomUUID(), tech = randomUUID(), admin = randomUUID();
const incident = { id:randomUUID(), farmer_id:farmer, status:'Under Investigation', crop:'Rice' };
const photo = randomUUID(), media = randomUUID(), reply = randomUUID();
const action = { id:reply, actor_id:farmer, action_type:'clarify', visibility:'farmer' };
const attachment = { id:media, action_id:reply, uploaded_by:farmer, content_type:'image/webp' };
const expected = ['photos/'+photo, 'media/'+media];

test('a review highlights the original accepted question and answer without inventing missing text', () => {
  const description='Small brown spots on rice leaves.';
  for (const lang of ['en','fil','ceb']) {
    const question = suggestQuestion(description,lang);
    const answer = 'Farmer text <test>.';
    assert.deepEqual(reportedAnswer(withAnswer(description,question,answer)),{ question,answer });
    assert.equal(reportedAnswer(description+'\n'+question+' '),null);
  }
  assert.equal(reportedAnswer(description),null);
});

test('comparison defaults to a farmer reply, omits staff attachments and rejects invalid references', () => {
  const views = farmerViews(incident,[{ id:photo },{ id:randomUUID() }],[
    attachment, { ...attachment, uploaded_by:tech }, { ...attachment, content_type:'video/mp4' },
    { ...attachment, action_id:randomUUID() },
  ],[action]);
  assert.equal(views.length,3);
  assert.deepEqual(defaultViews(views),expected);
  assert.deepEqual(defaultViews([]),[]);
  assert.deepEqual(defaultViews(views.slice(-1)),['media/'+media]);
  for (const sign of Object.keys(signs)) assert.deepEqual(reviewInput({ sign, views:expected }),{ p_sign:sign, p_views:expected });
  for (const bad of [null, { sign:'toString', views:expected }, ...[[],{},[12],[expected[0],expected[0]],['../'+photo],
    ['media/bad'],[...expected,'media/'+randomUUID()]].map(views=>({ sign:'spots', views }))]) {
    assert.throws(()=>reviewInput(bad),{ status:422 });
  }
});

test('web and Android share case reviews, staff access, safe failure and fixed admin counts', async t => {
  const app = express();
  app.use(express.json());
  let saved = null, offline = false, writes = 0;
  const profiles = [{id:tech,full_name:'Field tech'},{id:farmer,full_name:'Test farmer'},{id:admin,full_name:'Office'}];
  const db = {
    from(table) {
      const rows = { cw_my_reports:[incident], fieldlens_reviews:saved ? [saved] : [], profiles, account_preferences:[{phone:'+639123456789'}],
        incident_photos:[{id:photo}], case_actions:[action], case_attachments:[attachment] }[table] || [];
      const query = {select:()=>query,eq:()=>query,order:()=>query,in:()=>query,
        maybeSingle:()=>offline && table==='fieldlens_reviews' ? { error:{code:'503'} } : { data:rows[0] || null }, data:rows};
      return query;
    },
    rpc(name,args) {
      if (name==='cw_case_assignment') return { data:[{technician_id:tech,assigned_by:admin}] };
      if (name==='cw_fieldlens_followups') {
        assert.deepEqual(args,{op:'case',a:{id:incident.id}});
        return offline ? {error:{code:'PGRST202'}} : {data:[{title:'Local notice',observation:'seen'}]};
      }
      if (name==='cw_profile_card') return { data:profiles.filter(person=>person.id===args.p_target) };
      if (name==='cw_record_fieldlens') {
        assert.deepEqual(args,{p_case:incident.id,p_sign:'spots',p_views:expected});
        writes++;
        saved={reviewer_id:tech,sign:args.p_sign,created_at:new Date().toISOString(),photo_id:photo,second_media_id:media};
        return {data:null};
      }
      if (name==='cw_case_analytics') return { data:{geography:[]} };
      if (name==='cw_fieldlens_summary') return offline ? {error:{code:'503'}} :
        {data:[{month:'2026-11',area:'1630400000',crop:'Rice',sign:'spots',total:5}]};
      return {data:[]};
    },
  };
  const session = (req,res,next) => {
    const role=req.headers['x-test-role'];
    req.actor={id:{farmer,technician:tech,administrator:admin}[role],role}; req.db=db; next();
  };
  for (const prefix of ['/api/mobile','/api','/off','/linked','/coach','/coach/mobile','/protected']) {
    const config=readConfig({ CROPWATCH_FIELDLENS_REVIEW:prefix==='/off'?'0':'1',
      CROPWATCH_FIELDLENS_PATTERNS:prefix==='/linked'?'1':'0',CROPWATCH_FIELDLENS_ADVISORIES:prefix==='/linked'?'1':'0',
      CROPWATCH_FIELDLENS_FOLLOWUPS:prefix==='/linked'?'1':'0',
      CROPWATCH_FIELDLENS_COACH:prefix.startsWith('/coach')||prefix==='/protected'?'1':'0',
      CROPWATCH_FIELDLENS_STUDY:prefix==='/protected'?'1':'0' });
    const clients={service:db};
    app.use(prefix,incidentRoutes(clients,session,()=>{},config.fieldLensReview,config.fieldLensFollowups,
      prefix==='/linked',prefix==='/linked',false,false,false,config.fieldLensStudy,false,false,false,config.fieldLensCoach),
      fieldRoutes(config,session,clients));
  }
  app.use((error,req,res,next)=>res.status(error.status || 500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(path,role='technician',body)=>fetch('http://127.0.0.1:'+server.address().port+path,{
    headers:{'x-test-role':role,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body) });
  const path='/incidents/'+incident.id, body={sign:'spots',views:expected};
  assert.equal((await call('/off'+path).then(r=>r.json())).fieldlens,undefined);
  assert.equal((await call('/off'+path+'/fieldlens','technician',body)).status,404);
  const before=await call('/api'+path).then(r=>r.json());
  assert.equal(before.fieldlens.advisories,undefined);
  assert.equal(before.fieldlens.coach,undefined);
  for(const prefix of ['/coach','/coach/mobile']){
    for(const role of ['farmer','administrator','technician']){
      const result=await call(prefix+path,role).then(r=>r.json());
      assert.equal(result.fieldlens.coach,role==='technician'?true:undefined);
    }
  }
  const protectedCase=await call('/protected'+path).then(r=>r.json());
  assert.equal(protectedCase.fieldlens.study,true);
  assert.equal(protectedCase.fieldlens.coach,undefined);
  assert.equal(before.fieldlens.visits,undefined);
  assert.equal(before.fieldlens.comparison,undefined);
  for (const role of ['farmer','technician']) assert.equal((await call('/linked'+path,role).then(r=>r.json())).fieldlens.comparison,true);
  assert.equal((await call('/linked'+path,'administrator').then(r=>r.json())).fieldlens.comparison,undefined);
  assert.equal((await call('/linked'+path,'farmer').then(r=>r.json())).fieldlens.visits,true);
  assert.deepEqual((await call('/linked'+path).then(r=>r.json())).fieldlens.advisories,[{title:'Local notice',observation:'seen'}]);
  assert.equal((await call('/linked'+path,'farmer').then(r=>r.json())).fieldlens.advisories,undefined);
  assert.deepEqual(defaultViews(before.fieldlens.views),expected);
  for (const role of ['farmer','administrator']) assert.equal((await call('/api'+path+'/fieldlens',role,body)).status,403);
  assert.equal((await call('/api/mobile'+path+'/fieldlens','technician',{...body,sign:'virus'})).status,422);
  const result=await call('/api/mobile'+path+'/fieldlens','technician',body);
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).review.views,expected);
  assert.equal(writes,1);
  assert.equal((await call('/api'+path,'administrator').then(r=>r.json())).fieldlens.review.reviewer,'Field tech');
  assert.deepEqual((await call('/api/mobile'+path,'farmer').then(r=>r.json())).fieldlens,{enabled:true});
  const analytics=role=>call('/api/mobile/analytics?days=30',role).then(r=>r.json());
  assert.equal((await analytics('technician')).fieldlens,undefined);
  assert.equal((await analytics('administrator')).fieldlens[0].total,5);
  offline=true;
  assert.equal((await call('/api'+path).then(r=>r.json())).fieldlens.unavailable,true);
  assert.deepEqual(await analytics('administrator'),{geography:[],fieldlens:null});
});

test('web and mobile follow-ups use active admin routes only, without affecting Phase 2, exports or staff reports', async t => {
  const app=express();
  app.use(express.json());
  const key='a'.repeat(32);
  const pattern={key,area:'1630400000',crop:'Rice',sign:'spots',earlier:'2026-10',recent:'2026-11',
    previous:5,current:10,flagged:true,revision:0,choice:null,cases:[]};
  let saving=0, reads=0, offline=false;
  const db={
    from(name) {
      assert.equal(name,'account_preferences');
      const query={select:()=>query,eq:()=>query,maybeSingle:()=>({data:{phone:'+639123456789'}})};
      return query;
    },
    rpc(name,args) {
      if (name==='cw_case_analytics') return {data:{counts:{},timing:{},groups:[],geography:[],days:args.p_days}};
      if (name==='cw_fieldlens_summary') return {data:[]};
      if (name==='cw_fieldlens_patterns') {
        reads++;
        return offline ? {error:{code:'503'}} : {data:[pattern]};
      }
      assert.equal(name,'cw_save_fieldlens_plan');
      saving++;
      if (args.p_revision===1) return {error:{code:'CW409',message:'The follow-up has changed. Refresh analytics.'}};
      assert.deepEqual(args,{p_key:key,p_choice:'visit',p_revision:0});
      return {data:{...pattern,choice:args.p_choice,revision:1}};
    },
  };
  const session=(req,res,next)=>{
    const role=req.headers['x-test-role'];
    req.actor={id:{farmer,technician:tech,administrator:admin}[role],role}; req.db=db; next();
  };
  for (const prefix of ['/api/mobile','/api','/off','/review']) {
    const config=readConfig({CROPWATCH_FIELDLENS_REVIEW:prefix==='/off'?'0':'1',CROPWATCH_FIELDLENS_PATTERNS:prefix==='/review'?'0':'1'});
    app.use(prefix,fieldRoutes(config,session,{service:db}));
  }
  app.use((error,req,res,next)=>res.status(error.status || 500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(path,role='administrator',body)=>fetch('http://127.0.0.1:'+server.address().port+path,{
    headers:{'x-test-role':role,'Content-Type':'application/json'},method:body?'PUT':'GET',body:JSON.stringify(body)});
  const save='/analytics/fieldlens/'+key, body={choice:'visit',revision:0};
  for (const base of ['/off','/review']) {
    assert.equal((await call(base+save,'administrator',body)).status,404);
    const summary=await call(base+'/analytics').then(r=>r.json());
    assert.equal(summary.fieldlensPatterns,undefined);
    assert.deepEqual(summary.fieldlens,base==='/off'?undefined:[]);
  }
  for (const base of ['/api','/api/mobile']) {
    const initial=reads;
    for (const role of ['farmer','technician']) assert.equal((await call(base+save,role,body)).status,403);
    assert.equal((await call(base+'/analytics','farmer')).status,403);
    assert.equal((await call(base+'/analytics','technician').then(r=>r.json())).fieldlensPatterns,undefined);
    const csv=await call(base+'/analytics/export');
    assert.equal(csv.status,200);
    assert.ok(!(await csv.text()).includes(key));
    assert.equal(reads,initial);
    const response=await call(base+'/analytics?days=30');
    assert.equal(response.headers.get('cache-control'),'no-store');
    const group=(await response.json()).fieldlensPatterns[0];
    assert.equal(group.key,key);
    assert.notEqual(group.area,pattern.area);
    assert.equal(group.areaCode,pattern.area);
    for (const bad of [{}, {choice:'__proto__',revision:0}, {...body,revision:-1},{...body,revision:'0'},{...body,revision:2147483648}]) {
      assert.equal((await call(base+save,'administrator',bad)).status,422);
    }
    assert.equal((await call(base+save+'f','administrator',body)).status,422);
    const saved=await call(base+save,'administrator',{...body,area:'forged',cases:['bad']});
    assert.equal(saved.status,200);
    assert.deepEqual((await saved.json()).pattern,{...group,choice:'visit',revision:1});
    assert.equal((await call(base+save,'administrator',{...body,revision:1})).status,409);
  }
  assert.equal(saving,4);
  offline=true;
  const result=await call('/api/analytics').then(r=>r.json());
  assert.equal(result.fieldlensPatterns,null);
  assert.deepEqual(result.fieldlens,[]);
});
