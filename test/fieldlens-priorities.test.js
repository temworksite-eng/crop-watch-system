import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerPriorities } from '../src/routes/fieldlens-priorities.js';
import { priorityCopy, priorityModel, priorityDelay, priorityReason } from '../public/assets/fieldlens-priorities.js';

test('both clients use technician-only, session-scoped priority reads and server flags', async t=>{
  const flags={CROPWATCH_FIELDLENS_PRIORITIES:'1',CROPWATCH_FIELDLENS_REVIEW:'1'};
  assert.equal(readConfig(flags).fieldLensPriorities,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensPriorities,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const service={async rpc(name,params){
    assert.equal(name,'cw_fieldlens_priorities');
    args=params;
    return fail?{error:{code:fail,message:'private'}}:{data:{items:[],counts:{action:0,waiting:0}}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const path of ['/api/mobile','/api']){
    const router=express.Router();
    registerPriorities(router,auth,service,{visits:true,checks:true,plans:false,replies:true,brief:false});
    app.use(path,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile']){
    const get=(search='',role='technician')=>fetch('http://127.0.0.1:'+server.address().port+root+'/fieldlens/priorities'+search,
      {headers:role?{role}:{}});
    assert.equal((await get('',null)).status,401);
    for(const role of ['administrator','farmer'])assert.equal((await get('',role)).status,403);
    for(const query of ['?filter=all','?page=0','?page=1&page=2','?page=1000001','?actor=other','?plans=true'])
      assert.equal((await get(query)).status,422);
    const result=await get('?filter=waiting&page=3');
    assert.match(result.headers.get('cache-control'),/no-store/);
    assert.equal((await result.json()).partial,true);
    assert.deepEqual(args,{p_actor:id,p_session:session,bucket:'waiting',page_no:3,
      visits:true,checks:true,plans:false,replies:true});
    for(const [code,status] of [['42501',403],['XX000',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

test('priority links, localized reasons, Philippine day rollover and incomplete snapshots',()=>{
  assert.equal(priorityDelay('2026-12-16T15:59:59Z'),2000);
  assert.equal(priorityDelay('2026-12-16T16:00:00Z'),86401000);
  for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang);
    for(const [name,codes] of Object.entries({recovery:['worse','help','updateDue','review'],
      visit:['reschedule','confirm','visit'],investigation:['record','check'],actions:['answerDue','reply']})){
      for(const code of codes){
        const row=priorityReason({code,count:2,date:'2026-12-16'},'2026-12-17',c,v=>v);
        assert.equal(row.source,'case-'+name);
        assert.ok(row.title.includes(c[code]) && row.title.includes(c.past));
        assert.equal(row.urgent,!['answerDue','confirm','updateDue'].includes(code));
      }
    }
  }
  const args=['action',1,priorityCopy('en'),x=>x];
  assert.throws(()=>priorityModel({today:'2026-12-16',asOf:new Date().toISOString(),page:1,
    counts:{action:1,waiting:0},items:[]},...args));
  assert.equal(priorityModel({disabled:true},...args),null);
});
