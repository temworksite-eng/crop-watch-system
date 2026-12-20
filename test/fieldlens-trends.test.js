import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { trendsCopy, trendsExample, trendsPath, trendsSession, trendsView, validTrends }
  from '../public/assets/fieldlens-trends.js';

const flags=Object.fromEntries(['REVIEW','COACH','REPLIES','REPLY_ASSISTANT','EVIDENCE','TRENDS']
  .map(name=>['CROPWATCH_FIELDLENS_'+name,'1']));
const config=readConfig(flags);

test('trends have a separate admin-only switch, fixed periods and no raw exports on either API',async t=>{
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensTrends,false);
  const actor=randomUUID(),session=randomUUID(),calls=[];
  let failure=false;
  const service={async rpc(name,args){
    assert.equal(name,'cw_fieldlens_trends');
    calls.push(args);
    if(failure==='reject')throw Error('private');
    if(failure==='extra')return {data:{...trendsExample(30),notes:'private'}};
    if(failure)return {error:{code:failure,message:'private'}};
    return {data:trendsExample(args.p_days)};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={id:actor,role:req.get('role')};
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.x'};
    req.db={rpc:async name=>({data:name==='cw_case_analytics'?{geography:[],groups:[],counts:{},timing:{}}:[]})};
    next();
  }
  const app=express();
  for(const root of ['/api/mobile','/api','/off'])
    app.use(root,fieldRoutes({...config,fieldLensTrends:root!=='/off'},auth,{service}));
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  const get=(base,path,role='administrator')=>fetch('http://127.0.0.1:'+server.address().port+base+path,
    {headers:role?{role}:{}});
  const disabled=await (await get('/off','/analytics')).json();
  assert.equal(disabled.fieldlensEvidence,true);
  assert.equal(disabled.fieldlensTrends,undefined);
  assert.equal((await get('/off',trendsPath)).status,404);
  for(const base of ['/api','/api/mobile']){
    assert.equal((await (await get(base,'/analytics')).json()).fieldlensTrends,true);
    assert.equal((await (await get(base,'/analytics','technician')).json()).fieldlensTrends,undefined);
    assert.equal((await get(base,trendsPath,null)).status,401);
    for(const role of ['technician','farmer'])assert.equal((await get(base,trendsPath,role)).status,403);
    for(const params of ['days=1','days=90&days=90','days=30&area=x','actor=other','before=2026-12-01'])
      assert.equal((await get(base,trendsPath+'?'+params)).status,422);
    for(const days of [30,90,365]){
      const response=await get(base,trendsPath+'?days='+days);
      assert.match(response.headers.get('cache-control'),/no-store/);
      assert.deepEqual(await response.json(),trendsExample(days));
      assert.deepEqual(calls.at(-1),{p_actor:actor,p_session:session,p_days:days});
    }
    for(failure of ['42501','XX000','reject','extra']){
      const res=await get(base,trendsPath+'?days=30');
      assert.equal(res.status,failure==='42501'?403:503);
      assert.doesNotMatch(await res.text(),/private/);
    }
    failure=false;
  }
  assert.equal(calls.length,14);
});

test('trends render inclusive periods, percentage points, hours and withheld pairs in every language',()=>{
  const snapshot=trendsExample(30);
  assert.equal(validTrends(snapshot,30),true);
  for(const lang of ['en','fil','ceb']){
    const c=trendsCopy(lang),view=trendsView(snapshot,c,d=>d);
    assert.deepEqual(view.ranges,['2026-10-02 – 2026-10-31','2026-11-01 – 2026-11-30']);
    assert.deepEqual(view.rows.map(row=>row.change),['+20 '+c.points,'-6.5 '+c.hours,'-5 '+c.points,'-10 '+c.points]);
    const limited=trendsView({...snapshot,reply:null,repeat:null,follow:null},c,d=>d);
    assert.ok(limited.limited && limited.rows.every(row=>row.change===c.hidden));
    const partial=trendsView({...snapshot,reply:null,follow:null},c,d=>d);
    assert.equal(partial.rows[0].values.length,0);
    assert.equal(partial.rows[3].values.length,2);
  }
  for(const patch of [{days:90},{through:'2026-02-29'},{subject:1},{reply:null},{follow:{}},
    {reply:{...snapshot.reply,recent:{n:2,total:45,median:2}}},
    {repeat:{...snapshot.repeat,previous:{n:46,total:50}}},
    {follow:{...snapshot.follow,previous:{n:10,total:22}}},
    {repeat:{...snapshot.repeat,recent:{n:9,total:45,actor:'hidden'}}}])
    assert.equal(validTrends({...snapshot,...patch},30),false);
  const zero=trendsExample(30);
  zero.reply.recent={n:0,total:45,median:null};zero.follow=null;
  assert.equal(validTrends(zero,30),true);
  assert.equal(trendsView(zero,trendsCopy('en'),d=>d).rows[1].values.length,0);
});

test('an old trends read cannot replace examples or outlive the panel',async()=>{
  let complete,signal;
  const session=trendsSession(90,(_,options)=>new Promise(resolve=>{signal=options.signal;complete=resolve;}),()=>{});
  const first=session.run('refresh');
  await session.run('example');assert.ok(signal.aborted);
  complete({});await first;
  assert.deepEqual(session.state.data,trendsExample(90));
  const next=session.run('refresh');
  session.clear();complete(trendsExample(90));await next;
  assert.equal(session.state.data,null);
  assert.equal(session.state.open,false);
});
