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
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,nearbyDates:true,browseNearby:true,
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

const browse=(plan,i,side,page=1,params={})=>near(plan,i,{nearSide:side,nearPage:page,...params});
const display=(model,lang='en')=>nearbyRows(model,preferredCopy(lang),lang,d=>d,data.due);

test('Phase 61 requires the private Phase 60 finder and can roll back to the closest pair',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE','NEARBY_DATES','BROWSE_NEARBY']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensBrowseNearby,true);
  for (const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensBrowseNearby,false);
  delete flags.CROPWATCH_FIELDLENS_BROWSE_NEARBY;
  assert.equal(readConfig(flags).fieldLensNearbyDates,true);
  assert.equal(readConfig(flags).fieldLensBrowseNearby,false);
  for(const value of [1,'true',false,undefined]){
    const old=make('farmer',{...data,browseNearby:value});
    const legacy=browse(old,9,'later',3);
    assert.equal(legacy.browse,undefined);
    assert.deepEqual(dates(legacy),[day(8),day(10)]);
    assert.ok(!('browse' in rows(legacy)));
    assert.equal(near(make('technician',{...data,nearbyDates:value}),9),undefined);
  }
  assert.equal(view(make('administrator'),{},day(9)),null);
  assert.equal(visitFreeModel(tech,comparison,null,{},day(9)),null);
  assert.equal(view(farmer,null,day(9)).nearby,undefined);
  assert.equal(near(farmer,9,{saved:[day(8)],reviewing:true}),undefined);
  assert.equal(near(farmer,9,{nearby:day(3)}).browse,undefined);
});

test('Phase 61 pages by distance on each side while Use points at the original workload-ranked page',()=>{
  for(const p of [farmer,tech]){
    const result=browse(p,10,'earlier');
    assert.deepEqual(result.browse,{side:'earlier',page:1,pages:2,earlier:6,later:20});
    assert.deepEqual(dates(result),[day(9),day(8),day(7)]);
    assert.deepEqual(dates(browse(p,10,'earlier',2)),[day(5),day(3),day(2)]);
    assert.deepEqual(dates(browse(p,10,'later',2)),[day(14),day(15),day(16)]);
    assert.deepEqual(dates(browse(p,10,'later',99)),[day(29),day(30)]);
    for(const {page,row} of result.options)assert.ok(view(p,{page},row.date).rows.includes(row));
    const mode=browse(p,10,'invalid',-2);
    assert.equal(mode.browse.side,'closest');
    assert.deepEqual(dates(mode),[day(9),day(11)]);
  }
});

test('Phase 61 excludes blocked requests and honors before, task limit and weekday intersections',()=>{
  const p={...farmer,dateRequest:{...farmer.dateRequest,previous:{date:day(7)},alternative:day(8),reply:{date:day(9)}}};
  assert.deepEqual(dates(browse(p,10,'earlier')),[day(5),day(3),day(2)]);
  assert.deepEqual(dates(browse(p,10,'earlier',2,{before:true,limit:0})),[day(5),day(3)]);
  assert.deepEqual(dates(browse(tech,10,'earlier',1,{before:true,limit:0})),[day(5)]);
  const one=browse(farmer,10,'later',3,{before:true,weekdays:[2]});
  assert.equal(one.browse.side,'closest');
  assert.deepEqual(dates(one),[day(2)]);
  assert.deepEqual(dates(browse(farmer,1,'later')),[day(2),day(3),day(5)]);
  assert.deepEqual(dates(browse(farmer,10,'later',2,{limit:0,weekdays:[2],before:true})),[]);
});

test('Phase 61 uses the existing private shortlist, with labels for all supported languages',()=>{
  const params={nearby:day(9),nearSide:'earlier',saved:[day(2),day(7),day(11)]};
  const model=view(farmer,params,day(9));
  for(const lang of ['en','fil','ceb']){
    const info=display(model,lang),c=preferredCopy(lang);
    assert.ok(info.browse.full);
    assert.equal(info.note,'');
    assert.equal(info.browse.modes[1].label,c.nearEarlier+' · 5');
    assert.deepEqual(info.rows.map(r=>r.saved),[false,true,false]);
    assert.ok(info.rows[1].day.includes(day(7)));
    assert.ok(!JSON.stringify(info).includes('{page}'));
    assert.ok(info.rows[0].difference.includes(c.soonerOne));
    assert.ok(info.browse.pageText.includes('2'));
  }
  assert.equal(display(view(farmer,{...params,limit:0,weekdays:[2],before:true},day(9))).browse,undefined);
});

test('Phase 61 refresh clamps pages, removes new conflicts and never includes browsing in submissions',()=>{
  const filter={nearby:day(10),nearSide:'later',nearPage:7};
  const initial=view(farmer,filter,day(10));
  const fresh=schedule('farmer');
  for(const entry of fresh.days.slice(13)) entry.confirmed=1;
  const result=visitFreeModel(farmer,preferredModel(fresh,farmer),null,filter,day(10));
  assert.deepEqual(dates(result.nearby),[day(11),day(12)]);
  assert.equal(result.nearby.browse.page,1);
  assert.ok(initial.nearby.options.every(old=>result.nearby.options.every(now=>old.key!==now.key)));
  for(const p of [farmer,tech]){
    const action=p===farmer?'request':'suggest';
    const old=make(p===farmer?'farmer':'technician',{...data,browseNearby:false});
    const draft=dateRequestBody(p,action,day(11));
    assert.ok(draft);
    assert.deepEqual(draft,dateRequestBody(old,action,day(11)));
  }
});
