import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,shortlistPriority}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,nearbyDates:true,browseNearby:true,shortlistSwap:true,shortlistPriority:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

const show=(saved=[2,3,5],priority='soonest',opts={},plan=farmer)=>
  view(plan,{reviewing:true,saved:saved.map(day),priority,...opts});
const display=(finder,lang='en')=>shortlistPriority(finder,preferredCopy(lang),lang,d=>d,data.due);

test('Phase 63 requires Phase 62, a private comparison and at least two eligible saved dates',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE','NEARBY_DATES','BROWSE_NEARBY','SHORTLIST_SWAP','SHORTLIST_PRIORITY']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensShortlistPriority,true);
  for(const key of Object.keys(flags)) assert.equal(readConfig({...flags,[key]:'0'}).fieldLensShortlistPriority,false);
  for(const value of [1,'true',false,undefined]){
    const old=make('farmer',{...data,shortlistPriority:value});
    const f=show(undefined,undefined,{},old);
    assert.ok(f.swap);
    assert.equal(display(f),null);
  }
  assert.equal(make('farmer',{...data,shortlistSwap:false}).dateRequest.shortlistPriority,undefined);
  assert.equal(show([0,1,2,4,6]).priority,undefined);
  assert.equal(show([2,3],undefined,{reviewing:false}).priority,undefined);
  assert.equal(show([2,3],undefined,{reference:day(2),earlierPage:1}).priority,undefined);
  assert.equal(show(undefined,undefined,{},make('administrator')),null);
  assert.equal(visitFreeModel(tech,comparison,null,{reviewing:true,saved:[day(2),day(3)]},''),null);
});

test('Phase 63 explains three priorities, ties and the private workload for each role',()=>{
  const early=show(),light=show([2,3,5],'lightest'),close=show([2,3,5],'nearest');
  assert.deepEqual([early,light,close].map(f=>f.priority.pick.date),[2,3,5].map(day));
  assert.deepEqual(early.shortlist,light.shortlist);
  assert.deepEqual(close.rows,early.rows);
  assert.equal(light.priority.tie,true);
  assert.equal(show([2,3,5],'lightest',{},tech).priority.pick.date,day(5));
  assert.equal(show([2,3,5],'unknown').priority.mode,'soonest');
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang),ui=display(light,lang);
    assert.equal(ui.modes.length,3);
    assert.deepEqual(ui.modes.filter(m=>m.active).map(m=>m.label),[c.lightest]);
    assert.ok(ui.reason.includes(c.priorityTie));
    assert.ok(ui.action.includes(day(3)));
    assert.ok(!JSON.stringify(ui).includes('{n}'));
  }
});

test('Phase 63 keeps earlier days ahead of lighter or closer late days and labels late-only results',()=>{
  for (const mode of ['soonest','lightest','nearest']){
    const mixed=show([2,7,9],mode);
    assert.equal(mixed.priority.pick.date,day(2));
    assert.ok(!mixed.priority.late);
    const late=show([9,10,11],mode);
    assert.equal(late.priority.pick.date,day(mode==='lightest'?11:9));
    assert.equal(late.priority.late,true);
    assert.ok(display(late).reason.includes(preferredCopy('en').priorityLate));
  }
});

test('Phase 63 excludes hidden days, reports no matches and respects the current reference',()=>{
  const visible=show([2,8,11],'soonest',{limit:1});
  assert.equal(visible.priority.matching,1);
  assert.equal(visible.priority.pick.date,day(11));
  const none=display(show([2,8,11],'soonest',{before:true,limit:1}));
  assert.deepEqual(none.modes,[]);
  assert.equal(none.key,'');
  assert.equal(none.reason,preferredCopy('en').priorityNone);
  const diff=display(show([2,3,5],'lightest',{reference:day(2)}));
  assert.ok(diff.difference.includes(preferredCopy('en').laterOne));
  assert.ok(diff.difference.includes(preferredCopy('en').fewerMany.replace('{n}','2')));
  const active=display(show([2,3,5],'lightest',{reference:day(3)}));
  assert.equal(active.key,'');
  assert.equal(active.difference,'');
});

test('Phase 63 recomputes the reference action after a new snapshot or swap and preserves submission contracts',()=>{
  const before=show([2,3,5],'lightest');
  assert.notEqual(display(before).key,display(show([2,3,5],'nearest')).key);
  assert.notEqual(display(before).key,display(show([2,5,8],'lightest')).key);
  for (const field of ['proposed','confirmed','followups']){
    const fresh=schedule('farmer');
    fresh.days[3][field]++;
    const after=visitFreeModel(farmer,preferredModel(fresh,farmer),null,
      {reviewing:true,saved:[2,3,5].map(day),priority:'lightest'},'');
    assert.equal(after.priority.pick.date,day(5));
    assert.notEqual(display(before).key,display(after).key);
  }
  for (const role of ['farmer','technician']){
    const action=role==='farmer'?'request':'suggest';
    const body=dateRequestBody(make(role),action,day(3));
    assert.ok(body);
    assert.deepEqual(body,dateRequestBody(make(role,{...data,shortlistPriority:false}),action,day(3)));
  }
});
