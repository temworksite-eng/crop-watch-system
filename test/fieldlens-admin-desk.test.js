import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerAdminDesk } from '../src/routes/fieldlens-priorities.js';
import { priorityCopy, priorityModel, priorityPath } from '../public/assets/fieldlens-priorities.js';

test('both clients use administrator-only, session-scoped priority reads and server flags', async t=>{
  const flags={CROPWATCH_FIELDLENS_ADMIN_DESK:'1',CROPWATCH_FIELDLENS_REVIEW:'1'};
  assert.equal(readConfig(flags).fieldLensAdminDesk,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensAdminDesk,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const service={async rpc(name,params){
    assert.equal(name,'cw_fieldlens_admin_desk');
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
    registerAdminDesk(router,auth,service,{visits:false,checks:false,plans:false});
    app.use(path,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile']){
    const get=(search='',role='administrator')=>fetch('http://127.0.0.1:'+server.address().port+root+'/fieldlens/admin-desk'+search,
      {headers:role?{role}:{}});
    assert.equal((await get('',null)).status,401);
    for(const role of ['farmer','technician'])assert.equal((await get('',role)).status,403);
    for(const query of ['?filter=all','?page=0','?page=1&page=2','?page=1000001','?actor=other','?plans=true'])
      assert.equal((await get(query)).status,422);
    const result=await get('?filter=waiting&page=3');
    assert.match(result.headers.get('cache-control'),/no-store/);
    assert.equal((await result.json()).partial,true);
    assert.deepEqual(args,{p_actor:id,p_session:session,bucket:'waiting',page_no:3,
      visits:false,checks:false,plans:false});
    for(const [code,status] of [['42501',403],['XX000',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

test('Phase 29 office links use the authorized sections and server dates in all three languages',()=>{
  const day='2026-12-20', role='administrator';
  assert.equal(priorityPath(role),'/fieldlens/admin-desk');
  assert.throws(()=>priorityPath('unknown'));
  const base={today:day,asOf:day+'T08:00:00Z',counts:{action:1,waiting:0},page:1,brief:true};
  for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,role);
    const model=(code,date,count=1)=>priorityModel({...base,items:[{id:'A',ref:'CW-1',
      reasons:[{code,date,count}]}]},'action',1,c,v=>v,role);
    for(const [name,codes] of Object.entries({actions:['intake','assign','transfer'],
        recovery:['help','worse','review','updateDue'],investigation:['record','check'],visit:['visit','proposal','reschedule']})){
      for(const code of codes){
        const date=['visit','proposal','record','check','updateDue'].includes(code)?day:null;
        const m=model(code,date), reason=m.rows[0].reasons[0];
        assert.equal(m.brief,false);
        assert.equal(m.hint,c.hint);
        assert.equal(reason.source,'case-'+name);
        assert.ok(c[code] && reason.title.startsWith(c[code]));
        assert.equal(reason.urgent,['help','worse','transfer'].includes(code));
        if(date===day)assert.ok(reason.title.includes(c.today));
      }
    }
    const late=model('check','2026-12-19',2).rows[0].reasons[0];
    assert.ok(late.urgent && late.title.includes(c.past) && late.title.includes('× 2'));
    assert.equal(priorityModel({...base,items:[]},'waiting',1,c,v=>v,role).hint,c.upcoming);
    for(const [code,date] of [['brief',null],['question',null],['__proto__',day],['check',null],['reschedule',day]])
      assert.throws(()=>model(code,date));
    assert.throws(()=>model('visit',day,-1));
    assert.throws(()=>priorityModel({...base,items:[]},'action',1,c,v=>v,role));
    assert.equal(priorityModel({disabled:true},'action',1,c,v=>v,role),null);
  }
});
