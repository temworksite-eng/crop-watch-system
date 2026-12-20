import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { feedbackController } from '../public/assets/fieldlens-visit-feedback.js';
import { dateRequestModel } from '../public/assets/fieldlens-date-request.js';

import { preferredData, preferredModel, preferredRows, preferredOption } from '../public/assets/fieldlens-preferred-dates.js';
import { deadlineData } from '../public/assets/fieldlens-deadline-guide.js';

const visit={active:true,state:'completed',today:'2027-01-01',day:'2026-12-31',revision:3};
const stamp='2027-01-01T11:30:00Z';
const feedback={day:visit.day,visitRevision:3,response:'wrong_date',revision:2,submitted:stamp,
  acknowledged:stamp,resolutionEnabled:true};
const sample={day:visit.day,visitRevision:3,feedbackRevision:2,revision:2,stage:'planned',deadlineGuide:true,
  step:'review',due:'2027-01-02',updated:stamp,today:visit.today};

const pending={state:'pending',date:'2027-01-03',revision:1,updated:stamp};
const plan={...sample,preferredDates:true,dateRequest:pending};

const days=Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2027,0,i+1)).toISOString().slice(0,10),
  confirmed:i===0?1:0,proposed:0,checks:0,plans:i===3?1:0,followups:0}));
const result={role:'farmer',...sample,asOf:stamp,days,requestRevision:pending.revision};

test('Phase 41 orders by other tasks, distance from due date, then date without changing the picker',()=>{
  const full={...plan,dateRequest:dateRequestModel(plan,'farmer')};
  const model=preferredModel(result,full);
  assert.deepEqual(model.suggestions.map(r=>r.date),['2027-01-05','2027-01-06','2027-01-07']);
  assert.equal(model.days[0].count,1);
  assert.equal(preferredOption(model,'2027-01-04',x=>x),'2027-01-04 (1)');
  assert.equal(preferredOption(null,'2027-01-04',x=>x),'2027-01-04');
  for (const lang of ['en','fil','ceb']) {
    const rows=preferredRows(model,full,'2027-01-31',lang,x=>x);
    assert.equal(rows.length,3);
    for(const [i,day] of [plan.due,pending.date,'2027-01-31'].entries())
      assert.ok(rows[i].title.endsWith(day) && !rows[i].title.includes('undefined'));
  }
  const middle={...plan,due:'2027-01-15'};
  const other=preferredModel({...result,due:middle.due},{...middle,dateRequest:dateRequestModel(middle,'farmer')});
  assert.deepEqual(other.suggestions.map(r=>r.date),['2027-01-14','2027-01-16','2027-01-13']);
  assert.equal(days[0].date,visit.today);
  for(const key of ['visitRevision','revision','feedbackRevision','requestRevision'])
    assert.equal(preferredModel({...result,[key]:4},full),null);
  for(const values of [{today:visit.day},{due:visit.today},{preferredDates:false}])
    assert.equal(preferredModel(result,{...full,...values}),null);
  assert.equal(preferredModel(result,{...full,dateRequest:dateRequestModel(plan,'technician')}),null);
});

test('Phase 41 rejects incomplete or private schedules, retaining Phase 38 single-day checks',()=>{
  assert.equal(deadlineData(result,'farmer'),null);
  assert.ok(deadlineData({...result,days:[days[0]]},'farmer'));
  const first=d=>[{...days[0],...d},...days.slice(1)];
  for(const bad of [{role:'technician'},{today:visit.day},{requestRevision:-1},{requestRevision:null},
    {days:days.slice(1)},{days:first({date:days[1].date})},{days:first({checks:1})},
    {days:first({confirmed:-1})},{days:first({followups:1.5})},{due:'2027-02-29'}])
    assert.equal(preferredData({...result,...bad}),null);
  assert.doesNotMatch(JSON.stringify(preferredData({...result,actor:'private',days:first({note:'private'})})),/private/);
});

test('Phase 41 preserves drafts, discards late results and blocks stale confirmations',async()=>{
  let state,release,reads=0,writes=0;
  const ctrl=feedbackController(visit,'farmer',async(signal,body,kind)=>{
    if(body)writes++;
    if(kind==='feedback')return feedback;
    if(kind==='resolution')return plan;
    assert.equal(kind,'resolution/preferred-dates');reads++;
    return new Promise(resolve=>{release=resolve;});
  },s=>{state=s;},()=>{});
  await ctrl.refresh();assert.equal(reads,0);
  ctrl.selectPreferred(visit.today);const confirm=ctrl.prepareDateRequest('request');
  const loading=ctrl.comparePreferred();await ctrl.comparePreferred();assert.equal(reads,1);
  release({...result,requestRevision:5});await loading;
  assert.equal(state.comparisonNotice,'stale');assert.equal(state.preferred,visit.today);
  assert.equal(ctrl.prepareDateRequest('request'),null);await confirm();assert.equal(writes,0);
  await ctrl.refresh();const pendingRead=ctrl.comparePreferred();await ctrl.refresh();release(result);await pendingRead;
  assert.equal(state.comparison,null);
  const saving=ctrl.comparePreferred();ctrl.selectPreferred(visit.today);release(result);await saving;
  assert.equal(state.preferred,visit.today);assert.equal(state.comparison.suggestions.length,3);
  assert.equal(writes,0);ctrl.dispose();
});

test('Phase 41 keeps comparison read-only, farmer-only and flag-dependent on both API paths',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS',
    'WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES']
    .map(key=>['CROPWATCH_FIELDLENS_'+key,'1']));
  assert.equal(readConfig(flags).fieldLensPreferredDates,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensPreferredDates,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  let params,error,alerts=0;
  const service={async rpc(name,args){
    if(name==='cw_fieldlens_visit_resolution')return {data:sample};
    if(name==='cw_fieldlens_date_request')return {data:plan};
    assert.equal(name,'cw_fieldlens_preferred_dates');params=args;
    if(error)return {error:{code:error,message:'private'}};
    return {data:{...result,actor:'private'}};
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
      roles:['technician','farmer','administrator'],dateRequests:true,preferredDates:root!=='/off',plans:true,
    });
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile','/off']){
    error=null;
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit/resolution';
    const get=(role='farmer',path='/preferred-dates',method='GET')=>fetch(url+path,{method,headers:{role}});
    const on=root!=='/off';
    assert.equal((await (await get('farmer','')).json()).preferredDates,on?true:undefined);
    assert.equal((await (await get('technician','')).json()).preferredDates,undefined);
    assert.equal((await get('farmer','/preferred-dates','PUT')).status,404);
    if(!on){assert.equal((await get()).status,404);continue;}
    assert.equal((await get('')).status,401);
    for(const role of ['technician','administrator'])assert.equal((await get(role)).status,403);
    assert.equal((await get('farmer','/preferred-dates?actor=x')).status,422);
    const response=await get();assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(await response.json(),preferredData(result));
    assert.deepEqual(params,{p_actor:actor,p_session:session,p_case:id,plans:true});
    for(const [code,status] of [['42501',403],['XX000',503]]){
      error=code;const r=await get();assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/private/);
      assert.ok((await (await get('farmer','')).json()).dateRequest);
    }
  }
  assert.equal(alerts,0);
});
