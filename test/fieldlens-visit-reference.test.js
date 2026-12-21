import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,referenceRows,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 54 requires Phase 53 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDateReference,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDateReference,false);
  delete flags.CROPWATCH_FIELDLENS_DATE_REFERENCE;
  assert.equal(readConfig(flags).fieldLensDateShortlist,true);
  assert.equal(readConfig(flags).fieldLensDateReference,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,dateReference:value});
    assert.equal(view(old,{saved:[day(2),day(3)]}).reference,undefined);
    assert.equal(view(old,{}).total,27);
  }
  for(const change of [{visitFreeDates:1},{visitFreeDates:false},{requestImpact:false},{preferredDates:false}]){
    const plan=make('farmer',{...data,...change});
    assert.equal(view(plan),null);
  }
});

const filter={reviewing:true,saved:[day(2),day(3),day(5)],reference:day(3)};
const details=(result,lang='en')=>referenceRows(result,preferredCopy(lang),lang,d=>d);
const row=(plan,index,f=filter,lang='en')=>details(view(plan,f),lang).find(r=>r.key==='reference-'+day(index));

test('Phase 54 compares across leap day using only the viewer’s schedule',()=>{
  assert.equal(row(farmer,2).detail,'1 day earlier · 2 more tasks');
  assert.equal(row(tech,2).detail,'1 day earlier · 1 fewer task');
  assert.equal(row(farmer,3).detail,'Reference date · Other tasks · 0');
  assert.equal(row(farmer,5).detail,'2 days later · Same task count');
  assert.equal(row(tech,5).detail,'2 days later · 3 fewer tasks');
  assert.equal(row(tech,3,{...filter,reference:day(2)}).detail,'1 day later · 1 more task');
  assert.equal(row(farmer,2,filter,'fil').detail,'1 araw na mas maaga · 2 dagdag na gawain');
  assert.equal(row(tech,5,filter,'ceb').detail,'2 ka adlaw nga mas ulahi · 3 ka buluhaton nga mas gamay');
  assert.equal(row(farmer,2).label,'Tuesday, 2028-02-29');
});

test('Phase 54 requires an eligible comparison and a reference on the current shortlist',()=>{
  assert.deepEqual(details(view(make('administrator'),filter)),[]);
  assert.deepEqual(details(visitFreeModel(farmer,null,guide,filter,'')),[]);
  assert.deepEqual(details(visitFreeModel(tech,comparison,null,filter,'')),[]);
  assert.deepEqual(details(view(farmer,{...filter,reviewing:false})),[]);
  assert.deepEqual(details(view(farmer,{...filter,saved:[day(2)]})),[]);
  for(const reference of [day(0),day(4),day(6),day(9),'2028-02-30',undefined]){
    const result=details(view(tech,{...filter,reference}));
    assert.equal(result.length,3);
    assert.ok(result.every(r=>!r.detail && !r.active));
  }
});

test('Phase 54 computes fresh differences and drops a reference that becomes a visit',()=>{
  const load={...comparison,days:comparison.days.map((d,i)=>i===3?{...d,plans:1,count:1}:d)};
  const result=details(visitFreeModel(farmer,load,null,filter,''));
  assert.equal(result.find(r=>r.key==='reference-'+day(2)).detail,'1 day earlier · 1 more task');
  const busy={...comparison,days:comparison.days.map((d,i)=>i===3?{...d,proposed:1}:d)};
  const refreshed=visitFreeModel(farmer,busy,null,filter,'');
  assert.equal(refreshed.reference,'');
  assert.ok(details(refreshed).every(r=>!r.active && !r.detail));
  assert.equal(details(refreshed).length,2);
});

test('Phase 54 preserves choice, order, deadline preview and request payload across all weekday filters',()=>{
  for(const [plan,action] of [[farmer,'request'],[tech,'suggest']]){
    const selected=day(5);
    const preview=requestImpact({followup:plan,preferred:selected,comparison,guide},'en',d=>d);
    for(let mask=0;mask<128;mask++){
      const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
      for(const reference of filter.saved){
        const result=view(plan,{...filter,reference,weekdays},selected);
        assert.equal(details(result).filter(r=>r.active).length,1);
        assert.deepEqual(result.rows,view(plan,filter).rows);
      }
    }
    assert.deepEqual(dateRequestBody(plan,action,selected),{action,date:selected,visitRevision:3,
      feedbackRevision:2,revision:1,requestRevision:1});
    assert.deepEqual(requestImpact({followup:plan,preferred:selected,comparison,guide},'en',d=>d),preview);
  }
});
