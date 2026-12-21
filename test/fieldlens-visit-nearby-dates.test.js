import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,nearbyRows,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,nearbyDates:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

const near=(p,i,params={})=>view(p,{nearby:day(i),...params},day(i)).nearby;
const dates=result=>result.options.map(o=>o.row.date);
const rows=(result,lang='en')=>nearbyRows({nearby:result},preferredCopy(lang),lang,d=>d,data.due);

test('Phase 60 requires Phase 59, strict capability flags, a valid pick and the correct schedule',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE','NEARBY_DATES']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensNearbyDates,true);
  for (const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensNearbyDates,false);
  delete flags.CROPWATCH_FIELDLENS_NEARBY_DATES;
  assert.equal(readConfig(flags).fieldLensLocateDate,true);
  assert.equal(readConfig(flags).fieldLensNearbyDates,false);
  for (const value of ['true',1,false,undefined]) for (const key of ['locateDate','nearbyDates']){
    const old=make('farmer',{...data,[key]:value});
    assert.equal(near(old,10),undefined);
    if(key==='nearbyDates') assert.ok(view(old,{limit:0},day(10)).locator.next);
  }
  assert.equal(view(make('administrator'),{},day(10)),null);
  assert.equal(visitFreeModel(farmer,null,guide,{},day(10)),null);
  assert.equal(visitFreeModel(tech,comparison,null,{},day(10)),null);
  assert.equal(view(farmer,null,day(10)).nearby,undefined);
  for(const pick of ['',day(4),day(6),day(31),'bad']) assert.equal(view(farmer,{},pick).nearby,undefined);
  assert.equal(near(tech,3,{saved:[day(3)],reviewing:true}),undefined);
  assert.equal(near(tech,3,{nearby:day(5)}).open,false);
  assert.deepEqual(near(tech,3,{nearby:null}).options,[]);
});

test('Phase 60 uses calendar distance across all ranked pages and keeps the nearest candidate on each side',()=>{
  for(const p of [farmer,tech]){
    const result=near(p,9);
    assert.deepEqual(dates(result),[day(8),day(10)]);
    for (const option of result.options){
      assert.ok(option.page>1);
      assert.ok(view(p,{page:option.page},option.row.date).rows.includes(option.row));
    }
    assert.deepEqual(dates(near(p,9,{limit:0})),[day(7),day(11)]);
    assert.deepEqual(dates(near(p,9,{before:true})),[day(5)]);
    assert.deepEqual(dates(near(p,2)),[day(3)]);
    assert.deepEqual(dates(near(p,5)),[day(3),day(7)]);
    assert.deepEqual(dates(near(p,30)),[day(29)]);
  }
});

test('Phase 60 blocked picks can be compared but visits and prior responses cannot be suggested',()=>{
  for(const p of [farmer,tech]){
    for(const i of [0,1]) assert.deepEqual(dates(near(p,i)),[day(2)]);
    const excluded={...p,dateRequest:{...p.dateRequest,alternative:day(7),previous:{date:day(8)},reply:{date:day(10)}}};
    assert.deepEqual(dates(near(excluded,9)),[day(5),day(11)]);
    assert.deepEqual(dates(near(excluded,7)),[day(5),day(9)]);
  }
  assert.deepEqual(dates(near(farmer,2,{limit:0})),[day(3)]);
  assert.deepEqual(dates(near(tech,2,{limit:0})),[day(5)]);
});

test('Phase 60 handles leap days and one-sided or empty results in every supported language',()=>{
  assert.equal(day(2),'2028-02-29');
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang),result=rows(near(farmer,3),lang);
    assert.match(result.title,/2028-03-01/);
    assert.equal(result.note,'');
    assert.ok(result.rows[0].label.includes(day(2)));
    assert.ok(result.rows[0].difference.includes(c.soonerOne));
    assert.ok(result.rows[1].difference.includes(c.laterMany.replace('{n}','2')));
    assert.ok(!JSON.stringify(result).includes('{n}'));
    assert.equal(rows(near(tech,30),lang).note,c.noneAfter);
    assert.equal(rows(near(tech,0),lang).note,c.noneBefore);
    assert.equal(rows(near(farmer,5,{limit:0,before:true,weekdays:[5]}),lang).note,c.noOtherMatch);
  }
  const result=rows(near(farmer,5)).rows;
  assert.match(result[0].detail,/3 days before deadline/);
  assert.match(result[1].detail,/1 day after deadline/);
});

test('Phase 60 refreshes suggestions and preserves the existing draft, preview and submission shape',()=>{
  const original=near(farmer,9);
  const newer=schedule('farmer');
  newer.days[8].proposed=1;
  newer.days[10].followups++;
  const refreshed=visitFreeModel(farmer,preferredModel(newer,farmer),null,{nearby:day(9)},day(9)).nearby;
  assert.deepEqual(dates(refreshed),[day(7),day(10)]);
  for (const old of original.options) assert.ok(!refreshed.options.some(o=>o.key===old.key));
  const legacy=make('farmer',{...data,nearbyDates:false});
  for(const option of original.options){
    assert.deepEqual(dateRequestBody(farmer,'request',option.row.date),dateRequestBody(legacy,'request',option.row.date));
    const state={preferred:option.row.date,comparison};
    const preview=plan=>requestImpact({...state,followup:plan},'en',d=>d);
    assert.deepEqual(preview(farmer),preview(legacy));
  }
  assert.equal(farmer.due,day(6));
});

test('Phase 60 agrees with an independent chronological scan across weekdays, limits, pages and roles',()=>{
  for (const p of [farmer,tech]) for(let mask=0;mask<128;mask++) for (const before of [true,false]){
    const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
    const limit=mask%4;
    const i=mask%19+7;
    const all=p===tech?guide.days:comparison.days;
    const choices=all.filter((row,j)=>j!==i && ![0,1,4,6].includes(j) && (!before || j<6) &&
      (!mask || weekdays.includes(new Date(row.date).getUTCDay())) && row.count<=limit);
    const expected=[choices.filter(d=>d.date<day(i)).at(-1),choices.find(d=>d.date>day(i))].filter(Boolean);
    const actual=near(p,i,{before,weekdays,limit,page:3});
    assert.deepEqual(dates(actual),expected.map(d=>d.date));
    for(const {row,page} of actual.options)assert.ok(view(p,{before,weekdays,limit,page},row.date).rows.includes(row));
  }
});
