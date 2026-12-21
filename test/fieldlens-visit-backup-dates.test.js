import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readConfig} from '../src/config.js';
import {dateRequestModel,dateRequestBody} from '../public/assets/fieldlens-date-request.js';
import {preferredModel,preferredCopy,visitFreeModel,backupComparison}
  from '../public/assets/fieldlens-preferred-dates.js';
import {deadlineModel} from '../public/assets/fieldlens-deadline-guide.js';

const day=n=>new Date(Date.UTC(2028,1,27+n)).toISOString().slice(0,10);
const asOf='2028-02-26T16:00:00Z';
const data={stage:'planned',today:day(0),due:day(6),visitRevision:3,feedbackRevision:2,revision:1,
  deadlineGuide:true,preferredDates:true,dateAlternative:true,dateReview:true,requestImpact:true,visitFreeDates:true,preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,filterSuggestions:true,locateDate:true,nearbyDates:true,browseNearby:true,shortlistSwap:true,shortlistPriority:true,schedulePriority:true,backupDates:true,
  dateRequest:{state:'pending',date:day(4),updated:asOf,revision:1}};
const make=(role='farmer',source=data)=>({...source,plan:role==='technician',dateRequest:dateRequestModel(source,role)});
const schedule=role=>({...data,role,asOf,requestRevision:1,days:Array.from({length:31},(_,i)=>({
  date:day(i),confirmed:i===0?1:0,proposed:i===1?1:0,followups:i===2?2:i===10?3:i===9?1:i===8?4:0,
  checks:role==='technician' && i===3?3:0,plans:0}))});
const farmer=make(),tech=make('technician');
const comparison=preferredModel(schedule('farmer'),farmer);
const guide=deadlineModel(schedule('technician'),'technician',tech);
const view=(plan,filter={page:1,before:false},choice='')=>visitFreeModel(plan,comparison,guide,filter,choice);

const show=(saved=[8,9],priority='soonest',opts={},plan=farmer)=>
  view(plan,{reviewing:true,checkSchedule:true,backupPage:1,saved:saved.map(day),priority,...opts});
const display=(finder,lang='en')=>backupComparison(finder,preferredCopy(lang),lang,d=>d,data.due);

test('Phase 65 requires the complete flag chain, a private shortlist and the open schedule comparison',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK','VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY','DECLINED_DATES','REPLACEMENT_REQUESTS','DATE_REVIEW','EXPIRED_REQUESTS','SUGGESTION_COMPARE','REQUEST_IMPACT','VISIT_FREE_DATES','PREFERRED_WEEKDAYS','DATE_SHORTLIST','DATE_REFERENCE','EARLIER_DATES','LIGHTER_DATES','DATE_TASK_LIMIT','FILTER_SUGGESTIONS','LOCATE_DATE','NEARBY_DATES','BROWSE_NEARBY','SHORTLIST_SWAP','SHORTLIST_PRIORITY','SCHEDULE_PRIORITY','BACKUP_DATES']
    .map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
  assert.equal(readConfig(flags).fieldLensBackupDates,true);
  for(const key of Object.keys(flags)) assert.equal(readConfig({...flags,[key]:'0'}).fieldLensBackupDates,false);
  for(const value of [1,'true',false,undefined]){
    const old=show(undefined,undefined,{},make('farmer',{...data,backupDates:value}));
    assert.ok(old.schedule.best);
    assert.equal(display(old),null);
  }
  assert.equal(make('farmer',{...data,schedulePriority:false}).dateRequest.backupDates,undefined);
  for(const opts of [{reviewing:false},{checkSchedule:false},{reference:day(8),earlierPage:1}]){
    assert.equal(display(show(undefined,undefined,opts)),null);
  }
  assert.equal(show(undefined,undefined,{},make('administrator')),null);
  assert.equal(show([2]).backups,undefined);
  assert.equal(visitFreeModel(tech,comparison,null,{reviewing:true,saved:[day(2),day(3)]},''),null);
});

test('Phase 65 ranks all remaining dates by priority and the viewer’s task count',()=>{
  for(const [mode,role,order] of [
    ['soonest',farmer,[3,5,7]],['nearest',farmer,[3,2,7]],
    ['lightest',farmer,[5,2,7]],['lightest',tech,[2,3,7]],
  ]){
    const model=show(undefined,mode,{},role);
    const all=Array.from({length:model.backups.total},(_,i)=>{
      const f=show(undefined,mode,{backupPage:i+1},role);
      assert.deepEqual(f.rows,model.rows);
      assert.deepEqual(f.schedule.best,model.schedule.best);
      assert.ok(f.backups.add);
      return f.backups.row.date;
    });
    assert.deepEqual(all.slice(0,3),order.map(day));
    assert.equal(all.length,24);
    assert.equal(new Set(all).size,all.length);
    for(const key of [0,1,4,6,8,9].map(day).concat(model.schedule.best.pick.date)) assert.ok(!all.includes(key));
  }
});

test('Phase 65 keeps filters, last-page boundaries and the no-backup state',()=>{
  const bestSaved=show([2,3],'soonest',{before:true});
  assert.equal(bestSaved.schedule.extra,null);
  assert.equal(bestSaved.backups.total,1);
  assert.equal(bestSaved.backups.row.date,day(5));
  const none=show([2,3,5],'soonest',{before:true});
  assert.equal(none.backups.total,0);
  assert.equal(none.backups.row,null);
  assert.deepEqual(none.swap.offers,[]);
  const limited=show([8,9],'lightest',{limit:0,before:true,backupPage:99});
  assert.equal(limited.backups.total,1);
  assert.equal(limited.backups.page,1);
  assert.equal(limited.backups.row.date,day(5));
  const weekday=new Date(day(7)).getUTCDay();
  const late=show([8,9],'nearest',{weekdays:[weekday]});
  assert.ok(display(late).late);
  assert.equal(late.backups.row.date,day(14));
  assert.equal(show([8,9],'soonest',{backupPage:999}).backups.row.date,day(30));
});

test('Phase 65 shows the difference from the best date in three languages without changing the draft',()=>{
  const m=show();
  for(const lang of ['en','fil','ceb']){
    const c=preferredCopy(lang),ui=display(m,lang);
    assert.ok(ui.difference.includes(c.backupDelta));
    assert.ok(ui.difference.includes(day(2)));
    assert.ok(ui.difference.includes(c.laterOne));
    assert.ok(ui.difference.includes(c.fewerMany.replace('{n}','2')));
    assert.ok(ui.labelAdd.includes(day(3)));
    assert.ok(!JSON.stringify(ui).includes('{n}'));
  }
  const closed=show(undefined,undefined,{backupPage:0});
  assert.equal(closed.backups.row,null);
  assert.equal(closed.backups.add,'');
});

test('Phase 65 distinguishes a backup replacement from the best match and rejects stale offers',()=>{
  const full=[8,9,11];
  const first=show(full);
  assert.equal(first.backups.add,'');
  const offer=first.swap.offers.find(row=>row.source==='backup');
  assert.equal(offer.row.date,day(3));
  assert.equal(first.swap.offers.find(row=>row.source==='schedule').row.date,day(2));
  const swapKey=offer.key;
  assert.equal(show(full,'soonest',{swapKey}).swap.choices.length,3);
  for(const edited of [{priority:'nearest'},{backupPage:0},{backupPage:2},{checkSchedule:false},{limit:0}]){
    assert.equal(show(full,'soonest',{swapKey,...edited}).swap.pending,undefined);
  }
  for (const field of ['confirmed','proposed','followups']){
    const fresh=schedule('farmer');
    fresh.days[3][field]++;
    const result=visitFreeModel(farmer,preferredModel(fresh,farmer),null,
      {saved:full.map(day),reviewing:true,checkSchedule:true,backupPage:1,swapKey},'');
    assert.equal(result.swap.pending,undefined);
  }
});

test('Phase 65 does not change either date submission contract',()=>{
  for (const role of ['farmer','technician']){
    const action=role==='farmer'?'request':'suggest';
    const body=dateRequestBody(make(role),action,day(3));
    assert.ok(body);
    assert.deepEqual(body,dateRequestBody(make(role,{...data,backupDates:false}),action,day(3)));
  }
});
