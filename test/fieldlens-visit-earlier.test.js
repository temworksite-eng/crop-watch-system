import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,referenceDifference,finderDescription,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 55 requires Phase 54 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensEarlierDates,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensEarlierDates,false);
  delete flags.CROPWATCH_FIELDLENS_EARLIER_DATES;
  assert.equal(readConfig(flags).fieldLensDateReference,true);
  assert.equal(readConfig(flags).fieldLensEarlierDates,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,earlierDates:value});
    assert.equal(view(old,{saved:[day(2),day(3)],reference:day(3),reviewing:true}).earlier,undefined);
    assert.equal(view(old,{}).total,27);
  }
  for(const change of [{visitFreeDates:1},{visitFreeDates:false},{requestImpact:false},{preferredDates:false}]){
    const plan=make('farmer',{...data,...change});
    assert.equal(view(plan),null);
  }
});

const filter={reviewing:true,saved:[day(5),day(30)],reference:day(30),earlierPage:1};
const dates=list=>list.rows.map(row=>row.date);

test('Phase 55 requires a current reference and a private comparison',()=>{
  assert.equal(view(make('administrator'),filter),null);
  assert.equal(visitFreeModel(farmer,null,guide,filter,''),null);
  assert.equal(visitFreeModel(tech,comparison,null,filter,''),null);
  assert.equal(view(make('farmer',{...data,dateReference:false}),filter).earlier,undefined);
  for(const options of [{reference:day(0)},{reference:day(6)},{reference:day(9)},{saved:[day(30)]},{reviewing:false}]){
    assert.equal(view(farmer,{...filter,...options}).earlier,undefined);
  }
  const unchanged=view(farmer,{...filter,earlierPage:0});
  assert.equal(unchanged.earlier.active,false);
  assert.deepEqual(dates(unchanged),filter.saved);
});

test('Phase 55 finds earlier options without extra work across pages, and keeps filters and role scope',()=>{
  for(const [plan,schedule] of [[farmer,comparison],[tech,guide]]){
    for(const before of [false,true])for(let mask=0;mask<128;mask++){
      const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
      const f={...filter,before,weekdays};
      const first=view(plan,f);
      const expected=schedule.days.filter(d=>!d.confirmed && !d.proposed && !d.count &&
        ![day(4),day(5),day(6),day(30)].includes(d.date) && (!before || d.date<day(6)) &&
        (!mask || weekdays.includes(new Date(d.date).getUTCDay()))).map(d=>d.date);
      const all=Array.from({length:first.pages},(_,i)=>dates(view(plan,{...f,earlierPage:i+1}))).flat();
      assert.equal(first.earlier.total,expected.length);
      assert.deepEqual(all,expected);
    }
  }
  assert.deepEqual(dates(view(farmer,filter)),[day(3),day(7),day(8)]);
  assert.deepEqual(dates(view(tech,filter)),[day(7),day(8),day(9)]);
});

test('Phase 55 refreshes counts, removes booked options and handles a lost reference',()=>{
  const next=(index,patch)=>({...comparison,days:comparison.days.map((row,i)=>i===index?{...row,...patch}:row)});
  const show=(i,patch)=>visitFreeModel(farmer,next(i,patch),guide,filter,'');
  assert.equal(dates(show(3,{proposed:1,count:1})).includes(day(3)),false);
  assert.equal(show(30,{confirmed:1,count:1}).earlier,undefined);
  const result=show(30,{followups:2,count:2});
  assert.equal(result.rows[0].date,day(2));
  assert.equal(referenceDifference(result.rows[1],result.earlier.base,preferredCopy('en')),'27 days earlier · 2 fewer tasks');
  const short=view(farmer,{...filter,earlierPage:20,before:true});
  assert.equal(short.page,1);
  assert.deepEqual(dates(short),[day(3)]);
});

test('Phase 55 handles empty and full lists and preserves explicit choice, timing and payload',()=>{
  const saved=[day(2),day(5),day(30)];
  for(const [p,action] of [[farmer,'request'],[tech,'suggest']]){
    const selected=day(8);
    const list=view(p,{...filter,saved},selected);
    assert.equal(list.shortlist.length,3);
    assert.ok(dates(list).includes(selected));
    for(const lang of ['en','fil','ceb']){
      const c=preferredCopy(lang);
      const empty=view(p,{...filter,saved,reference:day(2)},selected);
      assert.equal(empty.earlier.total,0);
      assert.equal(finderDescription(empty,c),c.noEarlier);
      assert.ok(c.findEarlier && c.backToList && c.earlyHelp);
    }
    assert.deepEqual(dateRequestBody(p,action,selected),{action,date:selected,visitRevision:3,
      feedbackRevision:2,revision:1,requestRevision:1});
    assert.equal(requestImpact({followup:p,preferred:selected,comparison,guide},'en',d=>d).timing,'2 days after deadline');
  }
});

test('Phase 55 never restores active offers or declined dates to earlier matches',()=>{
  const kept={...data,dateRequest:{...data.dateRequest,state:'kept'},suggestionCompare:true};
  const decline={date:day(3),declinedAt:asOf};
  for(const source of [{...kept,alternative:day(3)},{...kept,freshDates:true,suggestionReply:decline},
    {...data,previousDecline:decline}]){
    const result=view(make('farmer',source),filter);
    assert.deepEqual(dates(result),[day(7),day(8),day(9)]);
  }
});
