import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,finderDescription,taskLimitOptions,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 57 requires Phase 56 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensDateTaskLimit,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensDateTaskLimit,false);
  delete flags.CROPWATCH_FIELDLENS_DATE_TASK_LIMIT;
  assert.equal(readConfig(flags).fieldLensLighterDates,true);
  assert.equal(readConfig(flags).fieldLensDateTaskLimit,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,dateTaskLimit:value});
    assert.equal(view(old,{limit:0}).taskLimit,undefined);
    assert.equal(view(old,{limit:0}).total,view(farmer,{}).total);
    assert.equal(view(make('farmer',{...data,lighterDates:value}),{}).taskLimit,undefined);
  }
});

const dates=list=>list.rows.map(row=>row.date);
const weekday=d=>new Date(d.date).getUTCDay();

test('Phase 57 requires a private comparison and ignores invalid ceilings',()=>{
  assert.equal(view(make('administrator')),null);
  assert.equal(visitFreeModel(farmer,null,guide,{},''),null);
  assert.equal(visitFreeModel(tech,comparison,null,{},''),null);
  for(const limit of [undefined,null,NaN,Infinity,'0',false,-1,1.5]){
    assert.deepEqual(view(farmer,{limit}),view(farmer,{}));
  }
  assert.equal(view(farmer,{limit:0}).taskLimit.value,'0');
  assert.equal(view(tech,{limit:0}).total,view(farmer,{limit:0}).total-1);
});

test('Phase 57 counts respect other filters and recompute across pages and weekdays',()=>{
  for(const [plan,snapshot] of [[farmer,comparison],[tech,guide]]){
    for(const before of [false,true])for(let mask=0;mask<128;mask++){
      const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
      const byDeadline=snapshot.days.filter(d=>!d.confirmed && !d.proposed && ![day(4),day(6)].includes(d.date) &&
        (!before || d.date<day(6)));
      const byDay=byDeadline.filter(d=>!mask || weekdays.includes(weekday(d)));
      for(const limit of [0,1,2,3,4]){
        const f={before,weekdays,limit},first=view(plan,f);
        for(const o of first.taskLimit.options){
          assert.equal(o.count,byDay.filter(d=>o.value==='' || d.count<=Number(o.value)).length);
        }
        for(const w of first.weekdays){
          assert.equal(w.count,byDeadline.filter(d=>weekday(d)===w.id && d.count<=limit).length);
        }
        const expected=byDay.filter(d=>d.count<=limit).map(d=>d.date);
        const all=Array.from({length:first.pages},(_,i)=>dates(view(plan,{...f,page:i+1}))).flat();
        assert.equal(first.total,expected.length);
        assert.deepEqual(all.sort(),expected);
      }
    }
  }
});

test('Phase 57 preserves the shortlist, reference and manual date when the limit changes',()=>{
  const f={limit:0,saved:[day(2),day(10)],reference:day(10),reviewing:true};
  for(const [plan,action] of [[farmer,'request'],[tech,'suggest']]){
    const choice=day(8);
    const body=dateRequestBody(plan,action,choice);
    const state={followup:plan,comparison,guide,preferred:choice};
    const before=requestImpact(state,'en',d=>d);
    const result=view(plan,f,choice);
    assert.deepEqual(dates(result),f.saved);
    assert.deepEqual(result.filteredOut,f.saved);
    assert.equal(result.outside,true);
    for(const lighter of [false,true]){
      const search=view(plan,{...f,lighter,earlierPage:1});
      assert.equal(search.earlier.base.date,day(10));
      assert.ok(search.rows.length>0 && search.rows.every(r=>r.count===0));
      assert.ok(!dates(search).includes(day(9)));
    }
    assert.deepEqual(dateRequestBody(plan,action,choice),body);
    assert.deepEqual(requestImpact(state,'en',d=>d),before);
    assert.ok(!JSON.stringify(body).includes('limit'));
  }
});

test('Phase 57 keeps a selected ceiling through refresh without caching counts',()=>{
  const changed={...comparison,days:comparison.days.map(row=>({...row,count:row.count===4?5:row.count}))};
  const filter={limit:4,page:99};
  const fresh=visitFreeModel(farmer,changed,guide,filter,day(8));
  assert.equal(fresh.taskLimit.value,'4');
  assert.deepEqual(fresh.taskLimit.options.map(o=>o.value),['','0','1','2','3','4','5']);
  assert.equal(fresh.total,view(farmer,filter).total-1);
  assert.equal(fresh.page,fresh.pages);
  assert.ok(fresh.outside);
});

test('Phase 57 distinguishes workload, weekday and deadline messages in all languages',()=>{
  const none=view(tech,{limit:0,before:true,weekdays:[2]});
  const weekdayOnly=view(tech,{limit:0,before:true,weekdays:[1]});
  const overdue=view({...tech,due:day(0)},{limit:0,before:true,weekdays:[2]});
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang),options=taskLimitOptions(none.taskLimit,c);
    assert.ok(c.maxTasks && c.noUnderLimit && c.unlimited);
    assert.equal(options[0].label,c.unlimited+' · '+c.oneDate);
    assert.equal(options[1].label,'0 · '+c.dateCount.replace('{n}','0'));
    assert.equal(finderDescription(none,c),c.noUnderLimit);
    assert.equal(finderDescription(weekdayOnly,c),c.noWeekdays);
    assert.equal(finderDescription(overdue,c),c.noEarly);
  }
});
