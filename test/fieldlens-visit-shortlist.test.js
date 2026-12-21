import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,finderDescription,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 53 requires Phase 52 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDateShortlist,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDateShortlist,false);
  delete flags.CROPWATCH_FIELDLENS_DATE_SHORTLIST;
  assert.equal(readConfig(flags).fieldLensPreferredWeekdays,true);
  assert.equal(readConfig(flags).fieldLensDateShortlist,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,dateShortlist:value});
    assert.equal(view(old,{saved:[day(2)]}).shortlist,undefined);
    assert.equal(view(old,{}).total,27);
  }
  for(const change of [{visitFreeDates:1},{visitFreeDates:false},{requestImpact:false},{preferredDates:false}]){
    const plan=make('farmer',{...data,...change});
    assert.equal(view(plan),null);
  }
});

test('Phase 53 keeps only eligible private dates and respects the three-date limit',()=>{
  const filter={reviewing:true,saved:[day(0),day(1),day(4),day(6),day(31),'invalid']};
  assert.equal(view(make('administrator'),filter),null);
  assert.equal(visitFreeModel(farmer,null,guide,filter,''),null);
  assert.equal(visitFreeModel(tech,comparison,null,filter,''),null);
  assert.equal(view(make('farmer',{...data,preferredWeekdays:false}),filter).shortlist,undefined);
  for(const plan of [farmer,tech]){
    const empty=view(plan,filter);
    assert.equal(empty.reviewing,false);
    assert.deepEqual(empty.shortlist,[]);
    const saved=[...filter.saved,day(2),day(3),day(5),day(5),day(7)];
    const result=view(plan,{reviewing:true,saved});
    assert.equal(result.shortlist.length,3);
    assert.deepEqual(result.rows,view(plan).rows);
    assert.deepEqual(result.filteredOut,[]);
    assert.equal(finderDescription(result,preferredCopy('en')),'Compare dates · 3 / 3');
  }
});

test('Phase 53 compares across weekday and deadline filters without changing the page or manual choice',()=>{
  const saved=[day(2),day(5),day(30)];
  for(const [p,action] of [[farmer,'request'],[tech,'suggest']]){
    const filter={saved,before:true,weekdays:[2]};
    const list=view(p,filter,day(3));
    assert.deepEqual(list.rows.map(d=>d.date),[day(2)]);
    assert.ok(list.outside);
    const result=view(p,{...filter,reviewing:true},day(3));
    assert.deepEqual(result.rows.map(d=>d.date),[day(5),day(2),day(30)]);
    assert.deepEqual(result.filteredOut,[day(5),day(30)]);
    assert.equal(view(p,{saved,page:4,reviewing:true}).page,4);
    assert.deepEqual(dateRequestBody(p,action,day(3)),{action,date:day(3),visitRevision:3,feedbackRevision:2,
      revision:1,requestRevision:1});
    assert.equal(requestImpact({followup:p,preferred:day(2),comparison,guide},'en',d=>d).to,'New deadline · Tuesday, 2028-02-29');
  }
});

test('Phase 53 rechecks availability and workload on the current snapshot, even when no filters match',()=>{
  const filter={saved:[day(2),day(3),day(5)],reviewing:true,before:true,weekdays:[1]};
  const next={...comparison,days:comparison.days.map((d,i)=>i===2?{...d,proposed:1}:
    i===3?{...d,confirmed:1}:i===5?{...d,followups:5,count:5}:d)};
  const result=visitFreeModel(farmer,next,guide,filter,'');
  assert.equal(result.total,0);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].count,5);
  assert.equal(result.rows[0].date,day(5));
  assert.equal(view(tech,filter).rows.length,3);
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang);
    assert.ok(c.removedDates && c.fullList && c.addDate && c.otherFilter);
    assert.equal(finderDescription(result,c),c.reviewDates+' · 1 / 3');
  }
});

test('Phase 53 excludes active suggestions and previously declined dates on the farmer form',()=>{
  const kept={...data,dateRequest:{...data.dateRequest,state:'kept'},suggestionCompare:true};
  const decline={date:day(3),declinedAt:asOf};
  for(const source of [{...kept,alternative:day(3)},{...kept,freshDates:true,suggestionReply:decline},
    {...data,previousDecline:decline}]){
    const result=view(make('farmer',source),{saved:[day(3),day(4),day(5)],reviewing:true});
    assert.deepEqual(result.rows.map(d=>d.date),[day(5)]);
  }
});
