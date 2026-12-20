import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits, addVisitTimes } from '../src/routes/fieldlens-visits.js';
import { priorityCopy, weekModel } from '../public/assets/fieldlens-priorities.js';
import { canTime, timeCopy, timeModel, timeRequest } from '../public/assets/fieldlens-visit-time.js';

const visit={active:true,state:'confirmed',today:'2026-12-31',day:'2027-01-01',revision:3};
const sample={day:visit.day,visitRevision:3,revision:1,asOf:'2026-12-31T15:59:00Z',
  state:'offered',slot:8,offeredBy:'farmer'};

test('Phase 32 annotates only matching visit dates and leaves the planner usable during an outage',async()=>{
  const session=randomUUID(),id=randomUUID();
  const req={actor:{id:randomUUID()},authSession:{token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'}};
  const items=[{id,ref:'CW-1',reasons:[{code:'confirmed',date:visit.day,count:1},{code:'photo',date:visit.day,count:1}]}];
  const service={rpc:async(name,params)=>{
    assert.equal(name,'cw_fieldlens_visit_time_list');
    assert.deepEqual(params,{p_actor:req.actor.id,p_session:session,p_cases:[id]});
    return {data:[{id,day:visit.day,slot:13,state:'agreed',offeredBy:null,private:'note'}]};
  }};
  const dates=Array.from({length:8},(_,i)=>({date:i?new Date(Date.UTC(2026,11,30+i)).toISOString().slice(0,10):null,count:i===2?1:0}));
  await addVisitTimes(service,req,items);
  const time={slot:13,state:'agreed',offeredBy:null};
  assert.deepEqual(items[0].visitTime,time);
  const data={items,days:dates,page:1,today:visit.today,asOf:sample.asOf,offset:1};
  const model=weekModel(data,1,1,priorityCopy('en','farmer'),x=>x,'farmer');
  assert.match(model.rows[0].reasons[0].title,/Time agreed · 1–3 PM/);
  assert.doesNotMatch(model.rows[0].reasons[1].title,/PM/);
  const list=[{id,day:visit.day,state:'confirmed'}];
  await addVisitTimes({rpc:async()=>{throw Error('offline');}},req,list);
  assert.equal(list[0].visitTime,undefined);
  await addVisitTimes(service,req,list);
  assert.deepEqual(list[0].visitTime,time);
  const moved=[{id,day:'2027-01-02',state:'confirmed'}];
  await addVisitTimes(service,req,moved);
  assert.equal(moved[0].visitTime,undefined);
});

test('Phase 32 applies Philippine start times, never auto-accepts a proposal and disables stale forms',()=>{
  for (const state of [null,'proposed','inactive','completed','requested','cancelled'])
    assert.equal(canTime({...visit,state}),false);
  assert.equal(canTime({...visit,active:false}),false);
  assert.equal(canTime({...visit,today:'2027-01-02'}),false);
  for (const lang of ['en','fil','ceb']) {
    const c=timeCopy(lang);
    const read=(role,changes={})=>timeModel({...sample,...changes},visit,role,c);
    const owner=read('farmer'),tech=read('technician'),office=read('administrator');
    assert.equal(owner.hint,c.waiting);
    assert.equal(tech.summary,c.farmer+' · 8–10 AM');
    assert.equal(timeRequest(owner,'agree'),null);
    assert.deepEqual(timeRequest(tech,'agree'),{action:'agree',revision:1,visitRevision:3,slot:8});
    assert.deepEqual(timeRequest(tech,'offer',10),{action:'offer',revision:1,visitRevision:3,slot:10});
    assert.equal(timeRequest(tech,'clear').slot,null);
    for (const action of ['offer','agree','clear'])assert.equal(timeRequest(office,action,10),null);
    assert.equal(timeRequest(owner,'offer',8),null);
    assert.equal(timeRequest(owner,'offer',12),null);
    assert.equal(read('farmer',{visitRevision:2}),null);
    const expired=read('technician',{asOf:'2027-01-01T00:00:00Z'});
    assert.equal(expired.accept,false);
    assert.equal(expired.hint,c.expired);
    assert.deepEqual(expired.choices.map(x=>x.hour),[10,13,15]);
    const agreed={state:'agreed',offeredBy:null};
    assert.equal(read('technician',agreed).clear,true);
    assert.equal(read('technician',{...agreed,asOf:'2027-01-01T01:00:00Z'}).clear,false);
    assert.equal(read('farmer',{asOf:'2027-01-01T16:00:00Z'}),null);
    for (const bad of [{state:'hidden'},{slot:4},{asOf:'invalid'},{revision:0},{offeredBy:'administrator'}])
      assert.throws(()=>read('technician',bad));
  }
});

test('Phase 32 enforces flag dependencies, validates both API roots and notifies only for committed changes',async t=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_VISIT_TIME:'1'};
  assert.equal(readConfig(flags).fieldLensVisitTime,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensVisitTime,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let failure,parameters,alerts=0,changed=false;
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_visit_time');parameters=args;
    return failure?{error:{code:failure,message:'private'}}:{data:{...sample,changed,notes:'private'}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id:actor};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    const prefs={select:()=>prefs,eq:()=>prefs,maybeSingle:()=>({data:{phone:req.get('phone')}})};
    req.db={from:()=>prefs,rpc:async()=>({data:visit})};
    next();
  }
  for(const root of ['/api/mobile','/api','/off']){
    const router=express.Router();
    registerVisits(router,auth,(req,res,next)=>next(),()=>alerts++,null,root==='/off'?null:service);
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const offer={action:'offer',visitRevision:3,revision:0,slot:8};
  for (const root of ['/api','/api/mobile','/off']){
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit';
    const send=(body,role='farmer',suffix='/time',phone='09123456789')=>fetch(url+suffix,{
      method:body?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await send(undefined,'technician','')).status,200);
    if(root==='/off'){
      assert.equal((await send()).status,404);assert.equal((await send(offer)).status,404);continue;
    }
    failure=null;changed=false;alerts=0;
    for(const body of [undefined,offer]){
      assert.equal((await send(body,'')).status,401);
      assert.equal((await send(body,'farmer','/time?actor=x')).status,422);
    }
    assert.equal((await send(offer,'farmer','/time','')).status,422);
    assert.equal((await send(offer,'administrator')).status,403);
    for(const bad of [{slot:14},{slot:'8'},{action:'read'},{action:'clear'},{revision:-1},{visitRevision:0},{actor}])
      assert.equal((await send({...offer,...bad})).status,422);
    const get=await send(undefined,'administrator');
    assert.match(get.headers.get('cache-control'),/no-store/);assert.deepEqual(await get.json(),sample);
    assert.equal(parameters.p_action,'read');
    assert.equal((await send(offer)).status,200);
    assert.deepEqual(parameters,{p_actor:actor,p_session:session,p_case:id,p_action:'offer',p_slot:8,p_visit:3,p_revision:0});
    assert.equal(alerts,0);
    changed=true;assert.equal((await send(offer)).status,200);assert.equal(alerts,1);
    for(const [code,status] of [['42501',403],['CW409',409],['XX000',503]]){
      failure=code;
      const r=await send(offer);
      assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/private/);
    }
    assert.equal(alerts,1);
  }
});
