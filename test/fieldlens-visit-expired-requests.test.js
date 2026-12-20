import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readConfig} from '../src/config.js';
import {priorityCopy,dateInboxModel} from '../public/assets/fieldlens-priorities.js';
import {dateRequestModel,dateRequestBody,dateRequestCopy,dateRequestPrompt,expiredText,
  recoveryOptions,recoveryLabel,alternativeOption} from '../public/assets/fieldlens-date-request.js';
import {preferredModel} from '../public/assets/fieldlens-preferred-dates.js';

const plan={stage:'planned',today:'2028-03-01',due:'2028-03-04',dateReview:true,expiredRequests:true,
  deadlineGuide:true,dateAlternative:true,preferredDates:true,visitRevision:4,feedbackRevision:3,revision:2,
  dateRequest:{state:'pending',revision:5,date:'2028-02-28',updated:'2028-02-26T16:00:00Z'},
  previousDecline:{date:'2028-03-02',declinedAt:'2028-02-26T15:00:00Z'}};
const days=Array.from({length:31},(_,i)=>({date:new Date(Date.parse(plan.today)+i*86400000).toISOString().slice(0,10),
  confirmed:i===0?4:i===2?1:0,plans:0,checks:0,followups:0,proposed:0}));
const schedule={...plan,role:'farmer',requestRevision:5,days,asOf:'2028-02-29T16:00:00Z'};
const date=d=>d;
const roles=['farmer','technician','administrator'];

test('Phase 48 requires the preceding review chain and an explicit flag',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensExpiredRequests,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensExpiredRequests,false);
  delete flags.CROPWATCH_FIELDLENS_EXPIRED_REQUESTS;
  assert.equal(readConfig(flags).fieldLensDateReview,true);
  assert.equal(readConfig(flags).fieldLensExpiredRequests,false);
});

test('Phase 48 counts calendar days since expiry independently of wait age, only while pending',()=>{
  for(const role of roles) {
    const item=dateRequestModel(plan,role);
    assert.equal(item.elapsed,2);
    assert.equal(item.timing.days,3);
    assert.equal(item.accept,false);
    for(const change of [{dateReview:false},{expiredRequests:'true'},{expiredRequests:undefined},
      {dateRequest:{...plan.dateRequest,state:'kept'}},{dateRequest:{...plan.dateRequest,date:plan.today}}])
      assert.equal(dateRequestModel({...plan,...change},role).elapsed,undefined);
    assert.equal(dateRequestModel({...plan,today:'2028-02-29'},role).elapsed,1);
  }
});

test('Phase 48 ranks eligible dates before the deadline, then by own tasks and date, without rewriting the picker',()=>{
  const farmer=dateRequestModel(plan,'farmer'),tech=dateRequestModel(plan,'technician');
  const result=preferredModel(schedule,{...plan,dateRequest:farmer});
  const ordered=['2028-03-03','2028-03-01','2028-03-05'];
  assert.deepEqual(result.suggestions.map(d=>d.date),ordered);
  assert.deepEqual(recoveryOptions(tech,result.days,plan.due),result.suggestions);
  assert.deepEqual(result.days.map(x=>x.date),days.map(x=>x.date));
  assert.equal(tech.choices.includes(plan.previousDecline.date),true);
  assert.equal(tech.choices.includes(plan.due),false);
  assert.equal(alternativeOption(tech,{best:days[0],days:result.days}),null);
  assert.deepEqual(recoveryOptions(dateRequestModel(plan,'administrator'),result.days,plan.due),[]);
  for(const change of [{today:'2028-02-29'},{due:plan.today}]) {
    const other={...plan,...change};
    assert.ok(!recoveryOptions(dateRequestModel(other,'technician'),result.days,other.due).some(d=>d.date===other.due));
  }
  const overdue={...plan,due:'2028-02-29'};
  assert.deepEqual(recoveryOptions(dateRequestModel(overdue,'technician'),result.days,overdue.due).map(x=>x.date),
    ['2028-03-04','2028-03-05','2028-03-06']);
  for(const key of ['revision','visitRevision','feedbackRevision','requestRevision'])
    assert.equal(preferredModel({...schedule,[key]:8},{...plan,dateRequest:farmer}),null);
});

test('Phase 48 retains confirmation, revision checks, deadline, previous decline and manual choices',()=>{
  for(const role of roles)for(const lang of ['en','fil','ceb']) {
    const c=dateRequestCopy(lang),item=dateRequestModel(plan,role),m={...plan,dateRequest:item};
    assert.ok(expiredText(1,c) && expiredText(2,c).includes('2'));
    assert.ok(recoveryLabel(days[0],plan,c).includes(c.today));
    assert.equal(recoveryLabel(days[4],plan,c),c.after);
    for(const action of ['withdraw','request','suggest','keep','accept']) {
      const choice=['request','suggest'].includes(action)?plan.previousDecline.date:'';
      const body=dateRequestBody(m,action,choice);
      const allowed=role==='farmer'?['request','withdraw']:role==='technician'?['suggest','keep']:[];
      assert.equal(!!body,allowed.includes(action));
      if(!body) continue;
      assert.equal(body.requestRevision,5);
      assert.equal(body.revision,2);
      const prompt=dateRequestPrompt(c,action,m,choice,date);
      for(const word of [plan.due,item.date,c.confirm,choice])assert.ok(prompt.includes(word));
      if(action==='suggest')assert.ok(prompt.includes(c.repeatWarning));
    }
    assert.equal(dateRequestBody(m,'request',plan.due),null);
    assert.equal(dateRequestBody(m,'suggest',item.date),null);
  }
});

test('Phase 48 Home keeps the earlier decision, link, role privacy and age when a preferred date passes',()=>{
  for(const role of roles)for(const lang of ['en','fil','ceb']) {
    const c=dateRequestCopy(lang);
    const row={id:randomUUID(),ref:'CW-48',state:'pending',due:plan.due,requested:plan.dateRequest.date,
      updated:plan.dateRequest.updated,previousDecline:plan.previousDecline,...(role==='farmer'?{crop:'Corn'}:{})};
    const data={role,today:plan.today,asOf:schedule.asOf,page:1,filter:'expired',expiredRequests:true,
      counts:{pending:1,expired:1,urgent:0,replacements:1,decisions:0},items:[row]};
    const project=d=>dateInboxModel(d,'expired',1,priorityCopy(lang,role),date,role,false,true,true).rows[0];
    const result=project(data),legacy=project({...data,expiredRequests:false});
    assert.ok(result.preference.includes(expiredText(2,c)));
    assert.equal(result.reasons[0].source,'case-visit');
    assert.equal(result.reasons[0].title,role==='farmer'?c.recoverFarmer:role==='technician'?c.recoverTech:c.recoverAdmin);
    assert.equal(result.timing,legacy.timing);
    assert.equal(result.suggestion,legacy.suggestion);
    assert.notEqual(result.preference,legacy.preference);
    if(role==='farmer')assert.throws(()=>project({...data,items:[{...row,crop:'Rice'}]}));
  }
});
