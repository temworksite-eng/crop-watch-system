import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {readConfig} from '../src/config.js';
import {registerDeclinedDates} from '../src/routes/fieldlens-priorities.js';
import {priorityCopy,declinedModel,declinedCopy,declinedPath} from '../public/assets/fieldlens-priorities.js';

import { preferredModel } from '../public/assets/fieldlens-preferred-dates.js';
import { dateRequestModel } from '../public/assets/fieldlens-date-request.js';

const row={id:randomUUID(),ref:'CW-45',due:'2027-01-02',requested:'2026-12-31',
  suggested:'2027-01-01',declinedAt:'2026-12-31T15:00:00Z'};

test('Phase 45 protects both declined date routes, validates flags and limits returned data',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDeclinedDates,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDeclinedDates,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const db={async rpc(name,p){
    assert.equal(name,'cw_fieldlens_declined_dates');args=p;
    if(fail==='bad')return {data:{}};
    if(fail)return {error:{code:fail,message:'private'}};
    return {data:{role:p.p_role,filter:p.p_filter,page:p.p_page,today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',counts:{declined:16,late:0,soon:16,private:true},items:[{...row,notes:'private',session}],actor:id}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const root of ['/api','/api/mobile']){
    const r=express.Router();
    registerDeclinedDates(r,auth,db,['farmer','technician']);
    app.use(root,r);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  for(const root of ['/api','/api/mobile']){
    const url='http://127.0.0.1:'+server.address().port+root+declinedPath;
    const get=(query='',role='farmer')=>fetch(url+query,{headers:{role}});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await get('','administrator')).status,403);
    assert.equal((await fetch(url,{method:'PUT',headers:{role:'technician'}})).status,404);
    for(const q of ['?filter=all','?filter=mine','?filter=pending','?filter=decisions','?role=farmer','?actor=x','?page=01','?page=0','?page=1000001','?filter=all&filter=farmer'])
      assert.equal((await get(q)).status,422);
    const res=await get('?filter=declined&page=2','technician');
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(args,{p_actor:id,p_session:session,p_role:'technician',p_filter:'declined',p_page:2});
    const result=await res.json();assert.deepEqual(result.items,[row]);
    assert.doesNotMatch(JSON.stringify(result),/private|session|actor/);
    for(const [code,status] of [['42501',403],['XX000',503],['bad',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

const snapshot={today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',role:'technician',filter:'declined',page:1,
  counts:{declined:1,late:0,soon:1},items:[row]};

test('Phase 45 marks overdue deadlines independently of the declined date for each role and language',()=>{
  for(const role of ['technician','administrator','farmer'])for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,role),labels=declinedCopy(lang);
    const model=(filter,changes={},late=0)=>declinedModel({...snapshot,role,filter,
      counts:{declined:1,late,soon:1-late},items:[{...row,crop:'Corn',...changes}]},filter,1,c,d=>d,role);
    const item=model('declined',{suggested:'2026-12-25'}).rows[0];
    assert.ok(item.visitDate.includes(row.due));assert.ok(!item.visitDate.includes(c.past));
    assert.ok(item.preference.includes(row.requested));assert.ok(item.suggestion.includes('2026-12-25'));
    assert.ok(item.changed.includes(row.declinedAt));
    assert.equal(item.ref.includes('Corn'),role==='farmer');
    assert.deepEqual(item.reasons,[{source:'case-visit',title:role==='farmer'?labels.manage:role==='administrator'?labels.view:labels.review,urgent:false}]);
    const late=model('late',{due:'2026-12-30'},1).rows[0];
    assert.ok(late.visitDate.includes(c.past));assert.equal(late.reasons[0].urgent,true);
    assert.ok(model('soon',{due:'2027-01-07'}).rows.length);
    assert.throws(()=>model('soon',{due:'2027-01-08'}));
  }
});

test('Phase 45 rejects private, stale, inconsistent and protected inbox rows',()=>{
  const read=(change={},role='technician')=>declinedModel({...snapshot,...change},'declined',1,priorityCopy('en',role),d=>d,role);
  for(const change of [{filter:'available'},{role:'farmer'},{page:2},{items:[]},{today:'2026-12-31'},
    {counts:{declined:1,late:1,soon:1}},{counts:{declined:1,late:0,soon:0}},
    {counts:{declined:2,late:0,soon:2},items:[row,row]}])assert.throws(()=>read(change));
  for(const bad of [{suggested:'2027-02-29'},{suggested:row.due},{suggested:row.requested},{requested:row.due},
    {id:'not a report'},{declinedAt:'invalid'},{declinedAt:'2027-01-01T00:15:00Z'}])
    assert.throws(()=>read({items:[{...row,...bad}]}));
  for(const crop of ['Rice',' PALAY ','\u00a0Humay',''])assert.throws(()=>read({role:'farmer',items:[{...row,crop}]},'farmer'));
  assert.equal(read({counts:{declined:0,late:0,soon:0},items:[]}).pages,1);
});

test('Phase 45 excludes attempted dates from recommendations only and keeps all eligible manual options',()=>{
  const {today,asOf}=snapshot;
  const days=Array.from({length:31},(_,i)=>({date:new Date(Date.parse(today)+i*86400000).toISOString().slice(0,10),
    confirmed:i===4?3:0,proposed:0,checks:0,plans:0,followups:0}));
  const data={today,asOf,role:'farmer',visitRevision:1,feedbackRevision:2,revision:3,requestRevision:3,due:days[1].date,days};
  const plan={...data,stage:'planned',preferredDates:true,deadlineGuide:true,
    dateRequest:{state:'kept',date:days[0].date,revision:3,updated:asOf},
    suggestionReply:{date:days[2].date,declinedAt:asOf}};
  const view=freshDates=>({...plan,dateRequest:dateRequestModel({...plan,freshDates},'farmer')});
  const active=view(true),result=preferredModel(data,active);
  assert.equal(result.fresh,true);
  assert.deepEqual(result.suggestions.map(x=>x.date),[3,5,6].map(n=>days[n].date));
  assert.ok(active.dateRequest.choices.includes(days[0].date) && active.dateRequest.choices.includes(days[2].date));
  assert.deepEqual(preferredModel(data,view(false)).suggestions.map(x=>x.date),[0,2,3].map(n=>days[n].date));
  assert.equal(preferredModel({...data,requestRevision:4},active),null);
});
