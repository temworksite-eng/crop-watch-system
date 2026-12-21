import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,filterSuggestionRows,requestImpact}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

test('Phase 58 requires Phase 57 and can be disabled independently',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensFilterSuggestions,true);
  for(const k of Object.keys(flags)) assert.equal(readConfig({...flags,[k]:'0'}).fieldLensFilterSuggestions,false);
  delete flags.CROPWATCH_FIELDLENS_FILTER_SUGGESTIONS;
  assert.equal(readConfig(flags).fieldLensDateTaskLimit,true);
  assert.equal(readConfig(flags).fieldLensFilterSuggestions,false);
  for(const value of ['true',1,false,undefined]){
    const old=make('farmer',{...data,filterSuggestions:value});
    assert.equal(view(old,empty).adjustments,undefined);
    assert.equal(view(old,empty).taskLimit.value,'0');
    assert.equal(view(make('farmer',{...data,dateTaskLimit:value}),empty).adjustments,undefined);
  }
});

const empty={before:true,limit:0,weekdays:[2]};
const search={saved:[day(5),day(10)],reference:day(10),reviewing:true,earlierPage:1};
const apply=(plan,f,idea)=>view(plan,{...f,...idea.next,undo:f,page:1});

test('Phase 58 retains all access, visit and submission exclusions',()=>{
  assert.equal(view(make('administrator'),empty),null);
  assert.equal(visitFreeModel(farmer,null,guide,empty,''),null);
  assert.equal(visitFreeModel(tech,comparison,null,empty,''),null);
  assert.equal(view(farmer,null).adjustments,undefined);
  assert.equal(view(farmer,{...search,earlierPage:0}).adjustments,undefined);
  assert.deepEqual(view(farmer,{}).adjustments,[]);
  const blocked={...comparison,days:comparison.days.map(d=>({...d,confirmed:1}))};
  assert.deepEqual(visitFreeModel(farmer,blocked,null,empty,'').adjustments,[]);
  const item={...farmer.dateRequest,previous:{date:day(3)},reply:{date:day(5)},alternative:day(2)};
  assert.ok(view({...farmer,dateRequest:item},empty).adjustments.every(i=>i.first>day(6)));
});

test('Phase 58 prioritizes the deadline, shows the exact minimum and marks later results',()=>{
  const result=view(tech,empty);
  assert.equal(result.total,0);
  assert.deepEqual(result.adjustments.map(i=>i.first),[day(5),day(2),day(16)]);
  assert.deepEqual(result.adjustments.map(i=>i.later),[false,false,true]);
  assert.equal(result.adjustments[1].raise,2);
  assert.equal(result.adjustments[2].count,3);
  assert.equal(result.adjustments[0].add,5);
  const rows=filterSuggestionRows(result,preferredCopy('en'),'en',d=>d,data.due);
  assert.deepEqual(rows.map(r=>r.label),['Add Friday','Raise task limit to 2','Include dates after the deadline']);
  assert.ok(rows[2].detail.includes('10 days after deadline'));
  for (const lang of ['fil','ceb']){
    const c=preferredCopy(lang),translated=filterSuggestionRows(result,c,lang,d=>d,data.due);
    assert.ok(c.filterIdeas && c.filterHelp && c.undoFilters);
    assert.deepEqual(translated.map(r=>r.key),rows.map(r=>r.key));
    assert.ok(translated.every((r,i)=>r.label!==rows[i].label && r.detail!==rows[i].detail));
  }
});

test('Phase 58 proposes combined changes only if necessary, including a Sunday',()=>{
  const limited={...farmer,dateRequest:{...farmer.dateRequest,choices:[day(7)]}};
  const only={...comparison,days:comparison.days.map((d,i)=>i===7?{...d,count:4,followups:4}:d)};
  const result=visitFreeModel(limited,only,null,empty,'');
  assert.equal(result.adjustments.length,1);
  const [idea]=result.adjustments;
  assert.deepEqual(idea.next,{limit:4,before:false,weekdays:[2,0]});
  assert.equal(idea.count,1);
  assert.equal(idea.first,day(7));
  assert.equal(filterSuggestionRows(result,preferredCopy('en'),'en',d=>d,data.due)[0].label,
    'Include dates after the deadline + Add Sunday + Raise task limit to 4');
});

test('Phase 58 checks previews against actual pages, task limits, weekday sets and both reference searches',()=>{
  let checked=0;
  for(const plan of [farmer,tech])for(const before of [false,true])for(let mask=0;mask<128;mask++){
    const weekdays=[0,1,2,3,4,5,6].filter(id=>mask & (1<<id));
    for(const mode of [{},search,{...search,lighter:true}]){
      const f={...mode,before,weekdays,limit:0};
      const current=view(plan,f);
      const total=current.earlier?.total ?? current.total;
      const pool=view(plan,{...mode,before:false,weekdays:[]});
      assert.equal(current.adjustments.length>0,!total && (pool.earlier?.total ?? pool.total)>0);
      assert.ok(current.adjustments.length<=3);
      assert.equal(new Set(current.adjustments.map(i=>i.key)).size,current.adjustments.length);
      for(const idea of current.adjustments){
        const result=apply(plan,f,idea);
        assert.equal(result.rows[0].date,idea.first);
        assert.equal(result.earlier?.total ?? result.total,idea.count);
        assert.equal(result.canUndo,true);
        assert.equal(idea.later,before && !idea.next.before);
        assert.ok(weekdays.every(d=>idea.next.weekdays.includes(d)));
        assert.equal(idea.next.limit,idea.raise ?? 0);
        checked++;
      }
    }
  }
  assert.ok(checked>500);
});

test('Phase 58 refresh replaces outdated previews and preserves manual choices and request bodies',()=>{
  const old=view(tech,empty,day(8));
  const next={...guide,days:guide.days.map((d,i)=>i===5?{...d,proposed:1}:d)};
  const fresh=visitFreeModel(tech,null,next,empty,day(8));
  assert.ok(!fresh.adjustments.some(i=>i.key===old.adjustments[0].key || i.first===day(5)));
  const f={...empty,...search,lighter:true};
  for (const [plan,action] of [[farmer,'request'],[tech,'suggest']]){
    const choice=day(8),body=dateRequestBody(plan,action,choice);
    const impact=()=>requestImpact({followup:plan,preferred:choice,comparison,guide},'en',d=>d);
    const prior=impact();
    const result=apply(plan,f,view(plan,f,choice).adjustments[0]);
    assert.equal(result.reference,f.reference);
    assert.deepEqual(result.shortlist.map(d=>d.date),f.saved);
    assert.deepEqual(dateRequestBody(plan,action,choice),body);
    assert.deepEqual(impact(),prior);
    assert.ok(!JSON.stringify(body).includes('adjust'));
  }
});
