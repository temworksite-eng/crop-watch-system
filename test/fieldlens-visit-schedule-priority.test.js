import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,shortlistPriority,scheduleComparison}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,nearbyDates:true,browseNearby:true,shortlistSwap:true,shortlistPriority:true,schedulePriority:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

const show=(saved=[8,9],priority='soonest',opts={},plan=farmer)=>
  view(plan,{reviewing:true,checkSchedule:true,saved:saved.map(day),priority,...opts});
const display=(finder,lang='en')=>scheduleComparison(finder,preferredCopy(lang),lang,d=>d,data.due);

test('Phase 64 is opt-in behind all previous date flags and only available in a private shortlist comparison',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE','NEARBY_DATES','BROWSE_NEARBY','SHORTLIST_SWAP','SHORTLIST_PRIORITY','SCHEDULE_PRIORITY']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensSchedulePriority,true);
  for (const key of Object.keys(flags)) assert.equal(readConfig({...flags,[key]:'0'}).fieldLensSchedulePriority,false);
  for (const value of [1,'true',false,undefined]){
    const old=make('farmer',{...data,schedulePriority:value});
    const result=show(undefined,undefined,{},old);
    assert.ok(result.priority);
    assert.equal(display(result),null);
  }
  assert.equal(make('farmer',{...data,shortlistPriority:false}).dateRequest.schedulePriority,undefined);
  assert.equal(show([2]).schedule,undefined);
  assert.equal(show(undefined,undefined,{reviewing:false}).schedule,undefined);
  assert.equal(show([2,3],undefined,{reference:day(2),earlierPage:1}).schedule,undefined);
  assert.equal(show(undefined,undefined,{},make('administrator')),null);
  assert.equal(show(undefined,undefined,{checkSchedule:false}).schedule.best,null);
});

test('Phase 64 scans all pages and respects deadlines and private role workloads',()=>{
  const original=show(undefined,'soonest',{checkSchedule:false});
  for (const [mode,farmerDay,techDay] of [['soonest',2,2],['lightest',3,5],['nearest',5,5]]){
    for (const [p,index] of [[farmer,farmerDay],[tech,techDay]]){
      const f=show(undefined,mode,{page:5},p);
      assert.ok(f.priority.late);
      const c=preferredCopy('en');
      assert.equal(shortlistPriority(f,c,'en',d=>d,data.due).reason,c.savedLate);
      assert.equal(f.schedule.best.late,false);
      assert.equal(f.schedule.extra.date,day(index));
      assert.ok(f.schedule.add);
      assert.deepEqual(f.rows,original.rows);
      assert.deepEqual(f.shortlist,original.shortlist);
    }
  }
});

test('Phase 64 explains the improvement and honors a match already saved, in each language',()=>{
  for (const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang);
    const extra=display(show([8,9],'lightest'),lang);
    assert.ok(extra.reason.includes(c.priorityTie));
    assert.ok(extra.difference.includes(c.fewerOne));
    assert.ok(extra.difference.includes(c.soonerMany.replace('{n}','6')));
    assert.ok(extra.labelAdd.includes(day(3)));
    const saved=show([2,3,9],'lightest');
    assert.equal(display(saved,lang).title,c.scheduleSaved);
    assert.equal(display(saved,lang).add,'');
    assert.equal(saved.swap.offers.length,0);
    assert.ok(!JSON.stringify(extra).includes('{n}'));
  }
});

test('Phase 64 compares when saved options are filtered out and handles late-only or empty schedules',()=>{
  const hidden=show([8,9],'lightest',{before:true,limit:0});
  assert.equal(hidden.priority.matching,0);
  assert.equal(hidden.schedule.extra.date,day(3));
  assert.equal(display(hidden).difference,'');
  assert.equal(shortlistPriority(hidden,preferredCopy('en'),'en',d=>d,data.due).modes.length,3);
  const weekday=new Date(day(7)).getUTCDay();
  const late=show([8,9],'nearest',{weekdays:[weekday]});
  assert.ok(display(late).late);
  assert.equal(late.schedule.extra.date,day(7));
  assert.equal(show([8,9],'nearest',{weekdays:[weekday],before:true}).schedule,undefined);
});

test('Phase 64 binds the full-list replacement to the current priority, schedule and visible pick',()=>{
  const first=show([8,9,11]);
  assert.equal(first.schedule.add,'');
  const [{key,source}]=first.swap.offers;
  assert.equal(source,'schedule');
  const open=show([8,9,11],'soonest',{swapKey:key});
  assert.equal(open.swap.choices.length,3);
  for (const edited of [{priority:'nearest'},{reviewing:false},{checkSchedule:false},{limit:0}]){
    assert.equal(show([8,9,11],'soonest',{swapKey:key,...edited}).swap.pending,undefined);
  }
  const scheduleData=schedule('farmer');
  scheduleData.days[2].confirmed=1;
  const fresh=visitFreeModel(farmer,preferredModel(scheduleData,farmer),null,
    {saved:[8,9,11].map(day),reviewing:true,checkSchedule:true,swapKey:key},'');
  assert.equal(fresh.swap.pending,undefined);
  assert.equal(fresh.schedule.extra.date,day(3));
});

test('Phase 64 keeps schedule, priority and saved choices out of both submission contracts',()=>{
  for (const role of ['farmer','technician']){
    const action=role==='farmer'?'request':'suggest';
    const body=dateRequestBody(make(role),action,day(3));
    assert.ok(body);
    assert.deepEqual(body,dateRequestBody(make(role,{...data,schedulePriority:false}),action,day(3)));
  }
});
