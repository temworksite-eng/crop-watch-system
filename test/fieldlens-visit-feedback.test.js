import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { addFeedback } from '../src/routes/fieldlens-visit-feedback.js';
import { canGiveFeedback, feedbackCopy, feedbackModel, feedbackLabel, feedbackRequest, feedbackController }
  from '../public/assets/fieldlens-visit-feedback.js';

const visit={active:true,state:'completed',today:'2027-01-02',day:'2027-01-01',revision:3};
const sample={day:visit.day,visitRevision:3,response:'follow_up',submitted:'2027-01-01T11:30:00Z',
  acknowledged:null,revision:1};

test('Phase 34 discovers feedback on web and mobile without changing visits or exposing study crops',async t=>{
  const farmer={id:randomUUID(),role:'farmer'}, tech={id:randomUUID(),role:'technician'};
  const admin={id:randomUUID(),role:'administrator'};
  const incident={id:randomUUID(),farmer_id:farmer.id,status:'Assigned',crop:'Corn',description:'Sample'};
  const assignment={technician_id:tech.id};
  const rows={incidents:[{...incident}],case_actions:[],profiles:[farmer,tech,admin],assignment:{...assignment}};
  const db={
    from(table){
      const q={data:rows[table==='cw_my_reports'?'incidents':table]||[],select:()=>q,eq:()=>q,in:()=>q,order:()=>q,maybeSingle:()=>({data:q.data[0]||null})};
      return q;
    },
    rpc(name){return {data:name==='cw_case_assignment'?[{...rows.assignment}]:[]};},
  };
  const session=(req,res,next)=>{req.actor={farmer,technician:tech,administrator:admin}[req.headers.role];req.db=db;next();};
  const app=express();
  for(const prefix of ['/api/mobile','/api','/previous']){
    app.use(prefix,incidentRoutes({service:db},session,()=>{},true,false,true,false,false,false,false,true,
      false,false,false,false,false,false,false,false,false,false,false,false,true,true,true,prefix!=='/previous'));
  }
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const read=async (prefix,actor)=>{
    const result=await fetch('http://127.0.0.1:'+server.address().port+prefix+'/incidents/'+incident.id,
      {headers:{role:actor.role}});
    assert.equal(result.status,200);
    return result.json();
  };
  for(const prefix of ['/api','/api/mobile']){
    for(const crop of ['Corn','Rice',' PALAY ','humay','\u00a0Rice\u00a0',' ']){
      rows.incidents[0].crop=crop;
      for(const actor of [farmer,tech,admin]){
        const {fieldlens}=await read(prefix,actor);
        assert.equal(fieldlens.visits,true);
        for(const key of ['visitGuide','visitTime','visitCheckin','visitFeedback'])
          assert.equal(fieldlens[key],crop==='Corn'?true:undefined);
        if(actor===tech && crop.trim()==='Rice')assert.equal(fieldlens.study,true);
      }
    }
  }
  rows.incidents[0].crop='Corn';
  const {fieldlens}=await read('/previous',farmer);
  assert.equal(fieldlens.visitFeedback,undefined);
  assert.equal(fieldlens.visitCheckin,true);
});

test('Phase 34 scopes feedback controls to the completed date, user and response',()=>{
  for(const state of ['proposed','confirmed','cancelled','requested','inactive',null])
    assert.equal(canGiveFeedback({...visit,state}),false);
  assert.equal(canGiveFeedback({...visit,active:false}),false);
  assert.equal(canGiveFeedback({...visit,today:'2026-12-30'}),false);
  const read=(role,changes={})=>feedbackModel({...sample,...changes},visit,role);
  const owner=read('farmer'),tech=read('technician'),admin=read('administrator');
  assert.deepEqual(owner.choices,['confirmed','wrong_date','not_visited']);
  assert.deepEqual(feedbackRequest(tech,'acknowledge'),{visitRevision:3,revision:1,action:'acknowledge'});
  assert.equal(feedbackRequest(owner,'acknowledge'),null);
  assert.equal(feedbackRequest(owner,'follow_up'),null);
  for(const action of ['confirmed','wrong_date','not_visited','follow_up','withdraw','acknowledge'])
    assert.equal(feedbackRequest(admin,action),null);
  assert.equal(read('technician',{acknowledged:sample.submitted}).acknowledge,false);
  assert.equal(read('technician',{response:'confirmed'}).acknowledge,false);
  assert.equal(read('farmer',{response:'withdraw'}).withdraw,false);
  assert.equal(read('farmer',{visitRevision:2}),null);
  for(const bad of [{response:'bad'},{revision:0},{submitted:null},{acknowledged:'bad'}])
    assert.throws(()=>read('farmer',bad));
  for(const lang of ['en','fil','ceb']){
    const c=feedbackCopy(lang);
    assert.ok(feedbackLabel(sample,lang).includes(c.pending));
    assert.ok(feedbackLabel({...sample,seen:true},lang).includes(c.seen));
    assert.equal(feedbackLabel({response:'withdraw'},lang),'');
  }
});

test('Phase 34 ignores stale confirmation dialogs, aborts old reads and locks double taps',async()=>{
  let writes=0,first,firstSignal,view,lock;
  const api=async(signal,body)=>{
    if(body){writes++;return {...sample,acknowledged:sample.submitted,revision:2};}
    if(!first)return new Promise(resolve=>{first=resolve;firstSignal=signal;});
    return sample;
  };
  const controller=feedbackController(visit,'technician',api,state=>{view=state;},value=>{lock=value;});
  const slow=controller.refresh();await controller.refresh();
  assert.ok(firstSignal.aborted);first(null);await slow;
  const expired=controller.prepare('acknowledge');
  await controller.refresh();await expired();assert.equal(writes,0);
  const save=controller.prepare('acknowledge');
  const receipt=save();assert.equal(lock,true);await save();await receipt;
  assert.equal(writes,1);assert.equal(lock,false);assert.equal(view.model.acknowledge,false);
  controller.dispose();await controller.refresh();assert.equal(controller.prepare('acknowledge'),null);
});

test('Phase 34 adds safe labels to matching completed rows and gracefully handles outages',async()=>{
  const session=randomUUID(),id=randomUUID();
  const req={actor:{id:randomUUID()},authSession:{token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'}};
  const items=[{id,state:'completed',day:visit.day},{id,state:'confirmed',day:visit.day}];
  const schedule={items,total:2,counts:{all:2}};
  const service={rpc:async(name,args)=>{
    assert.equal(name,'cw_fieldlens_visit_feedback');
    assert.deepEqual(args.p_cases,args.p_page?[]:[id]);
    assert.equal(args.p_session,session);assert.equal(args.p_action,'list');
    return {data:{total:16,items:[{id,day:visit.day,ref:'CW-34',crop:'Corn',response:'follow_up',seen:false,notes:'private'}]}};
  }};
  const down={rpc:async()=>{throw Error('offline');}};
  await addFeedback(down,req,schedule);assert.equal(schedule.feedbackPending,undefined);
  await assert.rejects(addFeedback(down,req,schedule,1),{status:503});
  await addFeedback(service,req,schedule);
  assert.deepEqual(items[0].visitFeedback,{response:'follow_up',seen:false});
  assert.equal(items[1].visitFeedback,undefined);
  assert.equal(schedule.total,2);assert.equal(schedule.feedbackPending,16);
  await addFeedback(service,req,schedule,2);
  assert.equal(schedule.page,2);assert.equal(schedule.items.length,1);assert.equal(schedule.total,16);
  assert.doesNotMatch(JSON.stringify(schedule),/private/);
});

test('Phase 34 enforces flag dependencies, validates both API roots and notifies only for committed changes',async t=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_VISIT_FEEDBACK:'1'};
  assert.equal(readConfig(flags).fieldLensVisitFeedback,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensVisitFeedback,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let failure,parameters,alerts=0,changed=false;
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_visit_feedback');parameters=args;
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
    registerVisits(router,auth,(req,res,next)=>next(),()=>alerts++,null,null,null,root==='/off'?null:service);
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const update={action:'follow_up',visitRevision:3,revision:0};
  for (const root of ['/api','/api/mobile','/off']){
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit';
    const send=(body,role='farmer',suffix='/feedback',phone='09123456789')=>fetch(url+suffix,{
      method:body?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await send(undefined,'technician','')).status,200);
    if(root==='/off'){
      assert.equal((await send()).status,404);assert.equal((await send(update)).status,404);continue;
    }
    failure=null;changed=false;alerts=0;
    for(const body of [undefined,update]){
      assert.equal((await send(body,'')).status,401);
      assert.equal((await send(body,'farmer','/feedback?actor=x')).status,422);
    }
    assert.equal((await send(update,'farmer','/feedback','')).status,422);
    assert.equal((await send(update,'administrator')).status,403);
    for(const bad of [{slot:14},{action:'acknowledge'},{action:'read'},{action:'list'},{action:null},{revision:-1},{visitRevision:0},{actor}])
      assert.equal((await send({...update,...bad})).status,422);
    const get=await send(undefined,'administrator');
    assert.match(get.headers.get('cache-control'),/no-store/);assert.deepEqual(await get.json(),sample);
    assert.equal(parameters.p_action,'read');
    assert.equal((await send(update)).status,200);
    assert.deepEqual(parameters,{p_actor:actor,p_session:session,p_cases:[id],p_action:'follow_up',p_page:null,p_visit:3,p_revision:0});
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
