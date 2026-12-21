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
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 51 requires Phase 50 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensVisitFreeDates,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensVisitFreeDates,false);
  delete flags.CROPWATCH_FIELDLENS_VISIT_FREE_DATES;
  assert.equal(readConfig(flags).fieldLensRequestImpact,true);
  assert.equal(readConfig(flags).fieldLensVisitFreeDates,false);
  for(const change of [{visitFreeDates:1},{visitFreeDates:false},{requestImpact:false},{preferredDates:false}]){
    const plan=make('farmer',{...data,...change});
    assert.equal(view(plan),null);
  }
});

test('Phase 51 shows the right personal filter on demand and never combines role schedules',()=>{
  assert.equal(view(make('administrator')),null);
  assert.equal(visitFreeModel(farmer,null,guide,{},''),null);
  assert.equal(visitFreeModel(tech,comparison,null,{},''),null);
  assert.equal(view(farmer,null).active,false);
  assert.deepEqual(view(farmer,null).rows,[]);
  assert.deepEqual(view(farmer).rows.map(d=>d.date),[day(3),day(5),day(2)]);
  assert.deepEqual(view(tech).rows.map(d=>d.date),[day(5),day(2),day(3)]);
  for(const plan of [tech,farmer]){
    const first=view(plan);
    assert.equal(first.total,27);
    const all=Array.from({length:first.pages},(_,i)=>view(plan,{page:i+1}).rows).flat();
    assert.equal(new Set(all.map(d=>d.date)).size,27);
    assert.ok(all.every(d=>!d.confirmed && !d.proposed && plan.dateRequest.choices.includes(d.date)));
    assert.equal(all.at(-1).date,day(30));
    assert.equal(view(plan,{before:true,page:9}).page,1);
    assert.equal(view(plan,{before:true}).total,3);
  }
});

test('Phase 51 filtering never changes a selected date, approval body or visit reminder',()=>{
  for(const [p,action] of [[farmer,'request'],[tech,'suggest']]){
    const choice=day(1),original=dateRequestBody(p,action,choice);
    assert.ok(view(p,{before:true},choice).outside);
    assert.ok(!view(p,{page:2},day(2)).outside);
    assert.ok(view(p,{before:true},day(9)).outside);
    assert.deepEqual(dateRequestBody(p,action,choice),original);
    assert.equal(original.date,choice);
    assert.equal(requestImpact({followup:p,preferred:choice,comparison,guide},'en',x=>x).warning,preferredCopy('en').proposalCheck);
  }
});

test('Phase 51 excludes active offers and declined dates, and keeps expired recovery available',()=>{
  const kept={...data,dateRequest:{...data.dateRequest,state:'kept'},suggestionCompare:true};
  const earlier={date:day(3),declinedAt:asOf};
  const expired={...data,expiredRequests:true,dateRequest:{...data.dateRequest,date:day(-1)},previousDecline:earlier};
  for(const plan of [make('farmer',{...kept,alternative:day(3)}),
    make('farmer',{...kept,freshDates:true,suggestionReply:earlier}),make('farmer',expired),make('technician',expired)]){
    const result=view(plan,{before:true},day(3));
    assert.equal(result.outside,true);
    assert.ok(!result.rows.some(r=>r.date===day(3)));
    assert.ok(plan.dateRequest.choices.includes(day(3)));
    if(plan.dateRequest.state==='kept')assert.ok(!result.rows.some(r=>r.date===day(4)));
    else assert.equal(plan.dateRequest.accept,false);
  }
});

test('Phase 51 distinguishes an empty early filter from an entirely booked month in all languages',()=>{
  const booked={...comparison,days:comparison.days.map(row=>({...row,confirmed:1}))};
  const early=view(make('farmer',{...data,due:day(0)}),{before:true});
  const none=visitFreeModel(farmer,booked,null,{before:true},'');
  assert.equal(none.total,0);assert.equal(none.pages,1);
  assert.equal(early.total,0);assert.ok(early.available>0);
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang);
    assert.equal(finderDescription(none,c),c.noMatches);
    assert.equal(finderDescription(early,c),c.noEarly);
    assert.equal(finderDescription(view(farmer,{page:9}),c),c.matches+' · 25–27 / 27');
  }
  assert.equal(preferredModel({...schedule('farmer'),requestRevision:2},farmer),null);
  assert.equal(deadlineModel({...schedule('technician'),revision:2},'technician',tech),null);
});
