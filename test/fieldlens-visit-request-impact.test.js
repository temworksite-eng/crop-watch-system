import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readConfig} from '../src/config.js';
import {priorityCopy,dateInboxModel} from '../public/assets/fieldlens-priorities.js';
import {dateRequestModel,dateRequestBody,dateRequestCopy,suggestionTiming} from '../public/assets/fieldlens-date-request.js';
import {preferredCopy,preferredModel,requestImpact,impactPrompt} from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const data={stage:'planned',today:'2028-02-28',due:'2028-03-02',deadlineGuide:true,preferredDates:true,
  requestImpact:true,dateAlternative:true,dateReview:true,revision:1,visitRevision:3,feedbackRevision:2,
  dateRequest:{state:'pending',date:'2028-02-29',revision:4,updated:'2028-02-27T16:00:00Z'}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const format=d=>d;
const day=i=>new Date(Date.parse(data.today)+86400000*i).toISOString().slice(0,10);
const schedule=role=>({...data,role,asOf:data.dateRequest.updated,requestRevision:4,
  days:Array.from({length:31},(_,i)=>({date:day(i),confirmed:i===1?2:0,proposed:i===2?1:0,
    checks:role==='technician' && i===3?3:0,plans:0,followups:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(followup,preferred='',lang='en',extra={})=>requestImpact({followup,preferred,comparison,guide,...extra},lang,format);

test('Phase 50 has an independent flag after the complete review chain',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensRequestImpact,true);
  for(const k of Object.keys(flags))assert.equal(readConfig({...flags,[k]:'0'}).fieldLensRequestImpact,false);
  delete flags.CROPWATCH_FIELDLENS_REQUEST_IMPACT;
  assert.equal(readConfig(flags).fieldLensSuggestionCompare,true);
  assert.equal(readConfig(flags).fieldLensRequestImpact,false);
});

test('Phase 50 uses the actor’s own comparison only, with calendar timing in three languages',()=>{
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang);
    const f=view(farmer,'',lang),t=view(tech,'',lang),admin=view(make('administrator'),'',lang);
    for(const result of [f,t,admin]){
      assert.ok(result.from.includes(day(3)) && result.to.includes(day(1)));
      assert.equal(result.timing,dateRequestCopy(lang).daysBefore.replace('{n}','2'));
    }
    assert.equal(f.workload,c.workload+' · 0 → 2');
    assert.equal(f.warning,c.visitCheck);
    assert.equal(f.difference,c.more.replace('{n}','2'));
    assert.equal(t.workload,c.workload+' · 3 → 2');
    assert.equal(t.difference,c.oneFewer);
    assert.equal(view(tech,day(2),lang).title,c.proposal);
    assert.equal(view(farmer,day(2),lang).warning,c.proposalCheck);
    for(const minimal of [admin,view(farmer,'',lang,{comparison:null}),view(tech,'',lang,{guide:null})]){
      assert.equal(minimal.workload+minimal.difference+minimal.warning,'');
    }
  }
});

test('Phase 50 bounds and unknown workload are safe across the Philippine approval window',()=>{
  for(const role of ['technician','farmer','administrator'])for(const i of [-1,0,1,2,4,5,30,31]){
    const plan=make(role,{...data,dateRequest:{...data.dateRequest,date:day(i)}});
    const result=view(plan);
    if(i<0 || i>30)assert.equal(result,null);
    else assert.equal(result.timing,suggestionTiming(day(i),data.due,dateRequestCopy('en')));
  }
  for(const date of [day(-1),day(31)]){
    const plan=make('farmer',{...data,due:date});
    const cmp=preferredModel({...schedule('farmer'),due:date},plan);
    assert.ok(view(plan,'','en',{comparison:cmp}).difference.includes(preferredCopy('en').outside));
    assert.equal(view(farmer,date),null);
  }
  for(const extra of [{comparisonNotice:'stale'},{guideNotice:'stale'}])assert.equal(view(farmer,'','en',extra),null);
  for(const flag of [undefined,'true',1,false])assert.equal(view(make('farmer',{...data,requestImpact:flag})),null);
  assert.equal(view(make('administrator'),day(2)),null);
  assert.equal(view(tech,data.due),null);
  assert.equal(view(make('farmer',{...data,dateRequest:{...data.dateRequest,state:'accepted',date:data.due}})),null);
});

test('Phase 50 keeps earlier suggestion, decline and approval rules and never sends counts',()=>{
  const offer=make('farmer',{...data,dateRequest:{...data.dateRequest,state:'kept'},alternative:day(2),
    canDeclineSuggestion:true,suggestionCompare:true});
  const declined=make('technician',{...data,previousDecline:{date:day(2),declinedAt:data.dateRequest.updated}});
  assert.equal(view(offer),null);
  for(const [plan,action,chosen] of [[offer,'request',day(5)],[tech,'accept',''],[declined,'suggest',day(2)]]){
    const preview=view(plan,chosen);
    const prompt=impactPrompt(plan,chosen,action,preview,'en',format);
    for (const value of [preview.from,preview.to,preview.timing,preview.workload]) assert.ok(prompt.includes(value));
    if(plan===offer) assert.ok(prompt.includes(offer.alternative));
    if(plan===declined) assert.ok(prompt.includes(dateRequestCopy('en').repeatWarning));
    assert.deepEqual(dateRequestBody(plan,action,chosen),{action,visitRevision:3,feedbackRevision:2,
      revision:1,requestRevision:4,...(chosen?{date:chosen}:{})});
  }
  for(const [plan,action] of [[offer,'decline'],[tech,'keep'],[farmer,'withdraw']]){
    assert.ok(!impactPrompt(plan,'',action,view(plan),'en',format).includes('New deadline'));
  }
});

test('Phase 50 pending and review lists preserve wait time, scope and rice exclusions',()=>{
  for (const role of ['farmer','technician','administrator']){
    const row={id:randomUUID(),ref:'CW-50',due:data.due,state:'pending',requested:data.today,
      updated:data.dateRequest.updated,...(role==='farmer'?{crop:'Corn'}:{}),confirmed:4321};
    const payload={today:data.today,asOf:row.updated,page:1,role,filter:'urgent',requestImpact:true,
      counts:{pending:1,expired:0,decisions:0,replacements:0,urgent:1},items:[row]};
    const show=options=>dateInboxModel({...payload,...options},'urgent',1,priorityCopy('en',role),
      format,role,false,true,true).rows[0];
    assert.match(show({}).preference,/3 days before deadline/);
    assert.match(show({}).timing,/Last day to approve/);
    assert.doesNotMatch(JSON.stringify(show({})),/4321|confirmed|workload/);
    for(const flag of ['true',false,undefined])assert.doesNotMatch(show({requestImpact:flag}).preference,/before deadline/);
    if(role==='farmer')assert.throws(()=>show({items:[{...row,crop:'Palay'}]}));
  }
});
