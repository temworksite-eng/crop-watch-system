import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {readConfig} from '../src/config.js';
import {registerDeclinedDates} from '../src/routes/fieldlens-priorities.js';
import {priorityCopy,dateInboxModel,dateInboxCopy,reviewPath} from '../public/assets/fieldlens-priorities.js';

import { requestTiming, reviewText, dateRequestModel, dateRequestCopy, dateRequestBody } from '../public/assets/fieldlens-date-request.js';

const row={id:randomUUID(),ref:'CW-47',due:'2027-01-02',requested:'2027-01-01',
  state:'pending',updated:'2026-12-31T15:30:00Z',previousDecline:{date:'2027-01-01',declinedAt:'2026-12-31T15:00:00Z'}};

test('Phase 47 protects review routes on both APIs, validates flags and limits returned data',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDateReview,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDateReview,false);
  const id=randomUUID(),session=randomUUID(),app=express();
  let args,fail;
  const db={async rpc(name,p){
    assert.equal(name,'cw_fieldlens_date_review');args=p;
    if(fail==='bad')return {data:{}};
    if(fail)return {error:{code:fail,message:'private'}};
    return {data:{role:p.p_role,filter:p.p_filter,page:p.p_page,today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',counts:{pending:16,replacements:16,expired:0,urgent:16,decisions:0,private:true},items:[{...row,previousDecline:{...row.previousDecline,notes:'private'},notes:'private',session}],actor:id}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    next();
  }
  for(const root of ['/api','/api/mobile']){
    const r=express.Router();
    registerDeclinedDates(r,auth,db,['farmer','technician'],true,true);
    app.use(root,r);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  for(const root of ['/api','/api/mobile']){
    const url='http://127.0.0.1:'+server.address().port+root+reviewPath;
    const get=(query='',role='farmer')=>fetch(url+query,{headers:{role}});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await get('','administrator')).status,403);
    assert.equal((await fetch(url,{method:'PUT',headers:{role:'technician'}})).status,404);
    for(const q of ['?filter=all','?filter=mine','?filter=declined','?filter=context','?case=x','?role=farmer','?actor=x','?page=01','?page=0','?page=1000001','?filter=all&filter=farmer'])
      assert.equal((await get(q)).status,422);
    const res=await get('?filter=urgent&page=2','technician');
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/private, no-store/);
    assert.deepEqual(args,{p_actor:id,p_session:session,p_role:'technician',p_filter:'urgent',p_page:2});
    const result=await res.json();assert.deepEqual(result.items,[row]);
    assert.doesNotMatch(JSON.stringify(result),/private|session|actor/);
    for(const [code,status] of [['42501',403],['XX000',503],['bad',503]]){
      fail=code;const error=await get();
      assert.equal(error.status,status);assert.doesNotMatch(await error.text(),/private/);
    }
    fail=null;
  }
});

const snapshot={today:'2027-01-01',asOf:'2026-12-31T16:00:00Z',role:'technician',filter:'urgent',page:1,
  counts:{pending:1,replacements:1,expired:0,urgent:1,decisions:0},items:[row]};
const model=(changes={},role='technician',lang='en',filter='urgent')=>dateInboxModel(
  {...snapshot,role,filter,...changes},filter,1,priorityCopy(lang,role),d=>d,role,false,true,true);

test('Phase 47 distinguishes the last eligible day, overdue plans and Philippine midnight',()=>{
  const timing=(due,requested,updated=row.updated)=>requestTiming(snapshot.today,due,requested,updated);
  assert.deepEqual(timing(row.due,row.requested),{reason:'lastDay',days:1});
  assert.deepEqual(timing('2026-12-31',row.requested,snapshot.asOf),{reason:'lastDay',days:0});
  assert.deepEqual(timing('2027-01-01','2027-01-31'),{reason:'dueNow',days:1});
  assert.deepEqual(timing('2026-12-30','2027-01-02','2026-12-29T17:00:00Z'),{reason:'overduePlan',days:2});
  assert.deepEqual(requestTiming('2028-03-01','2028-03-01','2028-03-02','2028-02-28T15:59:59Z'),
    {reason:'dueNow',days:2});
  assert.equal(timing('2026-12-29','2026-12-30').reason,null);
  assert.equal(timing('2027-01-01','2027-02-01').reason,null);
  assert.equal(timing('2027-01-02','2027-01-03').reason,null);
  assert.equal(timing(row.due,row.requested,'2027-01-02T01:00Z'),null);
});

test('Phase 47 rejects invalid priority, counts, order, times, hidden reports and stale results',()=>{
  for(const changes of [{requested:'2026-12-31'},{requested:'2027-01-03'},{state:'kept'},
      {updated:'2027-01-01T01:00Z'},{updated:'bad'},{due:row.requested}])
    assert.throws(()=>model({items:[{...row,...changes}]}));
  for(const changes of [{urgent:2},{urgent:0},{expired:1},{urgent:null}])
    assert.throws(()=>model({counts:{...snapshot.counts,...changes}}));
  const later={...row,id:randomUUID(),due:'2026-12-30',requested:'2027-01-03'};
  const counts={...snapshot.counts,pending:2,urgent:2,replacements:2};
  assert.throws(()=>model({counts,items:[later,row]}));
  assert.equal(model({counts,items:[row,later]}).rows.length,2);
  for(const crop of ['Rice','  palay','HUMAY'])assert.throws(()=>model({items:[{...row,crop}]},'farmer'));
  assert.throws(()=>dateInboxModel(snapshot,'urgent',1,priorityCopy('en','technician'),d=>d,'technician',false,true));
});

test('Phase 47 keeps request age, earlier declines and manual controls consistent in all roles and languages',()=>{
  const base={stage:'planned',deadlineGuide:true,dateAlternative:true,due:row.due,today:snapshot.today,
    visitRevision:1,feedbackRevision:2,revision:1,previousDecline:row.previousDecline,
    dateRequest:{state:'pending',updated:row.updated,revision:4,date:row.requested}};
  for(const role of ['technician','farmer','administrator'])for(const lang of ['en','fil','ceb']){
    const c=dateRequestCopy(lang),copy=dateInboxCopy(lang);
    const item=dateRequestModel({...base,dateReview:true},role);
    const plain=dateRequestModel(base,role);
    assert.equal(plain.timing,undefined);
    assert.deepEqual({...plain,timing:item.timing},item);
    const text=reviewText(item.timing,c);
    assert.ok(text.includes(c.lastDay) && text.includes(c.sinceYesterday));
    for(const filter of ['urgent','pending','replacements']){
      const result=model({items:[{...row,crop:'Corn'}]},role,lang,filter).rows[0];
      assert.equal(result.timing,text);assert.equal(result.reasons[0].urgent,true);
      assert.ok(result.suggestion.includes(copy.sameDay));
      assert.equal(result.ref.includes('Corn'),role==='farmer');
    }
    assert.equal(!!dateRequestBody({...base,dateRequest:item},'accept'),role==='technician');
    assert.equal(!!dateRequestBody({...base,dateRequest:item},'withdraw'),role==='farmer');
  }
});
