import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {readConfig} from '../src/config.js';
import {registerVisitTasks} from '../src/routes/fieldlens-priorities.js';
import {priorityCopy,visitTaskModel,visitTaskCopy,visitTasksPath} from '../public/assets/fieldlens-priorities.js';

test('Phase 36 requires both visit workflows and restricts reads to enabled Home roles',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensVisitTasks,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensVisitTasks,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const db={async rpc(name,p){
    assert.equal(name,'cw_fieldlens_visit_tasks');args=p;
    if(fail)return {error:{code:fail,message:'private'}};
    return {data:{role:p.p_role,filter:p.p_filter,page:p.p_page,counts:{},items:[]}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const root of ['/api','/api/mobile']){
    const r=express.Router();
    registerVisitTasks(r,auth,db,['farmer','technician']);
    app.use(root,r);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  for(const root of ['/api','/api/mobile']){
    const url='http://127.0.0.1:'+server.address().port+root+visitTasksPath;
    const get=(query='',role='farmer')=>fetch(url+query,{headers:{role}});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await get('','administrator')).status,403);
    assert.equal((await fetch(url,{method:'PUT',headers:{role:'technician'}})).status,404);
    for(const q of ['?filter=mine','?role=farmer','?actor=x','?page=01','?page=0','?page=1000001','?filter=all&filter=farmer'])
      assert.equal((await get(q)).status,422);
    const res=await get('?filter=technician&page=2');
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(args,{p_actor:id,p_session:session,p_role:'farmer',p_filter:'technician',p_page:2});
    for(const [code,status] of [['42501',403],['XX000',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

test('Phase 36 labels the next participant and uses the Philippine deadline in all three languages',()=>{
  const items=['planned','reopened','pending','open','reported'].map(stage=>({
    id:randomUUID(),ref:'CW-7',day:'2026-12-29',crop:'Corn',stage,due:stage==='planned'?'2026-12-31':null}));
  const data={asOf:'2026-12-31T16:00:00Z',today:'2027-01-01',counts:{all:5,technician:4,farmer:1,overdue:1},items,filter:'all',page:1};
  for(const lang of ['en','fil','ceb'])for(const role of ['farmer','technician','administrator']){
    const t=visitTaskCopy(lang,role),c=priorityCopy(lang,role);
    const render=change=>visitTaskModel({...data,role,...change},'all',1,c,d=>d,role);
    const {rows}=render();
    assert.equal(rows[0].reasons[0].urgent,true);
    assert.ok(rows[0].reasons[0].title.includes(c.past));
    assert.equal(rows[2].reasons[0].title,role==='technician'?t.review:t.pending);
    assert.equal(rows[4].reasons[0].title,role==='farmer'?t.confirm:t.reported);
    assert.ok(rows.every(row=>row.reasons[0].source==='case-visit'));
    for(const change of [{role:'other'},{today:'2026-12-31'},{page:2},{filter:'farmer'},{items:[]},
      {counts:{...data.counts,overdue:5}},{items:items.map(x=>({...x,id:items[0].id}))}])
      assert.throws(()=>render(change));
    for(const change of [{stage:'resolved'},{id:'../admin'},{due:'2026-02-29'},{day:'2027-01-02'},
      ...(role==='farmer'?[{crop:' Humay '}]:[])])
      assert.throws(()=>render({items:[{...items[0],...change},...items.slice(1)]}));
    assert.throws(()=>visitTaskModel({...data,role,filter:'farmer',items:[items[1]]},'farmer',1,c,d=>d,role));
  }
});
