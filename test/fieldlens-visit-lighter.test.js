import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,referenceDifference,finderDescription,dateSearchHelp,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 56 requires Phase 55 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensLighterDates,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensLighterDates,false);
  delete flags.CROPWATCH_FIELDLENS_LIGHTER_DATES;
  assert.equal(readConfig(flags).fieldLensEarlierDates,true);
  assert.equal(readConfig(flags).fieldLensLighterDates,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,lighterDates:value});
    assert.equal(view(old,filter).earlier.lighter,undefined);
    assert.equal(view(old,filter).earlier.active,false);
    assert.equal(view(old,{...filter,lighter:false}).earlier.active,true);
    assert.equal(view(make('farmer',{...data,earlierDates:value}),filter).earlier,undefined);
  }
});

const filter={reviewing:true,saved:[day(5),day(10)],reference:day(10),earlierPage:1,lighter:true};
const dates=list=>list.rows.map(row=>row.date);

test('Phase 56 needs the viewer’s private schedule and a valid shortlisted reference',()=>{
  assert.equal(view(make('administrator'),filter),null);
  assert.equal(visitFreeModel(farmer,null,guide,filter,''),null);
  assert.equal(visitFreeModel(tech,comparison,null,filter,''),null);
  assert.equal(visitFreeModel(farmer,{days:comparison.days.slice(1)},null,filter,''),null);
  for(const patch of [{reference:day(0)},{reference:day(4)},{reference:day(6)},{saved:[day(10)]},{reviewing:false}]){
    assert.equal(view(farmer,{...filter,...patch}).earlier,undefined);
  }
  const idle=view(farmer,{...filter,earlierPage:0});
  assert.deepEqual(dates(idle),filter.saved);
  assert.equal(idle.earlier.lighter,false);
});

test('Phase 56 ranks strictly lighter work before then after the deadline across all weekday filters',()=>{
  for(const [plan,snapshot] of [[farmer,comparison],[tech,guide]]){
    for(const before of [false,true])for(let mask=0;mask<128;mask++){
      const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
      const f={...filter,before,weekdays};
      const first=view(plan,f);
      const expected=snapshot.days.filter(d=>!d.confirmed && !d.proposed && d.count<3 &&
        ![day(4),day(5),day(6),day(10)].includes(d.date) && (!before || d.date<day(6)) &&
        (!mask || weekdays.includes(new Date(d.date).getUTCDay())));
      const ordered=[];
      for (const after of [false,true]) for(let load=0;load<3;load++){
        ordered.push(...expected.filter(d=>(d.date>data.due)===after && d.count===load).map(d=>d.date));
      }
      const all=Array.from({length:first.pages},(_,i)=>dates(view(plan,{...f,earlierPage:i+1}))).flat();
      assert.equal(first.earlier.total,expected.length);
      assert.equal(first.earlier.lighter,true);
      assert.deepEqual(all,ordered);
    }
  }
  assert.deepEqual(dates(view(farmer,filter)),[day(3),day(2),day(7)]);
  assert.deepEqual(dates(view(tech,filter)),[day(2),day(7),day(11)]);
  assert.deepEqual(dates(view(tech,{...filter,lighter:false})),[day(2),day(3),day(7)]);
});

test('Phase 56 recomputes loads and drops booked, prior and no longer eligible dates',()=>{
  const show=(index,patch)=>visitFreeModel(farmer,{...comparison,days:comparison.days.map((row,i)=>
    i===index?{...row,...patch}:row)},guide,filter,'');
  assert.equal(show(10,{proposed:1}).earlier,undefined);
  assert.equal(dates(show(3,{confirmed:1})).includes(day(3)),false);
  assert.equal(dates(show(10,{followups:2,count:2})).includes(day(2)),false);
  assert.equal(show(10,{followups:0,count:0}).earlier.total,0);
  for(const patch of [{previous:{date:day(3)}},{reply:{date:day(3)}},{alternative:day(3)}]){
    assert.equal(dates(view({...farmer,dateRequest:{...farmer.dateRequest,...patch}},filter)).includes(day(3)),false);
  }
  const clipped=view(farmer,{...filter,earlierPage:22,before:true});
  assert.equal(clipped.page,1);
  assert.deepEqual(dates(clipped),[day(3),day(2)]);
});

test('Phase 56 explains zero tasks and empty results separately in each language',()=>{
  const empty=view(tech,{...filter,before:true,weekdays:[3]});
  const zero=view(farmer,{...filter,reference:day(5)});
  assert.equal(empty.earlier.total,0);
  assert.equal(zero.earlier.total,0);
  const result=view(tech,filter);
  for (const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang);
    for(const key of ['findLighter','lightHelp','zeroTasks','noLighter'])assert.ok(c[key]?.length);
    assert.equal(dateSearchHelp(result.earlier,c),c.lightHelp);
    assert.equal(dateSearchHelp(view(tech,{...filter,earlierPage:0}).earlier,c),c.searchHelp);
    assert.equal(dateSearchHelp(view(tech,{...filter,lighter:false}).earlier,c),c.earlyHelp);
    assert.equal(finderDescription(empty,c),c.noLighter);
    assert.equal(finderDescription(zero,c),c.zeroTasks);
    assert.match(finderDescription(result,c),/1–3/);
  }
  assert.equal(referenceDifference(result.rows[2],result.earlier.base,preferredCopy('en')),'1 day later · 3 fewer tasks');
});

test('Phase 56 keeps the original selection and submission unchanged through comparison',()=>{
  for (const [plan,action] of [[farmer,'request'],[tech,'suggest']]){
    const choice=day(8);
    const state={followup:plan,comparison,guide,preferred:choice};
    const body=dateRequestBody(plan,action,choice);
    const impact=requestImpact(state,'en',d=>d);
    const result=view(plan,{...filter,saved:[...filter.saved,day(7)]},choice);
    assert.equal(result.shortlist.length,3);
    assert.equal(dates(result).includes(choice),false);
    assert.equal(dates(result).includes(day(7)),false);
    assert.deepEqual(dateRequestBody(plan,action,choice),body);
    assert.deepEqual(requestImpact(state,'en',d=>d),impact);
    assert.equal(JSON.stringify(body).includes('lighter'),false);
  }
});
