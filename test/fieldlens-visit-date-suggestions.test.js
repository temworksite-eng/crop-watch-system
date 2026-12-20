import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {readConfig} from '../src/config.js';
import {registerDateInbox} from '../src/routes/fieldlens-priorities.js';
import {priorityCopy,dateInboxModel,dateInboxCopy,suggestionPath} from '../public/assets/fieldlens-priorities.js';

const row={id:randomUUID(),ref:'CW-43',due:'2027-01-02',requested:'2026-12-31',
  state:'kept',suggested:'2027-01-01',updated:'2026-12-31T15:00:00Z'};

test('Phase 43 protects both suggestion routes, validates flags and limits returned data',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDateSuggestions,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDateSuggestions,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const db={async rpc(name,p){
    assert.equal(name,'cw_fieldlens_date_suggestions');args=p;
    if(fail==='bad')return {data:{}};
    if(fail)return {error:{code:fail,message:'private'}};
    return {data:{role:p.p_role,filter:p.p_filter,page:p.p_page,today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',counts:{available:16,today:16,passed:0,private:true},items:[{...row,notes:'private',session}],actor:id}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const root of ['/api','/api/mobile']){
    const r=express.Router();
    registerDateInbox(r,auth,db,['farmer','technician'],true);
    app.use(root,r);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  for(const root of ['/api','/api/mobile']){
    const url='http://127.0.0.1:'+server.address().port+root+suggestionPath;
    const get=(query='',role='farmer')=>fetch(url+query,{headers:{role}});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await get('','administrator')).status,403);
    assert.equal((await fetch(url,{method:'PUT',headers:{role:'technician'}})).status,404);
    for(const q of ['?filter=all','?filter=mine','?filter=pending','?filter=decisions','?role=farmer','?actor=x','?page=01','?page=0','?page=1000001','?filter=all&filter=farmer'])
      assert.equal((await get(q)).status,422);
    const res=await get('?filter=available&page=2','technician');
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(args,{p_actor:id,p_session:session,p_role:'technician',p_filter:'available',p_page:2});
    const result=await res.json();assert.deepEqual(result.items,[row]);
    assert.doesNotMatch(JSON.stringify(result),/private|session|actor/);
    for(const [code,status] of [['42501',403],['XX000',503],['bad',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

const snapshot={today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',role:'technician',filter:'available',page:1,
  counts:{available:1,today:1,passed:1},items:[row]};

test('Phase 43 distinguishes suggestions from requests and official deadlines in all three languages',()=>{
  for(const role of ['technician','administrator','farmer'])for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,role),labels=dateInboxCopy(lang,true);
    const model=(filter,changes={})=>dateInboxModel({...snapshot,role,filter,
      items:[{...row,crop:'Corn',...changes}]},filter,1,c,d=>d,role,true);
    const item=model('available').rows[0];
    assert.ok(item.visitDate.includes(row.due));assert.ok(!item.visitDate.includes(c.past));
    assert.ok(item.preference.includes(row.requested));assert.ok(item.suggestion.includes(row.suggested));
    assert.ok(item.suggestion.includes(labels.today));
    assert.equal(item.ref.includes('Corn'),role==='farmer');
    assert.deepEqual(item.reasons,[{source:'case-visit',title:role==='farmer'?labels.manage:role==='administrator'?labels.view:labels.review,urgent:false}]);
    const passed=model('passed',{suggested:'2026-12-30'}).rows[0];
    assert.ok(passed.suggestion.includes(labels.passed));assert.ok(!passed.visitDate.includes(c.past));
    assert.equal(passed.reasons[0].urgent,true);
    if(role==='farmer')assert.equal(passed.reasons[0].title,labels.another);
    const overdue=model('today',{due:'2026-12-29'}).rows[0];
    assert.ok(overdue.visitDate.includes(c.past));assert.equal(overdue.reasons[0].urgent,true);
  }
});

test('Phase 43 rejects malformed, expired, out-of-scope and protected suggestions',()=>{
  const read=(change={},filter='available',role='technician')=>
    dateInboxModel({...snapshot,...change},filter,1,priorityCopy('en',role),d=>d,role,true);
  for(const change of [{filter:'pending'},{role:'farmer'},{page:2},{items:[]},{today:'2026-12-31'},
    {asOf:'invalid'},{counts:{available:1,today:2,passed:0}},{counts:{available:1,today:0,passed:0}},
    {counts:{available:2,today:2,passed:0},items:[row,row]}])assert.throws(()=>read(change));
  for(const bad of [{suggested:'2027-02-29'},{suggested:row.due},{suggested:row.requested},{suggested:null},
    {suggested:'2026-12-30'},{state:'pending'},{state:'accepted'},{id:'not a report'},{updated:'invalid'}])
    assert.throws(()=>read({items:[{...row,...bad}]}));
  for(const crop of ['Rice',' PALAY ','\u00a0Humay',''])assert.throws(()=>read({role:'farmer',items:[{...row,crop}]},'available','farmer'));
  assert.throws(()=>read({filter:'passed'},'passed'));
  assert.throws(()=>read({filter:'today',items:[{...row,suggested:'2027-01-04'}]},'today'));
  assert.equal(read({counts:{available:0,today:0,passed:0},items:[]}).pages,1);
});
