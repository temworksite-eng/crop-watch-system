import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { addResolution } from '../src/routes/fieldlens-visit-resolution.js';
import { feedbackController } from '../public/assets/fieldlens-visit-feedback.js';
import { resolutionCopy, resolutionModel, resolutionLabel, resolutionRequest, resolutionQueue }
  from '../public/assets/fieldlens-visit-resolution.js';

const visit={active:true,state:'completed',today:'2027-01-01',day:'2026-12-31',revision:3};
const stamp='2027-01-01T11:30:00Z';
const feedback={day:visit.day,visitRevision:3,response:'wrong_date',revision:2,submitted:stamp,
  acknowledged:stamp,resolutionEnabled:true};
const sample={day:visit.day,visitRevision:3,feedbackRevision:2,revision:2,stage:'reported',
  step:'review',due:'2027-01-02',updated:stamp,today:visit.today};

test('Phase 35 separates reported work from farmer confirmation and protects Philippine deadlines',()=>{
  const read=(role,changes={})=>resolutionModel({...sample,...changes},{...feedback,requested:true},visit,role);
  const farmer=read('farmer'),admin=read('administrator'),tech=read('technician',{stage:'planned'});
  assert.equal(tech.dates.length,31);assert.equal(tech.dates[30],'2027-01-31');
  for(const action of ['plan','report','resolve','reopen'])
    assert.equal(resolutionRequest(admin,action,'review',visit.today),null);
  assert.equal(resolutionRequest(farmer,'report'),null);
  assert.equal(resolutionRequest(tech,'resolve'),null);
  assert.equal(resolutionRequest(tech,'plan','review',sample.due),null);
  for(const date of [visit.day,'2027-02-01','2027-01-32'])
    assert.equal(resolutionRequest(tech,'plan','contact',date),null);
  assert.deepEqual(resolutionRequest(tech,'plan','contact',visit.today),{
    action:'plan',visitRevision:3,feedbackRevision:2,revision:2,step:'contact',due:visit.today});
  assert.equal(resolutionRequest(farmer,'resolve').action,'resolve');
  assert.equal(read('farmer',{stage:'resolved'}).reopen,true);
  assert.equal(read('technician',{stage:'reopened'}).report,false);
  assert.equal(read('farmer',{feedbackRevision:1}),null);
  assert.equal(read('farmer',{visitRevision:4}),null);
  for(const bad of [{stage:'bad'},{today:'invalid'},{step:'bad'},{revision:0},{due:'2027-02-29'}])
    assert.throws(()=>read('farmer',bad));
  for(const lang of ['en','fil','ceb']){
    const c=resolutionCopy(lang);
    assert.ok(resolutionQueue(3,1,lang).includes(c.late));
    assert.ok(resolutionLabel({...tech,due:visit.day},lang,x=>x).includes(c.late));
    assert.equal(resolutionLabel(sample,lang,x=>x),c.reported);
  }
});

test('Phase 35 prevents stale plans, duplicate taps, mixed feedback actions and lost acknowledgments',async()=>{
  const open={...sample,stage:'open',revision:0,step:null,due:null};
  let state,lock,writes=0,enabled=false,error=false;
  const request=async(signal,body,kind)=>{
    if(kind==='feedback')return {...feedback,resolutionEnabled:enabled};
    assert.ok(enabled);
    if(error)throw Object.assign(Error(),{status:503});
    if(!body)return open;
    writes++;
    return {...sample,stage:'planned',revision:1};
  };
  const create=role=>feedbackController(visit,role,request,next=>{state=next;},value=>{lock=value;});
  const c=create('technician');
  await c.refresh();assert.equal(state.followup,null);
  enabled=true;error=true;await c.refresh();assert.equal(state.followupNotice,'error');assert.ok(state.model.acknowledged);
  error=false;await c.refresh();
  c.selectStep('contact');c.selectDue(visit.today);
  const stale=c.prepareFollowup('plan');c.selectStep('review');await stale();assert.equal(writes,0);
  const send=c.prepareFollowup('plan');
  const work=send();assert.ok(lock);await send();await work;
  assert.equal(writes,1);assert.equal(lock,false);
  c.selectStep('review');assert.equal(c.prepareFollowup('report'),null);
  c.dispose();
  const farmer=feedbackController(visit,'farmer',async(s,b,k)=>k==='feedback'?feedback:sample,
    next=>{state=next;},()=>{});
  await farmer.refresh();assert.ok(farmer.prepareFollowup('resolve'));
  farmer.choose('confirmed');assert.equal(farmer.prepareFollowup('resolve'),null);farmer.dispose();
});

test('Phase 35 lists only matched completed feedback, returns safe queue rows and isolates outages',async()=>{
  const session=randomUUID(),id=randomUUID();
  const req={actor:{id:randomUUID()},authSession:{token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'}};
  const items=[{id,state:'completed',day:visit.day,visitFeedback:{response:'wrong_date',seen:true}},
    {id,state:'confirmed',day:visit.day}];
  const schedule={items,total:2,counts:{all:2}};
  const service={rpc:async(name,args)=>{
    assert.equal(name,'cw_fieldlens_visit_resolution');assert.deepEqual(args.p_cases,args.p_page?[]:[id]);
    assert.equal(args.p_session,session);assert.equal(args.p_action,'list');
    return {data:{total:16,overdue:3,today:visit.today,items:[{...sample,id,ref:'CW-35',crop:'Corn',response:'wrong_date',notes:'private'}]}};
  }};
  const down={rpc:async()=>{throw Error('offline');}};
  await addResolution(down,req,schedule);assert.equal(schedule.resolutionCount,undefined);
  await assert.rejects(addResolution(down,req,schedule,1),{status:503});
  await addResolution(service,req,schedule);
  assert.equal(items[0].visitResolution.stage,'reported');assert.equal(items[1].visitResolution,undefined);
  assert.equal(schedule.total,2);assert.equal(schedule.resolutionCount,16);assert.equal(schedule.resolutionLate,3);
  await addResolution(service,req,schedule,2);
  assert.equal(schedule.page,2);assert.equal(schedule.total,16);assert.equal(schedule.items[0].visitFeedback.seen,true);
  assert.doesNotMatch(JSON.stringify(schedule),/private/);
});

test('Phase 35 enforces flag dependencies, validates both API roots and notifies only for committed changes',async t=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_VISIT_FEEDBACK:'1',CROPWATCH_FIELDLENS_VISIT_RESOLUTION:'1'};
  assert.equal(readConfig(flags).fieldLensVisitResolution,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensVisitResolution,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let failure,parameters,alerts=0,changed=false;
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_visit_resolution');parameters=args;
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
    registerVisits(router,auth,(req,res,next)=>next(),()=>alerts++,null,null,null,null,root==='/off'?null:service);
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const update={action:'resolve',visitRevision:3,feedbackRevision:2,revision:2};
  for (const root of ['/api','/api/mobile','/off']){
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit';
    const send=(body,role='farmer',suffix='/resolution',phone='09123456789')=>fetch(url+suffix,{
      method:body?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await send(undefined,'technician','')).status,200);
    if(root==='/off'){
      assert.equal((await send()).status,404);assert.equal((await send(update)).status,404);continue;
    }
    failure=null;changed=false;alerts=0;
    for(const body of [undefined,update]){
      assert.equal((await send(body,'')).status,401);
      assert.equal((await send(body,'farmer','/resolution?actor=x')).status,422);
    }
    assert.equal((await send(update,'farmer','/resolution','')).status,422);
    assert.equal((await send(update,'administrator')).status,403);
    for(const bad of [{slot:14},{action:'acknowledge'},{action:'read'},{action:'list'},{action:null},{revision:-1},{visitRevision:0},{actor}])
      assert.equal((await send({...update,...bad})).status,422);
    for(const bad of [{due:'2027-02-30'},{step:'fake'},{due:null},{feedbackRevision:0}]){
      const plan={...update,action:'plan',step:'review',due:'2027-01-02',...bad};
      assert.equal((await send(plan,'technician')).status,422);
    }
    assert.equal((await send({...update,action:'report'},'farmer')).status,422);
    const get=await send(undefined,'administrator');
    assert.match(get.headers.get('cache-control'),/no-store/);assert.deepEqual(await get.json(),sample);
    assert.equal(parameters.p_action,'read');
    assert.equal((await send(update)).status,200);
    assert.deepEqual(parameters,{p_actor:actor,p_session:session,p_cases:[id],p_action:'resolve',p_page:null,p_visit:3,p_feedback:2,p_revision:2,p_step:null,p_due:null});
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
