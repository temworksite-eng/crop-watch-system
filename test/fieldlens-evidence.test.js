import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { evidenceSummary } from '../src/routes/fieldlens-evidence.js';
import { evidenceCopy, evidenceExample, evidencePath, evidenceSession, evidenceView } from '../public/assets/fieldlens-evidence.js';

const flags=Object.fromEntries(['REVIEW','COACH','REPLIES','REPLY_ASSISTANT','EVIDENCE']
  .map(name=>['CROPWATCH_FIELDLENS_'+name,'1']));
const config=readConfig(flags);
const active='Under Investigation',waiting='Needs More Information';
const time=hours=>new Date(Date.UTC(2026,10,1,hours)).toISOString();
const request={action_type:'request_info',actor_role:'technician',visibility:'farmer',recent:true,hasText:true,
  created_at:time(0),status_before:active,status_after:waiting,message:'How many rows? When? Send a photo.'};
const answer={action_type:'clarify',actor_role:'farmer',visibility:'farmer',reporter:true,photo:false,
  created_at:time(24),status_before:waiting,status_after:active,message:'Two rows at the private boundary.'};
const cases=n=>Array.from({length:n},(_,i)=>({subject:i+1,investigating:true,actions:[answer,request]}));

test('evidence requires all dependencies and never releases a small group or its complement',()=>{
  assert.equal(config.fieldLensEvidence,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensEvidence,false);
  for(const rows of [[],cases(4),Array(20).fill(cases(1)[0])]){
    assert.deepEqual(evidenceSummary(rows,30),{days:30,state:'limited'});
  }
  const rows=cases(10);
  rows[0].actions=[request];
  rows[1].actions=[{...answer,photo:true},request];
  rows[2].actions.push({...request,created_at:time(-12)});
  const result=evidenceSummary(rows,90);
  assert.equal(result.response,null);
  assert.equal(result.medianHours,null);
  assert.equal(result.withinDay,null);
  assert.equal(result.repeat,null);
  assert.equal(result.gaps.photo,null);
  assert.deepEqual(result.gaps.extent,{n:0,total:9});
  assert.deepEqual(result.gaps.time,{n:9,total:9});
  assert.equal(result.gaps.change,null);
});

test('only matching exchanges count, with exact time boundaries, current gaps and no double pairing',()=>{
  const rows=cases(10);
  for(const [i,row] of rows.entries()){
    row.actions=[{...answer,created_at:time(i<5?24:36),photo:i<5},request];
    if(i<5)row.actions.push({...request,created_at:time(-6)});
  }
  const result=evidenceSummary(rows,365);
  assert.equal(result.medianHours,30);
  assert.deepEqual(result.response,{n:10,total:15});
  assert.deepEqual(result.withinDay,{n:5,total:10});
  assert.deepEqual(result.repeat,{n:5,total:10});
  assert.deepEqual(result.gaps.photo,{n:5,total:10});
  for(const patch of [{reporter:false},{created_at:request.created_at},{visibility:'staff'},{actor_role:'technician'},
    {status_after:'Under Review'},{action_type:'request_info'}]){
    const changed=cases(5).map(row=>({...row,actions:[{...answer,...patch},request]}));
    const summary=evidenceSummary(changed,90);
    assert.deepEqual(summary.response,{n:0,total:5});
    assert.equal(summary.medianHours,null);
    assert.ok(Object.values(summary.gaps).every(x=>x===null));
  }
  const follow=cases(5).map(row=>({...row,actions:[{...request,created_at:time(40)},...row.actions]}));
  const pending=evidenceSummary(follow,90);
  assert.deepEqual(pending.response,{n:5,total:10});
  assert.equal(pending.gaps.time,null);
  for(const row of follow){
    row.actions=[answer,request,{...request,recent:false,created_at:time(-36)}];
    row.investigating=false;
  }
  const closed=evidenceSummary(follow,90);
  assert.deepEqual(closed.repeat,{n:0,total:5});
  assert.equal(closed.gaps.photo,null);
});

test('web and Android share the same private, read-only administrator route with no arbitrary filters',async t=>{
  const actor=randomUUID(),session=randomUUID(),calls=[];
  let failure;
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_evidence');
    calls.push(args);
    return failure?{error:{code:failure,message:'Private database message'}}:{data:cases(8)};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={id:actor,role:req.get('role')};
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.x'};
    req.db={rpc:async name=>({data:name==='cw_case_analytics'?{geography:[],groups:[],counts:{},timing:{}}:[]})};
    next();
  }
  const app=express();
  for(const root of ['/api/mobile','/api','/off']){
    app.use(root,fieldRoutes({...config,fieldLensEvidence:root!=='/off'},auth,{service}));
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const get=(base,path,role='administrator')=>fetch('http://127.0.0.1:'+server.address().port+base+path,
    {headers:role?{role}:{}});
  assert.equal((await get('/off',evidencePath)).status,404);
  assert.equal((await (await get('/off','/analytics')).json()).fieldlensEvidence,undefined);
  for(const base of ['/api','/api/mobile']){
    assert.equal((await (await get(base,'/analytics')).json()).fieldlensEvidence,true);
    assert.equal((await (await get(base,'/analytics','technician')).json()).fieldlensEvidence,undefined);
    const count=calls.length;
    for(const role of ['technician','farmer',''])assert.equal((await get(base,evidencePath,role)).status,role?403:401);
    for(const query of ['?days=1','?days=30&days=90','?farmer=x','?days=90&crop=Rice']){
      assert.equal((await get(base,evidencePath+query)).status,422);
    }
    assert.equal(calls.length,count);
    for(const days of [30,90,365]){
      const response=await get(base,evidencePath+'?days='+days);
      assert.equal(response.status,200);
      assert.match(response.headers.get('cache-control'),/private, no-store/);
      const data=await response.json();
      assert.deepEqual(data,evidenceSummary(cases(8),days));
      assert.deepEqual(calls.at(-1),{p_actor:actor,p_session:session,p_days:days});
      assert.doesNotMatch(JSON.stringify(data),/subject|boundary|created_at|message|actor|private|actions/);
    }
    for(const code of ['42501','unavailable']){
      failure=code;
      const res=await get(base,evidencePath);
      assert.equal(res.status,code==='42501'?403:503);
      assert.doesNotMatch(await res.text(),/Private database message/);
    }
    failure=null;
  }
});

test('dashboard clears stale reads and examples and renders zero and suppressed results distinctly',async()=>{
  let resolve,signal;
  const session=evidenceSession(90,(path,opts)=>new Promise(done=>{resolve=done;signal=opts.signal;}),()=>{});
  const pending=session.run('refresh');
  await session.run('example');
  assert.equal(signal.aborted,true);
  resolve({state:'limited',days:90});
  await pending;
  assert.equal(session.state.example,true);
  for(const lang of ['en','fil','ceb']){
    assert.ok(evidenceCopy(lang).title);
    const v=evidenceView(session.state.data,lang);
    assert.equal(v.gaps[0].value,'0%');
    assert.equal(v.gaps[3].value,'—');
    assert.doesNotMatch(JSON.stringify(v),/NaN|undefined/);
  }
  const stale=session.run('refresh');
  resolve(evidenceExample(30));await stale;
  assert.equal(session.state.failed,true);
  assert.equal(session.state.data,null);
  const invalid=session.run('refresh');
  resolve({...evidenceExample(90),repeat:{n:9,total:10}});
  await invalid;
  assert.equal(session.state.failed,true);
  assert.equal(session.state.data,null);
  const closing=session.run('refresh');
  await session.run('close');
  resolve(evidenceExample(90));await closing;
  assert.equal(session.state.open,false);
  assert.equal(session.state.data,null);
});
