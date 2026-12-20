import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerFarmerActions } from '../src/routes/fieldlens-priorities.js';
import { priorityCopy, priorityModel, farmerActionsPath } from '../public/assets/fieldlens-priorities.js';

test('both clients use farmer-only, session-scoped priority reads and server flags', async t=>{
  const flags={CROPWATCH_FIELDLENS_NEXT_STEPS:'1',CROPWATCH_FIELDLENS_FARMER_ACTIONS:'1',CROPWATCH_FIELDLENS_REVIEW:'1'};
  assert.equal(readConfig(flags).fieldLensFarmerActions,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensFarmerActions,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const service={async rpc(name,params){
    assert.equal(name,'cw_fieldlens_farmer_actions');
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
    registerFarmerActions(router,auth,service,{visits:false,plans:false});
    app.use(path,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile']){
    const get=(search='',role='farmer')=>fetch('http://127.0.0.1:'+server.address().port+root+farmerActionsPath+search,
      {headers:role?{role}:{}});
    assert.equal((await get('',null)).status,401);
    for(const role of ['administrator','technician'])assert.equal((await get('',role)).status,403);
    for(const query of ['?filter=all','?page=0','?page=1&page=2','?page=1000001','?actor=other','?plans=true'])
      assert.equal((await get(query)).status,422);
    const result=await get('?filter=waiting&page=3');
    assert.match(result.headers.get('cache-control'),/no-store/);
    assert.equal((await result.json()).partial,true);
    assert.deepEqual(args,{p_actor:id,p_session:session,bucket:'waiting',page_no:3,
      visits:false,plans:false});
    for(const [code,status] of [['42501',403],['XX000',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

test('Phase 28 links only to farmer controls and never to staff tools',()=>{
  const day='2026-12-20';
  const base={today:day,asOf:day+'T08:00:00Z',counts:{action:1,waiting:0},page:1,brief:true};
  for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,'farmer');
    const model=(code,date)=>priorityModel({...base,items:[{id:'A',ref:'CW-1',crop:'Corn',
      reasons:[{code,date}]}]},'action',1,c,v=>v,'farmer');
    for(const [name,codes] of Object.entries({actions:['question'],recovery:['count','photo','spread','compare','submitted'],
        visit:['confirmed','newDate','missed','proposal']})){
      for(const code of codes){
        const date=['question','newDate','submitted'].includes(code)?null:code==='missed'?'2026-12-19':day;
        const m=model(code,date), row=m.rows[0], reason=row.reasons[0];
        assert.equal(m.brief,false);
        assert.equal(row.ref,'Corn · CW-1');
        assert.equal(reason.source,'case-'+name);
        assert.ok(c[code] && reason.title.startsWith(c[code]));
        assert.equal(reason.urgent,['question','missed'].includes(code));
        if(date===day)assert.ok(reason.title.includes(c.today));
      }
    }
    for(const [code,date] of [['brief',null],['record',day],['__proto__',day],['photo',null],['newDate',day]])
      assert.throws(()=>model(code,date));
    assert.throws(()=>priorityModel({...base,items:[]},'action',1,c,v=>v,'farmer'));
    assert.equal(priorityModel({disabled:true},'action',1,c,v=>v,'farmer'),null);
  }
});
