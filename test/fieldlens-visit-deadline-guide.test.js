import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { feedbackController } from '../public/assets/fieldlens-visit-feedback.js';
import { deadlineCopy, deadlineData, deadlineModel, deadlineSummary } from '../public/assets/fieldlens-deadline-guide.js';

const visit={active:true,state:'completed',today:'2027-01-01',day:'2026-12-31',revision:3};
const stamp='2027-01-01T11:30:00Z';
const feedback={day:visit.day,visitRevision:3,response:'wrong_date',revision:2,submitted:stamp,
  acknowledged:stamp,resolutionEnabled:true};
const sample={day:visit.day,visitRevision:3,feedbackRevision:2,revision:2,stage:'planned',deadlineGuide:true,
  step:'review',due:'2027-01-02',updated:stamp,today:visit.today};

function guide(role='technician') {
  const days=Array.from({length:31},(_,i)=>({
    date:'2027-01-'+String(i+1).padStart(2,'0'),confirmed:i===0?1:0,proposed:i===1?1:0,
    checks:role==='farmer'?0:1,plans:i===3?1:0,followups:i<7?1:0,
  }));
  return {role,asOf:stamp,today:visit.today,visitRevision:3,feedbackRevision:2,revision:2,
    days:role==='technician'?days:[days[1]]};
}

test('Phase 38 compares task counts over seven days, validates every date and bounds role visibility',()=>{
  const data=guide(),plan={...sample,plan:true};
  const model=deadlineModel(data,'technician',plan);
  assert.equal(model.days.length,31);
  assert.equal(model.best.date,'2027-01-03');assert.equal(model.best.count,2);
  assert.equal(model.days[7].count,1);
  for(const lang of ['en','fil','ceb']){
    const c=deadlineCopy(lang);
    assert.ok(deadlineSummary(c,model.best).includes(c.followups));
    assert.ok(c.use && c.compare && c.stale);
  }
  for(const key of ['visitRevision','feedbackRevision','revision','today']){
    assert.equal(deadlineModel(data,'technician',{...plan,[key]:null}),null);
  }
  for(const role of ['farmer','administrator']){
    const info=deadlineModel(guide(role),role,sample);
    assert.equal(info.best,null);assert.equal(info.days.length,1);
    assert.equal(deadlineModel(guide(role),role,{...sample,due:visit.day}),null);
    assert.equal(deadlineData({...data,role},role),null);
    assert.equal(deadlineData(data,role),null);
  }
  for(const bad of [{date:'2027-02-29'},{date:'2027-01-02'},{confirmed:-1},{plans:'2'},{proposed:0.1},{followups:null}]){
    const copy=guide();Object.assign(copy.days[0],bad);
    assert.equal(deadlineData(copy,'technician'),null);
  }
  const leak=guide('farmer');leak.days[0].checks=1;
  assert.equal(deadlineData(leak,'farmer'),null);
  assert.equal(deadlineData({...data,asOf:'2027-01-01T16:00:00Z'},'technician'),null);
});

test('Phase 38 loads on demand, preserves manual edits, discards stale results and never shares automatically',async()=>{
  let state,resolve,reads=0,writes=0,enabled=false;
  const c=feedbackController(visit,'technician',async(signal,body,kind)=>{
    if(body)writes++;
    if(kind==='feedback')return feedback;
    if(kind==='resolution')return {...sample,deadlineGuide:enabled};
    assert.equal(kind,'resolution/dates');assert.equal(body,undefined);reads++;
    return new Promise(done=>{resolve=done;});
  },next=>{state=next;},()=>{});
  await c.refresh();await c.compareDates();assert.equal(reads,0);
  enabled=true;await c.refresh();assert.equal(reads,0);
  c.selectStep('contact');c.selectDue(visit.today);
  let work=c.compareDates();await c.compareDates();assert.equal(reads,1);
  resolve(null);await work;assert.equal(state.guideNotice,'error');
  assert.equal(state.step,'contact');assert.equal(state.due,visit.today);
  work=c.compareDates();resolve({...guide(),revision:3});await work;
  assert.equal(state.guideNotice,'stale');assert.equal(state.guide,null);
  work=c.compareDates();resolve(guide());await work;
  const send=c.prepareFollowup('plan');
  assert.equal(state.due,visit.today);c.selectDue(state.guide.best.date);
  await send();assert.equal(writes,0);
  work=c.compareDates();await c.refresh();resolve(guide());await work;
  assert.equal(state.guide,null);assert.equal(state.due,'');
  work=c.compareDates();c.dispose();resolve(guide());await work;
  assert.equal(state.guide,null);assert.equal(writes,0);
});

test('Phase 38 defaults off and only serves authenticated role-scoped GETs through both APIs',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS',
    'WEEK','VISIT_DEADLINES','DEADLINE_GUIDE'].map(key=>['CROPWATCH_FIELDLENS_'+key,'1']));
  assert.equal(readConfig(flags).fieldLensDeadlineGuide,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensDeadlineGuide,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  let role='technician',error=null,count=0;
  const service={async rpc(name,args){
    if(name==='cw_fieldlens_visit_resolution')return {data:sample};
    count++;assert.equal(name,'cw_fieldlens_deadline_guide');
    assert.deepEqual(args,{p_actor:actor,p_case:id,p_session:session,checks:role!=='farmer',plans:true});
    if(error)return {error:{code:error,message:'private'}};
    const data=guide(role);
    data.days[0].note='private';data.id=id;
    return {data};
  }};
  function auth(req,res,next){
    if(!role)return res.sendStatus(401);
    req.actor={role,id:actor};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  const options={roles:['technician','farmer','administrator'],checks:true,plans:true};
  for(const root of ['/api/mobile','/api','/off']){
    const router=express.Router();
    registerVisits(router,auth,(req,res,next)=>next(),()=>assert.fail(),null,null,null,null,service,
      root==='/off'?null:options);
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile','/off']){
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit/resolution';
    const dates=url+'/dates';
    error=null;role='technician';
    assert.equal((await (await fetch(url)).json()).deadlineGuide,root==='/off'?undefined:true);
    assert.equal((await fetch(dates,{method:'PUT'})).status,404);
    if(root==='/off'){assert.equal((await fetch(dates)).status,404);continue;}
    role=null;assert.equal((await fetch(dates)).status,401);
    role='other';assert.equal((await fetch(dates)).status,404);
    for(role of options.roles){
      assert.equal((await fetch(dates+'?role=technician')).status,422);
      const response=await fetch(dates);assert.equal(response.status,200);
      assert.match(response.headers.get('cache-control'),/private, no-store/);
      assert.deepEqual(await response.json(),guide(role));
    }
    for(const [code,status] of [['42501',403],['XX000',503]]){
      error=code;const got=await fetch(dates);assert.equal(got.status,status);
      assert.doesNotMatch(await got.text(),/private/);
    }
  }
  assert.equal(count,10);
});
