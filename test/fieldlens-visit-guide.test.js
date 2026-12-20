import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { canCompareDates, compareVisitDates, visitGuideCopy, visitLoadLabel } from '../public/assets/fieldlens-visits.js';

const today='2026-12-30',asOf='2026-12-29T16:00:00Z';
const days=Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2026,11,30+i)).toISOString().slice(0,10),
  confirmed:i===0?2:0,proposed:i===1?1:0}));

test('Phase 31 keeps preferences separate, counts other visits and fills only valid alternatives',()=>{
  for(const role of ['technician','farmer','administrator']){
    const visit={active:true,state:'proposed',day:today,today,revision:2};
    const snapshot={today,asOf,days,revision:2,role};
    const compare=(changes={},v={})=>compareVisitDates({...snapshot,...changes},{...visit,...v},role);
    const model=compare();
    assert.equal(model.expiresIn,86400000);
    assert.equal(model.current.confirmed,2);
    assert.deepEqual(model.suggestions.map(x=>x.date),['2027-01-01','2027-01-02','2027-01-03']);
    assert.equal(model.alternatives.length,30);
    assert.equal(model.alternatives.at(-1).date,'2027-01-29');
    assert.equal(compare({revision:3}),null);
    assert.equal(compare({},{today:'2026-12-31'}),null);
    assert.equal(canCompareDates({...visit,active:false},role),false);
    assert.equal(canCompareDates({...visit,state:'completed'},role),false);
    if (role!=='farmer') {
      const requested=compare({},{state:'requested',preferred:days[30].date});
      assert.equal(requested.preferred,days[30]);
      assert.equal(requested.current,undefined);
      assert.equal(compare({},{state:'requested',preferred:days[2].date}).suggestions.includes(days[2]),false);
    }
    for(const changes of [{role:'other'},{days:days.slice(1)},{days:[days[1],...days.slice(1)]},
      {days:[{...days[0],confirmed:-1},...days.slice(1)]},{asOf:'2026-12-29T15:59:59Z'}])assert.throws(()=>compare(changes));
    for(const lang of ['en','fil','ceb']){
      const c=visitGuideCopy(lang);
      assert.ok(c.open && c.preferred && c.ideas && c.scope);
      assert.equal(visitLoadLabel(model.current,c,v=>v),today+' · '+c.confirmed+' 2 · '+c.proposed+' 0');
    }
  }
});

test('Phase 31 uses session identity only, rejects overrides and keeps the original visit route independent',async t=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_VISIT_GUIDE:'1'};
  assert.equal(readConfig(flags).fieldLensVisitGuide,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensVisitGuide,false);
  const id=randomUUID(),actor=randomUUID(),session=randomUUID(),app=express();
  let reply;
  const service={async rpc(name,params){
    assert.equal(name,'cw_fieldlens_visit_guide');
    assert.deepEqual(params,{p_actor:actor,p_session:session,p_case:id});
    return reply;
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.db={rpc:async()=>({data:{active:true}})};
    req.actor={id:actor,role:req.get('role')};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for (const prefix of ['/api/mobile','/api','/off']) {
    const router=express.Router();
    registerVisits(router,auth,auth,null,prefix==='/off'?null:service);
    app.use(prefix,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile','/off']){
    const get=(suffix='/dates',role='technician')=>fetch('http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit'+suffix,
      {headers:role?{role}:{}});
    assert.equal((await get('')).status,200);
    if (root==='/off') {assert.equal((await get()).status,404);continue;}
    assert.equal((await get('/dates',null)).status,401);
    for(const key of ['role','actor','technician','day'])assert.equal((await get('/dates?'+key+'=x')).status,422);
    for(const role of ['farmer','technician','administrator']){
      reply={data:{role,revision:1,today,asOf,days:days.map(d=>({...d,notes:'private'})),actor}};
      const r=await get('/dates',role);
      assert.equal(r.status,200);
      assert.match(r.headers.get('cache-control'),/no-store/);
      assert.deepEqual(await r.json(),{role,revision:1,today,asOf,days});
    }
    reply={error:{code:'42501',message:'private'}};
    assert.equal((await get()).status,403);
    reply={data:{role:'farmer',days}};
    assert.equal((await get()).status,503);
  }
});
