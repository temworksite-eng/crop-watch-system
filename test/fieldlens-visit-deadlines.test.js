import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerWeek } from '../src/routes/fieldlens-priorities.js';
import { priorityCopy, weekModel, weekPath, deadlinePath, readWeek } from '../public/assets/fieldlens-priorities.js';

test('Phase 37 isolates the extended planner and server-selected sources on both API roots',async t=>{
  const flags=Object.fromEntries(['WEEK','REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','VISIT_DEADLINES']
    .map(name=>['CROPWATCH_FIELDLENS_'+name,'1']));
  assert.equal(readConfig(flags).fieldLensVisitDeadlines,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensVisitDeadlines,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const service={async rpc(name,params){
    if(name==='cw_fieldlens_week')return {data:{items:[],days:Array(8).fill({count:0})}};
    assert.equal(name,'cw_fieldlens_visit_deadlines');
    args=params;
    return fail?{error:{code:fail,message:'private'}}:{data:{role:params.p_role,onlyDeadlines:params.only_deadlines,
      offset:params.day_offset,page:params.page_no,items:[],days:Array(8).fill({count:0})}};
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
    registerWeek(router,auth,service,roles,{visits:true,checks:true,plans:false},true,true,roles);
    app.use(path,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile']){
    const get=(search='',role='technician')=>fetch('http://127.0.0.1:'+server.address().port+root+deadlinePath+search,
      {headers:role?{role}:{}});
    assert.equal((await get('',null)).status,401);
    assert.equal((await get('','unknown')).status,403);
    for(const query of ['?day=7','?day=-2','?day=00','?day=0&day=1','?role=administrator','?actor=other','?filter=week','?filter=all&filter=deadlines','?plans=true','?page=0','?page=1000001'])
      assert.equal((await get(query)).status,422);
    for(const role of roles){
      const response=await get('?day=-1&page=2',role);
      assert.match(response.headers.get('cache-control'),/no-store/);
      assert.equal((await response.json()).partial,true);
      assert.deepEqual(args,{p_actor:id,p_session:session,p_role:role,day_offset:-1,page_no:2,
        only_deadlines:false,checks:role!=='farmer',plans:false});
      const filtered=await get('?filter=deadlines',role);
      assert.equal(filtered.status,200);assert.equal((await filtered.json()).partial,false);
      assert.deepEqual(args,{p_actor:id,p_session:session,p_role:role,day_offset:0,page_no:1,
        only_deadlines:true,checks:false,plans:false});
      const legacy=await fetch('http://127.0.0.1:'+server.address().port+root+weekPath+'?filter=deadlines',{headers:{role}});
      assert.equal(legacy.status,422);
    }
    for(const [code,status] of [['42501',403],['XX000',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

test('Phase 37 validates scope, links deadlines to completed visits and keeps appointment details separate',()=>{
  const counts=[1,1,0,0,0,0,0,0];
  const days=counts.map((count,i)=>({date:i===0?null:i===1?'2026-12-31':'2027-01-0'+(i-1),count}));
  const base={today:days[1].date,asOf:'2026-12-30T16:00:00Z',page:1,offset:0,days};
  for(const role of ['farmer','technician','administrator'])for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,role);
    const due={code:'visitDeadline',date:base.today,count:1};
    const other={code:role==='farmer'?'photo':'updateDue',date:base.today,count:1};
    const items=[{id:'A',ref:'CW-1',reasons:[due,other],visitTime:{state:'agreed',slot:13}}];
    const render=(change={},only=false)=>weekModel({...base,items,role,onlyDeadlines:false,...change},0,1,c,d=>d,role,only);
    const row=render().rows[0];
    assert.deepEqual(row.reasons.map(x=>x.source),['case-visit','case-recovery']);
    assert.equal(row.reasons[0].title,[role==='technician'?c.visitDeadline:c.monitorDeadline,c.today,base.today].join(' · '));
    assert.throws(()=>render({role:'other'}));assert.throws(()=>render({onlyDeadlines:true},true));
    assert.throws(()=>render({},null));assert.throws(()=>render({deadlineFallback:true}));
    assert.throws(()=>render({items:[{...items[0],reasons:[{...due,count:2}]}]}));
    const overdue=weekModel({...base,offset:-1,onlyDeadlines:true,role,items:[{...items[0],
      reasons:[{...due,date:'2026-12-30'}]}]},-1,1,c,d=>d,role,true);
    assert.ok(overdue.rows[0].reasons[0].urgent);
  }
});

test('Phase 37 preserves the ordinary planner during outages and never mislabels filtered, aborted or unauthorized reads',async()=>{
  for(const status of [401,403,404,503]){
    const calls=[];
    const read=async path=>{
      calls.push(path);
      if(path.startsWith(deadlinePath))throw Object.assign(new Error('unavailable'),{status});
      return {items:[]};
    };
    const signal=new AbortController().signal;
    await assert.rejects(readWeek(read,-1,2,true,signal));
    assert.deepEqual(calls,[deadlinePath+'?day=-1&page=2&filter=deadlines']);
    if(status===401)await assert.rejects(readWeek(read,0,1,false,signal));
    else assert.equal((await readWeek(read,0,1,false,signal)).deadlineFallback,true);
    await assert.rejects(readWeek(read,0,1,false,{aborted:true}));
    assert.equal(calls.at(-1),deadlinePath+'?day=0&page=1&filter=all');
    assert.deepEqual(await readWeek(read,0,1,null,signal),{items:[]});
    assert.equal(calls.at(-1),weekPath+'?day=0&page=1');
  }
});
