import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readConfig} from '../src/config.js';
import {priorityCopy,dateInboxModel} from '../public/assets/fieldlens-priorities.js';
import {dateRequestModel,dateRequestCopy,dateRequestPrompt,dateRequestBody,suggestionTiming}
  from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredRows,preferredCopy,offerRows} from '../public/assets/fieldlens-preferred-dates.js';

const base={stage:'planned',today:'2028-02-28',due:'2028-03-02',deadlineGuide:true,preferredDates:true,
  suggestionCompare:true,canDeclineSuggestion:true,alternative:'2028-02-29',revision:1,visitRevision:3,feedbackRevision:2,
  dateRequest:{state:'kept',date:'2028-03-03',revision:4,updated:'2028-02-27T16:00:00Z'}};
const schedule={...base,role:'farmer',requestRevision:4,asOf:'2028-02-27T16:00:00Z',
  days:Array.from({length:31},(_,i)=>({date:new Date(Date.parse(base.today)+i*86400000).toISOString().slice(0,10),
    proposed:0,confirmed:i===1?2:i===3?1:i===0?4:0,checks:0,plans:0,followups:0}))};
const model=(data=base,role='farmer')=>({...data,dateRequest:dateRequestModel(data,role)});
const roles=['farmer','technician','administrator'];
const date=d=>d;

test('Phase 49 requires the preceding review chain and an explicit flag',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensSuggestionCompare,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensSuggestionCompare,false);
  delete flags.CROPWATCH_FIELDLENS_SUGGESTION_COMPARE;
  assert.equal(readConfig(flags).fieldLensExpiredRequests,true);
  assert.equal(readConfig(flags).fieldLensSuggestionCompare,false);
});

test('Phase 49 compares calendar dates in all roles and languages without exposing tasks in Home',()=>{
  for(const role of roles)for(const lang of ['en','fil','ceb']) {
    const c=dateRequestCopy(lang);
    assert.equal(suggestionTiming('2028-03-01',base.due,c),c.dayBefore);
    assert.equal(suggestionTiming('2028-03-03',base.due,c),c.dayAfter);
    assert.ok(suggestionTiming('2028-03-05',base.due,c).includes('3'));
    const row={id:randomUUID(),ref:'CW-49',due:base.due,state:'kept',requested:base.dateRequest.date,
      updated:base.dateRequest.updated,suggested:base.alternative,...(role==='farmer'?{crop:'Corn'}:{}),plans:4567};
    const data={today:base.today,asOf:schedule.asOf,page:1,role,filter:'available',suggestionCompare:true,
      counts:{available:1,today:0,passed:0},items:[row]};
    const display=d=>dateInboxModel(d,d.filter,1,priorityCopy(lang,role),date,role,true).rows[0];
    const entry=display(data);
    assert.equal(entry.timing,suggestionTiming(base.alternative,base.due,c));
    assert.ok(entry.timing.includes('2'));
    assert.equal(entry.reasons[0].source,'case-visit');
    assert.equal(display({...data,suggestionCompare:false}).timing,undefined);
    assert.equal(display({...data,suggestionCompare:1}).timing,undefined);
    assert.doesNotMatch(JSON.stringify(entry),/plans|checks|followups/);
    if(role==='farmer')assert.throws(()=>display({...data,items:[{...row,crop:'Palay'}]}));
    else assert.deepEqual(offerRows({days:[]},model(base,role),lang,date),[]);
  }
});

test('Phase 49 compares only the matching farmer snapshot and keeps the manual picker intact',()=>{
  const plan=model(),result=preferredModel(schedule,plan);
  assert.deepEqual(result.suggestions.map(x=>x.date),['2028-03-01','2028-02-28','2028-03-04']);
  assert.ok(plan.dateRequest.choices.includes(base.alternative) && plan.dateRequest.choices.includes(base.dateRequest.date));
  assert.equal(plan.dateRequest.choices.includes(plan.due),false);
  assert.equal(preferredRows(result,plan,'','en',date).length,0);
  assert.equal(preferredRows(result,plan,base.alternative,'en',date).length,1);
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang);
    for(const [count,note] of [[0,c.more.replace('{n}','2')],[1,c.oneMore],[2,c.sameLoad],[3,c.oneFewer],[4,c.fewer.replace('{n}','2')]]){
      const data={...schedule,days:schedule.days.map((d,i)=>i===3?{...d,confirmed:count}:d)};
      const rows=offerRows(preferredModel(data,plan),plan,lang,date);
      assert.ok(rows[0].title.includes(base.due) && rows[1].title.includes(base.alternative));
      assert.equal(rows[1].note,note);
    }
  }
  for(const key of ['visitRevision','feedbackRevision','revision','requestRevision'])
    assert.equal(preferredModel({...schedule,[key]:10},plan),null);
  assert.throws(()=>preferredModel({...schedule,role:'technician'},plan));
  assert.throws(()=>preferredModel({...schedule,days:schedule.days.map(d=>({...d,checks:1}))},plan));
});

test('Phase 49 never assumes zero workload for a passed suggestion or a deadline outside the window',()=>{
  for(const field of ['due','alternative']){
    const plan=model({...base,[field]:'2028-02-27'});
    const result=preferredModel({...schedule,due:plan.due},plan);
    const rows=offerRows(result,plan,'en',date);
    assert.equal(rows[field==='due'?0:1].summary,preferredCopy('en').outside);
    assert.equal(rows[1].note,'');
    if(field==='alternative')assert.equal(dateRequestBody(plan,'request',plan.alternative),null);
  }
});

test('Phase 49 leaves decisions manual and disappears on reply, invalid suggestion, new request or rollback',()=>{
  const plan=model(),c=dateRequestCopy('en');
  for(const change of [{suggestionCompare:false},{suggestionCompare:'true'},{alternative:base.due},
    {suggestionReply:{date:base.alternative}},{alternative:null},{dateRequest:{...base.dateRequest,state:'pending'}}])
    assert.equal(model({...base,...change}).dateRequest.suggestionCompare,undefined);
  for(const chosen of [base.alternative,'2028-03-05']){
    const prompt=dateRequestPrompt(c,'request',plan,chosen,date);
    for(const text of [base.due,base.alternative,chosen,c.confirm,suggestionTiming(chosen,base.due,c)])
      assert.ok(prompt.includes(text));
    assert.deepEqual(dateRequestBody(plan,'request',chosen),{action:'request',visitRevision:3,feedbackRevision:2,
      revision:1,requestRevision:4,date:chosen});
    assert.equal(dateRequestBody(plan,'decline',chosen),null);
  }
  assert.equal(dateRequestBody(plan,'decline','').date,base.alternative);
  const old=model({...base,suggestionCompare:false});
  const legacy=preferredModel(schedule,old);
  assert.deepEqual(offerRows(legacy,old,'en',date),[]);
  assert.ok(legacy.suggestions.some(row=>row.date===base.dateRequest.date));
});
