import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {readConfig} from '../src/config.js';
import {registerDateInbox} from '../src/routes/fieldlens-priorities.js';
import {priorityCopy,dateInboxModel,dateInboxCopy,dateInboxPath} from '../public/assets/fieldlens-priorities.js';

const row={id:randomUUID(),ref:'CW-40',due:'2027-01-02',requested:'2026-12-31',
  state:'pending',updated:'2026-12-31T15:00:00Z'};

test('Phase 40 protects both inbox routes, validates flags and limits returned data',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDateInbox,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDateInbox,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const db={async rpc(name,p){
    assert.equal(name,'cw_fieldlens_date_inbox');args=p;
    if(fail==='bad')return {data:{}};
    if(fail)return {error:{code:fail,message:'private'}};
    return {data:{role:p.p_role,filter:p.p_filter,page:p.p_page,today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',counts:{pending:16,expired:1,decisions:0,private:true},items:[{...row,notes:'private',session}],actor:id}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const root of ['/api','/api/mobile']){
    const r=express.Router();
    registerDateInbox(r,auth,db,['farmer','technician']);
    app.use(root,r);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  for(const root of ['/api','/api/mobile']){
    const url='http://127.0.0.1:'+server.address().port+root+dateInboxPath;
    const get=(query='',role='farmer')=>fetch(url+query,{headers:{role}});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await get('','administrator')).status,403);
    assert.equal((await fetch(url,{method:'PUT',headers:{role:'technician'}})).status,404);
    for(const q of ['?filter=all','?filter=mine','?role=farmer','?actor=x','?page=01','?page=0','?page=1000001','?filter=all&filter=farmer'])
      assert.equal((await get(q)).status,422);
    const res=await get('?filter=pending&page=2','technician');
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(args,{p_actor:id,p_session:session,p_role:'technician',p_filter:'pending',p_page:2});
    const result=await res.json();assert.deepEqual(result.items,[row]);
    assert.doesNotMatch(JSON.stringify(result),/private|session|actor/);
    for(const [code,status] of [['42501',403],['XX000',503],['bad',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

const snapshot={today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',role:'technician',filter:'pending',page:1,
  counts:{pending:1,expired:1,decisions:0},items:[row]};

test('Phase 40 distinguishes preferred and official dates, kept deadlines and accepted dates in three languages',()=>{
  for(const role of ['technician','administrator','farmer'])for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,role),labels=dateInboxCopy(lang);
    const model=(filter,item)=>dateInboxModel({...snapshot,role,filter,counts:{...snapshot.counts,decisions:1},
      items:[{...item,crop:'Corn'}]},filter,1,c,d=>d,role);
    const item=model('expired',row).rows[0];
    assert.ok(item.visitDate.includes(row.due));assert.ok(!item.visitDate.includes(c.past));
    assert.ok(item.preference.includes(row.requested));assert.ok(item.preference.includes(labels.expired));
    assert.equal(item.ref.includes('Corn'),role==='farmer');assert.equal(item.reasons[0].source,'case-visit');
    assert.equal(item.reasons[0].urgent,true);
    const kept=model('decisions',{...row,state:'kept'}).rows[0];
    assert.ok(kept.visitDate.includes(row.due));assert.equal(kept.reasons[0].title,labels.kept);
    assert.equal(kept.reasons[0].urgent,false);
    const accepted=model('decisions',{...row,state:'accepted',due:row.requested}).rows[0];
    assert.equal(accepted.preference,undefined);assert.ok(accepted.visitDate.includes(c.past));
    assert.equal(accepted.reasons[0].title,labels.accepted);
  }
});

test('Phase 40 rejects stale pages, duplicate rows, mismatched roles and protected crops',()=>{
  const read=(change={},filter='pending',role='technician')=>
    dateInboxModel({...snapshot,...change},filter,1,priorityCopy('en',role),d=>d,role);
  for(const change of [{filter:'all'},{role:'farmer'},{page:2},{items:[]},{today:'2026-12-31'},
    {asOf:'invalid'},{counts:{pending:1,expired:2,decisions:0}},
    {counts:{pending:2,expired:1,decisions:0},items:[row,row]}])assert.throws(()=>read(change));
  for(const bad of [{due:'2027-02-29'},{requested:row.due},{state:'withdrawn'},{state:'accepted'},
    {state:'kept'},{id:'not a report'},{ref:''},{updated:'invalid'}])assert.throws(()=>read({items:[{...row,...bad}]}));
  for(const crop of ['Rice',' PALAY ','\u00a0Humay',''])assert.throws(()=>read({role:'farmer',items:[{...row,crop}]},'pending','farmer'));
  assert.throws(()=>read({filter:'expired',items:[{...row,requested:snapshot.today}]},'expired'));
  assert.equal(read({counts:{pending:0,expired:0,decisions:0},items:[]}).pages,1);
});
