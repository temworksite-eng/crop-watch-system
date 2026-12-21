import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,selectedDateHint,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 59 requires Phase 58 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensLocateDate,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensLocateDate,false);
  delete flags.CROPWATCH_FIELDLENS_LOCATE_DATE;
  assert.equal(readConfig(flags).fieldLensFilterSuggestions,true);
  assert.equal(readConfig(flags).fieldLensLocateDate,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,locateDate:value});
    const list=view(old,filters,day(10));
    assert.equal(list.locator,undefined);
    assert.equal(list.outside,true);
    assert.ok(list.adjustments.length);
    assert.equal(view(make('farmer',{...data,filterSuggestions:value}),filters,day(10)).locator,undefined);
  }
});

const filters={before:true,limit:0,weekdays:[2]};
const hint=(list,lang='en')=>selectedDateHint(list,preferredCopy(lang),lang,d=>d,data.due);

test('Phase 59 stays inside the open private finder and skips visible or missing choices',()=>{
  assert.equal(view(make('administrator'),filters,day(10)),null);
  assert.equal(visitFreeModel(farmer,null,guide,filters,day(10)),null);
  assert.equal(visitFreeModel(tech,comparison,null,filters,day(10)),null);
  assert.equal(view(farmer,null,day(10)).locator,undefined);
  for(const value of ['',day(4),day(6),day(31),'bad'])assert.equal(view(farmer,filters,value).locator,undefined);
  assert.equal(hint(view(farmer,{},day(3))),null);
  assert.equal(view(farmer,{...filters,saved:[day(2),day(5)],reviewing:true},day(10)).locator,undefined);
});

test('Phase 59 shows every necessary filter change and exact destination in three languages',()=>{
  const list=view(farmer,filters,day(10));
  const link=list.locator;
  assert.deepEqual(link.next,{before:false,weekdays:[2,3],limit:3});
  assert.equal(link.add,3);
  assert.equal(link.raise,3);
  assert.equal(link.later,true);
  assert.ok(link.key.startsWith('locate-'));
  assert.ok(link.target>1);
  const next=view(farmer,{...link.next,page:link.target},day(10));
  assert.equal(next.locator,undefined);
  assert.equal(next.pages,link.pages);
  assert.ok(next.rows.some(r=>r.date===day(10)));
  assert.match(hint(list).detail,/4 days after deadline.*Include dates after the deadline.*Add Wednesday.*Raise task limit to 3.*Page/);
  for(const lang of ['en','fil','ceb']){
    const h=hint(list,lang),c=preferredCopy(lang);
    assert.equal(h.label,c.adjustSelected);
    assert.ok(h.title.includes(day(10)) && h.detail.includes(c.allowLater));
    assert.equal(h.key,link.key);
    assert.ok(!h.detail.includes('{'));
  }
});

test('Phase 59 never relaxes visits or previous request exclusions',()=>{
  for(const p of [farmer,tech]){
    for (const [index,reason] of [[0,'Confirmed visits'],[1,'Proposed visits']]){
      const list=view(p,filters,day(index));
      assert.equal(list.locator.key,undefined);
      assert.equal(hint(list).label,'');
      assert.ok(hint(list).detail.includes(reason));
    }
    for(const patch of [{alternative:day(10)},{previous:{date:day(10)}},{reply:{date:day(10)}}]){
      const list=view({...p,dateRequest:{...p.dateRequest,...patch}},filters,day(10));
      assert.equal(list.locator.key,undefined);
      assert.equal(hint(list).detail,preferredCopy('en').requestExcluded);
    }
  }
});

test('Phase 59 finds ranked pages for both roles without changing matching filters',()=>{
  for(const p of [farmer,tech])for(const before of [false,true])for(let mask=0;mask<128;mask++){
    const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
    for(const limit of [0,1,3,null])for(const i of [2,3,5,7,8,9,10,30]){
      const choice=day(i),f={weekdays,before,limit,page:2};
      const result=view(p,f,choice),link=result.locator;
      if(result.rows.some(r=>r.date===choice)){
        assert.equal(link,undefined);
        continue;
      }
      assert.ok(link.key);
      assert.equal(!!link.next,result.outside);
      const updated=view(p,{...f,...link.next,page:link.target},choice);
      assert.equal(updated.locator,undefined);
      assert.equal(updated.pages,link.pages);
      assert.ok(updated.rows.some(r=>r.date===choice));
      assert.equal(updated.outside,false);
      if(!result.outside)assert.equal(hint(result).label,preferredCopy('en').showSelected);
    }
  }
});

test('Phase 59 refresh invalidates a jump if the date gains work or gets booked',()=>{
  const show=patch=>visitFreeModel(farmer,{...comparison,days:comparison.days.map((r,i)=>i===10?{...r,...patch}:r)},guide,filters,day(10));
  const old=show({});
  const changed=show({count:4,followups:4});
  assert.notEqual(old.locator.key,changed.locator.key);
  assert.equal(changed.locator.raise,4);
  assert.equal(show({confirmed:1}).locator.key,undefined);
  assert.equal(show({proposed:1}).locator.key,undefined);
});

test('Phase 59 preserves shortlisted dates, impact previews, manual selections and request bodies',()=>{
  for(const [p,action] of [[farmer,'request'],[tech,'suggest']]){
    const selected=day(10),saved=[day(5),day(8)],f={...filters,saved,reference:day(8)};
    const body=dateRequestBody(p,action,selected);
    const preview=()=>requestImpact({followup:p,comparison,guide,preferred:selected},'en',d=>d);
    const before=preview(),link=view(p,f,selected).locator;
    const located=view(p,{...f,...link.next,page:link.target,undo:f},selected);
    assert.ok(located.canUndo);
    assert.deepEqual(located.shortlist.map(r=>r.date),saved);
    assert.equal(located.reference,day(8));
    assert.deepEqual(preview(),before);
    assert.deepEqual(dateRequestBody(p,action,selected),body);
    assert.ok(!JSON.stringify(body).includes('locate'));
  }
});
