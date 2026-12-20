import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {readConfig} from '../src/config.js';
import {registerDeclinedDates} from '../src/routes/fieldlens-priorities.js';
import {priorityCopy,dateInboxModel,dateInboxCopy,replacementPath} from '../public/assets/fieldlens-priorities.js';

import { attachPreviousDecline } from '../src/routes/fieldlens-date-request.js';
import { alternativeOption, dateRequestModel, dateRequestCopy, dateRequestPrompt, dateRequestBody } from '../public/assets/fieldlens-date-request.js';

const row={id:randomUUID(),ref:'CW-46',due:'2027-01-02',requested:'2026-12-31',
  state:'pending',updated:'2026-12-31T15:30:00Z',previousDecline:{date:'2027-01-01',declinedAt:'2026-12-31T15:00:00Z'}};

test('Phase 46 protects both replacement request routes, validates flags and limits returned data',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensReplacementRequests,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensReplacementRequests,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const db={async rpc(name,p){
    assert.equal(name,'cw_fieldlens_replacement_requests');args=p;
    if(fail==='bad')return {data:{}};
    if(fail)return {error:{code:fail,message:'private'}};
    return {data:{role:p.p_role,filter:p.p_filter,page:p.p_page,today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',counts:{pending:16,replacements:16,expired:16,decisions:0,private:true},items:[{...row,previousDecline:{...row.previousDecline,notes:'private'},notes:'private',session}],actor:id}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const root of ['/api','/api/mobile']){
    const r=express.Router();
    registerDeclinedDates(r,auth,db,['farmer','technician'],true);
    app.use(root,r);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  for(const root of ['/api','/api/mobile']){
    const url='http://127.0.0.1:'+server.address().port+root+replacementPath;
    const get=(query='',role='farmer')=>fetch(url+query,{headers:{role}});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await get('','administrator')).status,403);
    assert.equal((await fetch(url,{method:'PUT',headers:{role:'technician'}})).status,404);
    for(const q of ['?filter=all','?filter=mine','?filter=declined','?filter=context','?case=x','?role=farmer','?actor=x','?page=01','?page=0','?page=1000001','?filter=all&filter=farmer'])
      assert.equal((await get(q)).status,422);
    const res=await get('?filter=replacements&page=2','technician');
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(args,{p_actor:id,p_session:session,p_role:'technician',p_filter:'replacements',p_page:2,p_case:null});
    const result=await res.json();assert.deepEqual(result.items,[row]);
    assert.doesNotMatch(JSON.stringify(result),/private|session|actor/);
    for(const [code,status] of [['42501',403],['XX000',503],['bad',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

const snapshot={today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',role:'technician',filter:'replacements',page:1,
  counts:{pending:1,replacements:1,expired:1,decisions:0},items:[row]};

test('Phase 46 distinguishes an earlier decline from a new preference in each role and language',()=>{
  for(const role of ['technician','administrator','farmer'])for(const lang of ['en','fil','ceb']){
    const c=priorityCopy(lang,role),labels=dateInboxCopy(lang);
    const model=(r,filter='replacements')=>dateInboxModel({...snapshot,role,filter,items:[{...r,crop:'Corn'}]},
      filter,1,c,d=>d,role,false,true);
    const item=model(row).rows[0];
    assert.ok(item.suggestion.includes(labels.previous));
    assert.ok(item.reasons[0].urgent);
    assert.equal(item.ref.includes('Corn'),role==='farmer');
    const same=model({...row,previousDecline:{...row.previousDecline,date:row.requested}});
    assert.ok(same.rows[0].suggestion.includes(labels.sameDay));
    for(const filter of ['pending','expired'])assert.equal(model(row,filter).rows[0].suggestion,item.suggestion);
    for(const change of [{date:row.due},{date:'2027-02-29'},{declinedAt:'2027-01-02T00:00:00Z'}])
      assert.throws(()=>model({...row,previousDecline:{...row.previousDecline,...change}}));
    assert.throws(()=>model({...row,previousDecline:null}));
    assert.throws(()=>model({...row,state:'kept'}));
    assert.throws(()=>model({...row,updated:'2027-01-03T00:00:00Z'}));
  }
});

const base={stage:'planned',deadlineGuide:true,dateAlternative:true,due:row.due,today:snapshot.today,
  visitRevision:1,feedbackRevision:2,revision:1,
  dateRequest:{state:'pending',updated:row.updated,revision:4,date:row.requested}};
test('Phase 46 only attaches current private context, preserving the base request on optional read failure',async()=>{
  const id=randomUUID(),session=randomUUID();
  const req={actor:{role:snapshot.role,id:randomUUID()},authSession:{token:'a.'+Buffer.from(
    JSON.stringify({session_id:session})).toString('base64url')+'.b'}};
  const run=async changes=>{
    const plan=structuredClone(base);
    let args;
    await attachPreviousDecline({rpc:async(name,p)=>{
      args=p;
      if(!changes)throw Error('unavailable');
      return {data:{...snapshot,filter:'context',items:[{...row,id,visitRevision:1,feedbackRevision:2,revision:1,
        requestRevision:4,previousDecline:{...row.previousDecline,private:true},...changes}]}};
    }},req,id,plan);
    assert.equal(args.p_case,id);assert.equal(args.p_session,session);assert.equal(args.p_filter,'context');
    return plan;
  };
  assert.deepEqual((await run({})).previousDecline,row.previousDecline);
  for(const mismatch of [null,{id:randomUUID()},{visitRevision:2},{feedbackRevision:3},{revision:2},
      {requestRevision:5},{state:'kept'},{requested:row.due},{updated:'2026-12-31T15:40:00Z'}])
    assert.deepEqual(await run(mismatch),base);
});

test('Phase 46 avoids a repeated shortcut while preserving deliberate choices and approval rules',()=>{
  const plan={...base,previousDecline:row.previousDecline};
  const item=dateRequestModel(plan,'technician'),old=dateRequestModel(base,'technician');
  const guide={best:true,days:[{date:'2027-01-01',count:0},{date:'2027-01-03',count:1}]};
  assert.equal(alternativeOption(old,guide).date,'2027-01-01');
  assert.equal(alternativeOption(item,guide).date,'2027-01-03');
  assert.equal(item.accept,false);
  const form={...plan,dateRequest:item};
  assert.deepEqual(dateRequestBody(form,'suggest','2027-01-01'),{action:'suggest',date:'2027-01-01',
    visitRevision:1,feedbackRevision:2,revision:1,requestRevision:4});
  for(const lang of ['en','fil','ceb']){
    const c=dateRequestCopy(lang);
    for(const choice of item.choices)
      assert.equal(dateRequestPrompt(c,'suggest',form,choice,d=>d).includes(c.repeatWarning),choice===item.previous.date);
  }
  const same={...plan,dateRequest:{...plan.dateRequest,date:item.previous.date}};
  assert.equal(dateRequestModel(same,'technician').accept,true);
  for(const role of ['administrator','farmer'])assert.equal(dateRequestModel(same,role).suggest,false);
});
