import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { feedbackController } from '../public/assets/fieldlens-visit-feedback.js';
import { dateRequestBody, dateRequestCopy, dateRequestModel } from '../public/assets/fieldlens-date-request.js';

const visit={active:true,state:'completed',today:'2027-01-01',day:'2026-12-31',revision:3};
const stamp='2027-01-01T11:30:00Z';
const feedback={day:visit.day,visitRevision:3,response:'wrong_date',revision:2,submitted:stamp,
  acknowledged:stamp,resolutionEnabled:true};
const sample={day:visit.day,visitRevision:3,feedbackRevision:2,revision:2,stage:'planned',deadlineGuide:true,
  step:'review',due:'2027-01-02',updated:stamp,today:visit.today};

const pending={state:'pending',date:'2027-01-03',revision:1,updated:stamp};
const initial={state:'none',date:null,revision:0,updated:null};

test('Phase 39 offers only applicable choices and never treats a preference as the plan',()=>{
  const model=(role,request=pending,extra={})=>dateRequestModel({...sample,dateRequest:request,...extra},role);
  assert.equal(model('technician',initial),null);
  assert.equal(model('farmer',pending,{deadlineGuide:false}),null);
  assert.equal(model('farmer',pending,{stage:'reported'}),null);
  for(const bad of [{state:'none'},{date:sample.due},{date:'2027-02-29'},{date:null},{updated:'x'},{revision:0}])
    assert.equal(model('farmer',{...pending,...bad}),null);
  const item=model('farmer');
  assert.equal(item.choices.length,29);assert.equal(item.choices.at(-1),'2027-01-31');
  assert.equal(model('technician',{...pending,date:visit.day}).accept,false);
  for(const role of ['farmer','technician','administrator']){
    const plan={...sample,dateRequest:model(role)};
    for(const action of ['request','accept','keep','withdraw']){
      const valid=role==='farmer'?['request','withdraw'].includes(action):role==='technician' && ['accept','keep'].includes(action);
      const body=dateRequestBody(plan,action,action==='request'?visit.today:'');
      assert.equal(!!body,valid);
      if(valid)assert.equal(body.requestRevision,1);
    }
    for(const d of [sample.due,pending.date,visit.day,'2027-02-01'])
      assert.equal(dateRequestBody(plan,'request',d),null);
  }
  for(const lang of ['en','ceb','fil']) {
    const c=dateRequestCopy(lang);assert.ok(c.accept && c.keep && c.withdraw && c.replace && c.request);
  }
});

test('Phase 39 requires a fresh confirmation and prevents mixed feedback actions or duplicate writes',async()=>{
  let state,lock,dateRequest=initial;
  const writes=[];
  const create=role=>feedbackController(visit,role,async(signal,body,kind)=>{
    if(kind==='feedback')return feedback;
    if(body){
      assert.equal(kind,'resolution/date-request');writes.push(body);
      if(body.action==='accept') throw Object.assign(new Error(),{status:409});
      dateRequest=pending;
    }
    return {...sample,dateRequest};
  },next=>{state=next;},value=>{lock=value;});
  const farmer=create('farmer');await farmer.refresh();
  assert.equal(farmer.prepareDateRequest('request'),null);
  farmer.selectPreferred(pending.date);farmer.choose('confirmed');assert.ok(!state.picked);
  assert.equal(farmer.prepare('withdraw'),null);
  const stale=farmer.prepareDateRequest('request');
  farmer.selectPreferred(visit.today);await stale();assert.equal(writes.length,0);
  farmer.selectPreferred(pending.date);
  const save=farmer.prepareDateRequest('request'),work=save();assert.ok(lock);await save();await work;
  assert.equal(writes.length,1);assert.equal(lock,false);assert.equal(state.followup.due,sample.due);
  assert.ok(farmer.prepareDateRequest('withdraw'));farmer.dispose();
  const tech=create('technician');await tech.refresh();tech.selectStep('contact');
  assert.equal(tech.prepareDateRequest('accept'),null);tech.selectStep('contact');
  const accept=tech.prepareDateRequest('accept');await tech.refresh();await accept();assert.equal(writes.length,1);
  await tech.prepareDateRequest('accept')();assert.equal(state.notice,'conflict');assert.equal(lock,false);
  assert.equal(writes.length,2);tech.dispose();
});

test('Phase 39 protects reads and writes, limits alerts and isolates optional read failures on both API roots',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS',
    'WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST'].map(key=>['CROPWATCH_FIELDLENS_'+key,'1']));
  assert.equal(readConfig(flags).fieldLensDateRequest,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensDateRequest,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let error,alerts,params,changed,revision;
  const service={async rpc(name,args){
    if(name==='cw_fieldlens_visit_resolution')return {data:sample};
    assert.equal(name,'cw_fieldlens_date_request');params=args;
    if(error)return {error:{code:error,message:'private'}};
    return {data:{...sample,revision,changed,dateRequest:{...pending,note:'private'},actor}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id:actor};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    const prefs={select:()=>prefs,eq:()=>prefs,maybeSingle:()=>({data:{phone:req.get('phone')}})};
    req.db={from:()=>prefs};next();
  }
  for(const root of ['/api/mobile','/api','/off']){
    const router=express.Router();
    registerVisits(router,auth,(req,res,next)=>next(),()=>alerts++,null,null,null,null,service,{
      roles:['technician','farmer','administrator'],dateRequests:root!=='/off',
    });
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const body={action:'request',date:pending.date,requestRevision:0,visitRevision:3,feedbackRevision:2,revision:2};
  for(const root of ['/api','/api/mobile','/off']){
    error=null;alerts=0;revision=2;changed=false;
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit/resolution';
    const call=(data,role='farmer',path='/date-request',phone='09123456789')=>fetch(url+path,{
      method:data?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:JSON.stringify(data)});
    if(root==='/off'){
      for(const data of [undefined,body])assert.equal((await call(data)).status,404);
      assert.deepEqual(await (await call(undefined,'farmer','')).json(),sample);continue;
    }
    for(const data of [undefined,body]){
      assert.equal((await call(data,'')).status,401);
      assert.equal((await call(data,'farmer','/date-request?actor=x')).status,422);
      const r=await call(data);assert.equal(r.status,200);
      assert.match(r.headers.get('cache-control'),/no-store/);assert.deepEqual(await r.json(),{...sample,dateRequest:pending});
    }
    assert.deepEqual(params,{p_actor:actor,p_session:session,p_case:id,p_action:'request',p_date:pending.date,
      p_revision:0,p_visit:3,p_feedback:2,p_plan:2});
    assert.equal((await call(body,'farmer','/date-request','')).status,422);
    for(const bad of [{date:'2027-02-29'},{actor},{requestRevision:-1},{revision:0},{action:'withdraw'}])
      assert.equal((await call({...body,...bad})).status,422);
    for(const role of ['administrator','technician'])assert.equal((await call(body,role)).status,403);
    assert.equal(alerts,0);changed=true;await call(body);assert.equal(alerts,1);
    revision=3;assert.equal((await (await call(undefined,'farmer','')).json()).dateRequestUnavailable,true);
    for(const [code,status] of [['42501',403],['CW409',409],['XX000',503]]){
      error=code;const r=await call(body);assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/private/);
    }
    const fallback=await (await call(undefined,'farmer','')).json();
    assert.deepEqual(fallback,{...sample,dateRequestUnavailable:true});assert.equal(alerts,1);
  }
});
