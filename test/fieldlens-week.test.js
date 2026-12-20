import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerWeek } from '../src/routes/fieldlens-priorities.js';
import { priorityCopy, weekModel, weekPath } from '../public/assets/fieldlens-priorities.js';

test('Phase 30 planner uses only server roles, sessions and sources on both API roots',async t=>{
  const flags={CROPWATCH_FIELDLENS_WEEK:'1',CROPWATCH_FIELDLENS_REVIEW:'1'};
  assert.equal(readConfig(flags).fieldLensWeek,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensWeek,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const service={async rpc(name,params){
    assert.equal(name,'cw_fieldlens_week');
    args=params;
    return fail?{error:{code:fail,message:'private'}}:{data:{items:[],days:Array(8).fill({count:0})}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  const roles=['farmer','technician','administrator'];
  for(const path of ['/api/mobile','/api']){
    const router=express.Router();
    registerWeek(router,auth,service,roles,{visits:true,checks:true,plans:false});
    app.use(path,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile']){
    const get=(search='',role='technician')=>fetch('http://127.0.0.1:'+server.address().port+root+weekPath+search,
      {headers:role?{role}:{}});
    assert.equal((await get('',null)).status,401);
    assert.equal((await get('','unknown')).status,403);
    for(const query of ['?day=7','?day=-2','?day=00','?day=0&day=1','?role=administrator','?actor=other','?plans=true','?page=0','?page=1000001'])
      assert.equal((await get(query)).status,422);
    for(const role of roles){
      const response=await get('?day=-1&page=2',role);
      assert.match(response.headers.get('cache-control'),/no-store/);
      assert.equal((await response.json()).partial,true);
      assert.deepEqual(args,{p_actor:id,p_session:session,p_role:role,day_offset:-1,page_no:2,
        visits:true,checks:role!=='farmer',plans:false});
    }
    for(const [code,status] of [['42501',403],['XX000',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

test('Phase 30 calendar crosses years in Manila and rejects partial, wrong-day and staff-only farmer rows',()=>{
  const dates=[null,'2026-12-31','2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05','2027-01-06'];
  const days=dates.map((date,i)=>({date,count:i===2?1:0}));
  const snapshot={today:dates[1],asOf:'2026-12-30T16:00:00Z',days,page:1,offset:1,
    items:[{id:'A',ref:'CW-1',reasons:[{code:'proposal',date:dates[2],count:1}]}]};
  for(const lang of ['en','fil','ceb']){
    for(const role of ['farmer','technician','administrator']){
      const c=priorityCopy(lang,role);
      const reason=role==='technician'?'confirm':'proposal';
      const render=(code=reason,overrides={})=>weekModel({...snapshot,items:[{id:'A',ref:'CW-1',
        reasons:[{code,date:dates[2],count:1}]}],...overrides},1,1,c,v=>v,role);
      const model=render();
      assert.equal(model.heading,dates[2]);
      assert.equal(model.cells[2].label,c.weekdays.split(' ')[5]+' 1 (1)');
      assert.equal(model.rows[0].reasons[0].source,'case-visit');
      assert.equal(model.brief,false);
      assert.throws(()=>render('help'));
      assert.throws(()=>render('constructor'));
      if(role==='farmer')assert.throws(()=>render('check'));
      for(const change of [{days:days.slice(1)},{today:dates[2]},{offset:2},{items:[]},{page:2},
        {items:[{id:'A',ref:'CW-1',reasons:[{code:reason,date:dates[1],count:1}]}]}])
        assert.throws(()=>render(reason,change));
    }
  }
});
