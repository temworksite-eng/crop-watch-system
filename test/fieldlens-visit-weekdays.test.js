import {randomUUID} from 'node:crypto';
import {priorityCopy,dateInboxModel} from '../public/assets/fieldlens-priorities.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {weekdayName,weekdayDate,dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,finderDescription,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 52 requires Phase 51 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensPreferredWeekdays,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensPreferredWeekdays,false);
  delete flags.CROPWATCH_FIELDLENS_PREFERRED_WEEKDAYS;
  assert.equal(readConfig(flags).fieldLensVisitFreeDates,true);
  assert.equal(readConfig(flags).fieldLensPreferredWeekdays,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,preferredWeekdays:value});
    assert.equal(view(old,{weekdays:[2]}).weekdays,undefined);
    assert.equal(view(old,{weekdays:[2]}).total,27);
  }
  for(const change of [{visitFreeDates:1},{visitFreeDates:false},{requestImpact:false},{preferredDates:false}]){
    const plan=make('farmer',{...data,...change});
    assert.equal(view(plan),null);
  }
});

test('Phase 52 uses local visit-free counts for every weekday subset on either side of leap day',()=>{
  for(const plan of [farmer,tech]) for(const before of [true,false]){
    const list=filter=>Array.from({length:view(plan,filter).pages},(_,i)=>view(plan,{...filter,page:i+1}).rows).flat();
    const all=list({before});
    assert.equal(all.length,before?3:27);
    for(let mask=0;mask<128;mask++){
      const weekdays=[0,1,2,3,4,5,6].filter(i=>mask & (1<<i));
      const selected={before,weekdays};
      const matches=view(plan,selected);
      const expected=all.filter(d=>!mask || weekdays.includes(new Date(d.date).getUTCDay()));
      assert.deepEqual(list(selected),expected);
      assert.equal(matches.total,expected.length);
      assert.deepEqual(matches.weekdays.map(d=>d.id),[1,2,3,4,5,6,0]);
      for(const d of matches.weekdays){
        assert.equal(d.selected,weekdays.includes(d.id));
        assert.equal(d.count,all.filter(row=>new Date(row.date).getUTCDay()===d.id).length);
      }
    }
  }
});

test('Phase 52 handles no weekday matches, keeps manual choices and sends only existing date fields',()=>{
  for(const lang of ['fil','ceb','en']){
    const labels=preferredCopy(lang);
    assert.equal(finderDescription(view(farmer,{before:true,weekdays:[0]}),labels),labels.noWeekdays);
    assert.equal(weekdayName(0,lang),{en:'Sunday',fil:'Linggo',ceb:'Domingo'}[lang]);
    assert.equal(weekdayDate(day(2),lang,'29'),lang==='en'?'Tuesday, 29':'Martes, 29');
  }
  for(const [p,action] of [[farmer,'request'],[tech,'suggest']]){
    assert.equal(view(p,{weekdays:[0]},day(2)).outside,true);
    assert.deepEqual(dateRequestBody(p,action,day(2)),{action,date:day(2),visitRevision:3,feedbackRevision:2,
      revision:1,requestRevision:1});
  }
});

test('Phase 52 never borrows a schedule and only adds calendar labels to administrator previews',()=>{
  const admin=make('administrator');
  assert.equal(view(admin),null);
  assert.equal(visitFreeModel(farmer,null,guide,{},''),null);
  assert.equal(visitFreeModel(tech,comparison,null,{},''),null);
  const impact=requestImpact({followup:admin,comparison,guide},'en',d=>d);
  assert.match(impact.from,/Saturday, 2028-03-04/);
  assert.match(impact.to,/Thursday, 2028-03-02/);
  assert.equal(impact.workload,'');
});

test('Phase 52 pending and review lists preserve wait time, scope and rice exclusions',()=>{
  for (const role of ['farmer','technician','administrator']){
    const row={id:randomUUID(),ref:'CW-52',due:data.due,state:'pending',requested:data.today,
      updated:data.dateRequest.updated,...(role==='farmer'?{crop:'Corn'}:{}),confirmed:4321};
    const payload={today:data.today,asOf:row.updated,page:1,role,filter:'urgent',requestImpact:true,
      counts:{pending:1,expired:0,decisions:0,replacements:0,urgent:1},items:[row]};
    const show=options=>dateInboxModel({...payload,...options},'urgent',1,priorityCopy('en',role),
      v=>v,role,false,true,true).rows[0];
    assert.doesNotMatch(show({}).preference,/Sunday/);
    const enabled=show({preferredWeekdays:true});
    assert.match(enabled.preference,/Sunday, 2028-02-27/);
    assert.match(enabled.visitDate,/Saturday, 2028-03-04/);
    assert.doesNotMatch(JSON.stringify(enabled),/4321|confirmed|workload|weekdays/);
    assert.match(show({}).timing,/Last day to approve/);
    assert.doesNotMatch(JSON.stringify(show({})),/4321|confirmed|workload/);
    for(const flag of ['true',false,undefined])assert.doesNotMatch(show({requestImpact:flag}).preference,/before deadline/);
    if(role==='farmer')assert.throws(()=>show({items:[{...row,crop:'Palay'}]}));
  }
});
