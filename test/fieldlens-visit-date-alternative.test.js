import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { feedbackController } from '../public/assets/fieldlens-visit-feedback.js';
import { dateRequestBody,dateRequestModel,dateRequestCopy,dateRequestPrompt,alternativeOption } from '../public/assets/fieldlens-date-request.js';


const visit={active:true,state:'completed',today:'2027-01-01',day:'2026-12-31',revision:3};
const stamp='2027-01-01T11:30:00Z';
const feedback={day:visit.day,visitRevision:3,response:'wrong_date',revision:2,submitted:stamp,
  acknowledged:stamp,resolutionEnabled:true};
const sample={day:visit.day,visitRevision:3,feedbackRevision:2,revision:2,stage:'planned',deadlineGuide:true,
  step:'review',due:'2027-01-02',updated:stamp,today:visit.today};

const pending={state:'pending',date:'2027-01-03',revision:1,updated:stamp};
const plan={...sample,dateAlternative:true,dateRequest:pending};

test('Phase 42 limits offers to valid dates, breaks ties deterministically and separates suggestions from approval',()=>{
  const tech=dateRequestModel(plan,'technician');
  const disabled=dateRequestModel({...plan,dateAlternative:false},'technician');
  assert.equal(disabled.suggest,false);
  for(const role of ['farmer','administrator'])assert.equal(dateRequestModel(plan,role).suggest,false);
  assert.equal(tech.choices.length,29);
  for(const date of [plan.due,pending.date,'2026-12-31','2027-02-01','bad'])
    assert.equal(dateRequestBody({dateRequest:tech},'suggest',date),null);
  const guide={best:{},days:[{date:'2027-01-05',count:0},{date:visit.today,count:0},
    {date:pending.date,count:0},{date:plan.due,count:0},{date:'2027-01-04',count:2}]};
  assert.equal(alternativeOption(tech,guide).date,visit.today);
  assert.equal(alternativeOption(tech,null),null);
  assert.equal(alternativeOption(disabled,guide),null);
  for(const lang of ['en','fil','ceb']){
    const prompt=dateRequestPrompt(dateRequestCopy(lang),'suggest',plan,visit.today,x=>x);
    assert.ok(prompt.includes(visit.today) && prompt.includes(plan.due) && !prompt.includes('undefined'));
  }
  const kept={...plan,dateRequest:{...pending,state:'kept'}};
  for(const alternative of [plan.due,pending.date,'2027-02-29','bad',null])
    assert.equal(dateRequestModel({...kept,alternative},'farmer').alternative,null);
  assert.equal(dateRequestModel({...plan,alternative:visit.today},'farmer').alternative,null);
  const expired=dateRequestModel({...kept,alternative:visit.day},'farmer');
  assert.equal(expired.alternative,visit.day);assert.ok(!expired.choices.includes(visit.day));
});

test('Phase 42 protects drafts, invalidates late confirmations and never sends a suggestion through keep',async()=>{
  let state;const writes=[];
  const controller=feedbackController(visit,'technician',async(signal,body,kind)=>{
    if(kind==='feedback')return feedback;
    if(!body)return plan;
    writes.push({kind,body});
    return {...plan,dateRequest:{...pending,state:'kept',revision:2},alternative:body.date};
  },s=>{state=s;},()=>{});
  await controller.refresh();
  const notify=controller.prepareFollowup('report'),keep=controller.prepareDateRequest('keep');
  controller.selectPreferred(visit.today);
  await notify();await keep();assert.equal(writes.length,0);
  assert.equal(controller.prepareFollowup('report'),null);
  assert.equal(controller.prepareDateRequest('accept'),null);
  controller.selectDue(visit.today);controller.selectStep('review');
  assert.ok(!state.due && !state.step);
  const cancel=controller.prepareDateRequest('suggest');
  controller.selectPreferred('2027-01-31');await cancel();assert.equal(writes.length,0);
  const save=controller.prepareDateRequest('suggest');await Promise.all([save(),save()]);
  assert.deepEqual(writes,[{kind:'resolution/date-alternative',body:{action:'suggest',date:'2027-01-31',
    visitRevision:3,feedbackRevision:2,revision:2,requestRevision:1}}]);
  assert.equal(state.followup.dateRequest.alternative,'2027-01-31');assert.equal(state.followup.due,plan.due);
  controller.dispose();
});

test('Phase 42 keeps legacy requests operational and authorizes suggestions on both APIs',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK',
    'VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE']
    .map(key=>['CROPWATCH_FIELDLENS_'+key,'1']));
  assert.equal(readConfig(flags).fieldLensDateAlternative,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensDateAlternative,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let error,params,changed,alerts=0;
  const service={async rpc(name,args){
    if(name==='cw_fieldlens_visit_resolution')return {data:sample};
    if(name==='cw_fieldlens_date_request')return {data:plan};
    assert.equal(name,'cw_fieldlens_date_alternative');params=args;
    if(error)return {error:{code:error,message:'private'}};
    if(args.p_action==='read')return {data:{...plan,alternative:null}};
    return {data:{...sample,dateRequest:{...pending,state:'kept',revision:2},alternative:args.p_date,changed,note:'private'}};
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
      roles:['technician','farmer','administrator'],dateRequests:true,preferredDates:true,plans:true,dateAlternative:root!=='/off',
    });
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile','/off']){
    error=null;
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit/resolution';
    const send={action:'suggest',date:visit.today,revision:2,visitRevision:3,feedbackRevision:2,requestRevision:1};
    const call=(role='technician',body=send,path='/date-alternative',phone='09123456789')=>fetch(url+path,{
      method:body?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
    const on=root!=='/off';
    assert.equal((await (await call('technician',null,'')).json()).dateAlternative,on?true:undefined);
    assert.equal((await (await call('farmer',null,'')).json()).dateAlternative,undefined);
    if(!on){assert.equal((await call()).status,404);continue;}
    assert.equal((await call('')).status,401);
    for(const role of ['farmer','administrator'])assert.equal((await call(role)).status,403);
    assert.equal((await call('technician',null)).status,404);
    assert.equal((await call('technician',send,'/date-request')).status,403);
    assert.equal((await call('technician',send,'/date-alternative','')).status,422);
    for(const bad of [{date:'2027-02-29'},{actor},{requestRevision:-1},{revision:0}])
      assert.equal((await call('technician',{...send,...bad})).status,422);
    assert.equal((await call('technician',send,'/date-alternative?role=x')).status,422);
    changed=true;alerts=0;const saved=await call();assert.equal(saved.status,200);
    assert.match(saved.headers.get('cache-control'),/no-store/);
    const data=await saved.json();assert.equal(data.alternative,visit.today);assert.ok(!data.note);
    assert.deepEqual(params,{p_actor:actor,p_session:session,p_case:id,p_action:'suggest',p_visit:3,p_feedback:2,
      p_plan:2,p_revision:1,p_date:visit.today});
    changed=false;await call();assert.equal(alerts,1);
    for(const [code,status] of [['42501',403],['CW409',409],['XX000',503]]){
      error=code;const r=await call();assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/private/);
    }
    const fallback=await (await call('technician',null,'')).json();
    assert.equal(fallback.dateAlternative,undefined);assert.equal(fallback.dateRequest.state,'pending');
    assert.equal(alerts,1);
  }
});
