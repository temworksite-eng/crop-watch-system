import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,shortlistReplacements}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,nearbyDates:true,browseNearby:true,shortlistSwap:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

const saved=[day(2),day(8),day(11)];
const filter={saved,nearby:day(9),nearSide:'later'};
const show=(p=farmer,changes={})=>view(p,{...filter,...changes},day(9));
const display=(model,lang='en')=>shortlistReplacements(model,preferredCopy(lang),lang,d=>d,data.due);

test('Phase 62 requires every Phase 61 prerequisite and supports independent rollback',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE','NEARBY_DATES','BROWSE_NEARBY','SHORTLIST_SWAP']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.ok(readConfig(flags).fieldLensShortlistSwap);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensShortlistSwap,false);
  delete flags.CROPWATCH_FIELDLENS_SHORTLIST_SWAP;
  assert.equal(readConfig(flags).fieldLensBrowseNearby,true);
  assert.equal(readConfig(flags).fieldLensShortlistSwap,false);
  for (const value of ['true',1,false,undefined]){
    const old=show(make('farmer',{...data,shortlistSwap:value}));
    assert.ok(old.nearby.browse);
    assert.equal(old.swap,undefined);
    assert.equal(display(old),null);
    assert.equal(show(make('technician',{...data,browseNearby:value})).swap,undefined);
  }
});

test('Phase 62 offers only visible unsaved results at capacity, inside a private finder',()=>{
  assert.equal(show(make('administrator')),null);
  assert.equal(visitFreeModel(tech,comparison,null,filter,day(9)),null);
  assert.equal(view(farmer,null,day(9)).swap,undefined);
  for (const p of [farmer,tech]){
    for (let n=0;n<3;n++)assert.equal(show(p,{saved:saved.slice(0,n)}).swap,undefined);
    const model=show(p);
    const offers=model.swap.offers;
    assert.deepEqual(offers.filter(o=>o.source==='near').map(o=>o.row.date),[day(10),day(12)]);
    assert.deepEqual(offers.filter(o=>o.source==='main').map(o=>o.row),model.rows.filter(row=>!saved.includes(row.date)));
    assert.ok(offers.every(o=>![0,1,4,6].map(day).includes(o.row.date)));
    assert.deepEqual(show(p,{reviewing:true}).swap.offers,[]);
  }
});

test('Phase 62 separates surfaces and invalidates previews when the date leaves its page or changes',()=>{
  const original=show();
  const key=original.swap.offers.find(o=>o.source==='near').key;
  const model=show(farmer,{swapKey:key});
  assert.equal(model.swap.choices.length,3);
  assert.equal(display(model).offers.filter(o=>o.active).length,1);
  assert.equal(show(farmer,{nearPage:2,swapKey:key}).swap.pending,undefined);
  assert.equal(show(farmer,{before:true,swapKey:key}).swap.pending,undefined);
  for(const field of ['confirmed','proposed','followups']){
    const newData=schedule('farmer');
    newData.days[10][field]++;
    const changed=visitFreeModel(farmer,preferredModel(newData,farmer),null,{...filter,swapKey:key},day(9));
    assert.equal(changed.swap.pending,undefined);
    assert.deepEqual(changed.swap.choices,[]);
  }
});

test('Phase 62 shows calendar and workload differences, filtered dates and reference warnings in three languages',()=>{
  const opts={reference:day(8),limit:3};
  const swapKey=show(farmer,opts).swap.offers.find(o=>o.row.date===day(10)).key;
  const model=show(farmer,{...opts,swapKey});
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang),info=display(model,lang);
    const warned=info.choices.find(choice=>choice.label.includes(day(8)));
    assert.ok(warned.detail.includes(c.swapReference));
    assert.ok(warned.detail.includes(c.otherFilter));
    assert.ok(warned.detail.includes(c.laterMany.replace('{n}','2')));
    assert.ok(warned.detail.includes(c.fewerOne));
    assert.equal(info.choices.filter(r=>r.detail.includes(c.swapReference)).length,1);
    assert.ok(!JSON.stringify(info).includes('{n}'));
  }
});

test('Phase 62 uses only earlier or lighter alternatives while reviewing a reference',()=>{
  for(const lighter of [false,true]){
    const model=show(farmer,{reviewing:true,reference:day(8),earlierPage:1,lighter});
    assert.ok(model.swap.offers.length);
    assert.deepEqual(model.swap.offers.map(o=>o.row),model.rows);
    assert.ok(model.rows.every(row=>lighter?row.count<4:row.date<day(8) && row.count<=4));
  }
});

test('Phase 62 refuses to restore a newly blocked date and never extends the submission payload',()=>{
  const undo={saved,removed:day(2),added:day(10),reference:null};
  const after={...filter,saved:[day(8),day(11),day(10)],swapUndo:undo};
  assert.ok(display(view(farmer,after,day(9))).message.includes(day(10)));
  const changed=schedule('farmer');
  changed.days[2].proposed=1;
  const expired=visitFreeModel(farmer,preferredModel(changed,farmer),null,after,day(9));
  assert.equal(expired.swap.undo,null);
  assert.equal(display(expired).message,'');
  for (const role of ['farmer','technician']){
    const act=role==='farmer'?'request':'suggest';
    const body=dateRequestBody(make(role),act,day(9));
    assert.ok(body);
    assert.deepEqual(body,dateRequestBody(make(role,{...data,shortlistSwap:false}),act,day(9)));
  }
});
