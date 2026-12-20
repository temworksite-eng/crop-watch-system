import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits, addVisitCheckins } from '../src/routes/fieldlens-visits.js';
import { priorityCopy, weekModel } from '../public/assets/fieldlens-priorities.js';
import { canCheckin, checkinCopy, checkinLabel, checkinModel, checkinRequest } from '../public/assets/fieldlens-visit-checkin.js';

const visit={active:true,state:'confirmed',today:'2027-01-01',day:'2027-01-01',revision:3};
const sample={day:visit.day,visitRevision:3,asOf:'2027-01-01T15:59:00Z',
  farmer:null,technician:{status:'on_way',updated:'2027-01-01T03:05:00Z',revision:1}};

test('Phase 33 limits the planner to matching visits and keeps optional updates out of unrelated tasks',async()=>{
  const session=randomUUID(),id=randomUUID();
  const req={actor:{id:randomUUID()},authSession:{token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'}};
  const items=[{id,ref:'CW-1',reasons:[{code:'confirmed',date:visit.day,count:1},{code:'photo',date:visit.day,count:1}]}];
  const service={rpc:async(name,params)=>{
    assert.equal(name,'cw_fieldlens_visit_checkins');
    assert.deepEqual(params,{p_actor:req.actor.id,p_session:session,p_cases:[id],p_status:'read',p_revision:null,p_visit:null});
    return {data:{items:[{...sample,id,farmer:{status:'clear'},private:'note'}]}};
  }};
  const days=Array.from({length:8},(_,i)=>({date:i?new Date(Date.UTC(2027,0,i)).toISOString().slice(0,10):null,count:i===1?1:0}));
  await addVisitCheckins(service,req,items);
  assert.deepEqual(items[0].visitCheckin,{technician:'on_way'});
  const data={items,days,page:1,today:visit.today,asOf:sample.asOf,offset:0};
  const model=weekModel(data,0,1,priorityCopy('en','farmer'),x=>x,'farmer');
  assert.match(model.rows[0].reasons[0].title,/Technician · On the way/);
  assert.doesNotMatch(model.rows[0].reasons[1].title,/On the way/);
  const list=[{id,day:visit.day,state:'confirmed'}];
  await addVisitCheckins({rpc:async()=>{throw Error('offline');}},req,list);
  assert.equal(list[0].visitCheckin,undefined);
  await addVisitCheckins(service,req,list);
  assert.deepEqual(list[0].visitCheckin,{technician:'on_way'});
  const moved=[{id,day:'2027-01-02',state:'confirmed'}];
  await addVisitCheckins(service,req,moved);
  assert.equal(moved[0].visitCheckin,undefined);
});

test('Phase 33 checks Philippine midnight, participant roles, revision and withdrawn updates',()=>{
  for(const state of [null,'proposed','inactive','completed','requested','cancelled'])
    assert.equal(canCheckin({...visit,state}),false);
  assert.equal(canCheckin({...visit,active:false}),false);
  assert.equal(canCheckin({...visit,today:'2027-01-02'}),false);
  for(const lang of ['en','fil','ceb']){
    const c=checkinCopy(lang);
    const read=(role,changes={})=>checkinModel({...sample,...changes},visit,role,c);
    const farmer=read('farmer'),tech=read('technician'),office=read('administrator');
    assert.deepEqual(farmer.choices,['ready','delayed','unavailable']);
    assert.deepEqual(tech.choices,['arrived','delayed','unavailable']);
    assert.match(office.lines[1],/11:05 PHT/);
    assert.equal(tech.refreshIn,60500);
    for(const key of ['ready','delayed','on_way','arrived','unavailable','clear'])
      assert.equal(checkinRequest(office,key),null);
    assert.equal(checkinRequest(farmer,'arrived'),null);
    assert.equal(checkinRequest(farmer,'clear'),null);
    assert.equal(checkinRequest(tech,'on_way'),null);
    assert.deepEqual(checkinRequest(tech,'clear'),{status:'clear',revision:1,visitRevision:3});
    assert.deepEqual(checkinRequest(farmer,'ready'),{status:'ready',revision:0,visitRevision:3});
    assert.equal(checkinLabel({farmer:'arrived',technician:'clear'},lang),'');
    assert.equal(read('farmer',{visitRevision:4}),null);
    assert.equal(read('farmer',{asOf:'2027-01-01T16:00:00Z'}),null);
    assert.equal(read('farmer',{asOf:'2026-12-31T15:59:59Z'}),null);
    for(const bad of [{revision:0},{status:'ready'},{updated:'bad'}])
      assert.throws(()=>read('technician',{technician:{...sample.technician,...bad}}));
  }
});

test('Phase 33 enforces flag dependencies, validates both API roots and notifies only for committed changes',async t=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_VISIT_CHECKIN:'1'};
  assert.equal(readConfig(flags).fieldLensVisitCheckin,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensVisitCheckin,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let failure,parameters,alerts=0,changed=false;
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_visit_checkins');parameters=args;
    return failure?{error:{code:failure,message:'private'}}:{data:{asOf:sample.asOf,changed,items:[{...sample,id,notes:'private'}]}};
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
    registerVisits(router,auth,(req,res,next)=>next(),()=>alerts++,null,null,root==='/off'?null:service);
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const update={status:'ready',visitRevision:3,revision:0};
  for (const root of ['/api','/api/mobile','/off']){
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit';
    const send=(body,role='farmer',suffix='/checkin',phone='09123456789')=>fetch(url+suffix,{
      method:body?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await send(undefined,'technician','')).status,200);
    if(root==='/off'){
      assert.equal((await send()).status,404);assert.equal((await send(update)).status,404);continue;
    }
    failure=null;changed=false;alerts=0;
    for(const body of [undefined,update]){
      assert.equal((await send(body,'')).status,401);
      assert.equal((await send(body,'farmer','/checkin?actor=x')).status,422);
    }
    assert.equal((await send(update,'farmer','/checkin','')).status,422);
    assert.equal((await send(update,'administrator')).status,403);
    for(const bad of [{slot:14},{status:'arrived'},{status:'read'},{status:'on_way'},{status:null},{revision:-1},{visitRevision:0},{actor}])
      assert.equal((await send({...update,...bad})).status,422);
    const get=await send(undefined,'administrator');
    assert.match(get.headers.get('cache-control'),/no-store/);assert.deepEqual(await get.json(),sample);
    assert.equal(parameters.p_status,'read');
    assert.equal((await send(update)).status,200);
    assert.deepEqual(parameters,{p_actor:actor,p_session:session,p_cases:[id],p_status:'ready',p_visit:3,p_revision:0});
    assert.equal(alerts,0);
    changed=true;assert.equal((await send(update)).status,200);assert.equal(alerts,1);
    for(const [code,status] of [['42501',403],['CW409',409],['XX000',503]]){
      failure=code;
      const r=await send(update);
      assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/private/);
    }
    assert.equal(alerts,1);
  }
});
