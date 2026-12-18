import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { farmerSteps, nextCopy, showNextSteps } from '../public/assets/fieldlens-next.js';

const farmer={id:'f',role:'farmer'};
const waiting='Needs More Information';
const request={id:'q',actor_id:'t',actor_role:'technician',visibility:'farmer',action_type:'request_info',
  status_before:'Under Investigation',status_after:waiting,message:'Which leaves? Please send a photo.'};
const incident={farmer_id:farmer.id,crop:'Corn',status:waiting};
const fieldlens={enabled:true,nextSteps:true,visits:true,recovery:true};
const data={incident,actions:[request],fieldlens};
const today='2026-12-17';
const visit={active:true,state:'proposed',today,day:'2026-12-20'};
const task={current:true,action:'share',task:'count',due:today,message:'Count plants in the same two rows.',revision:3};
const plan={active:true,today,state:'waiting',revision:3,items:[task],due:task.due};
const model=(changes={},v=visit,p=plan,lang='en')=>farmerSteps({...data,...changes},farmer,v,p,lang,k=>k,d=>d);
const visitRow=v=>model({},v,null).rows.find(r=>r.source==='case-visit');
const taskRow=p=>model({},null,p).rows.find(r=>r.source==='case-recovery');
const c=nextCopy('en');

test('next steps require opt-in, review, the reporting account and a non-study crop',()=>{
  const flags={CROPWATCH_FIELDLENS_NEXT_STEPS:'1',CROPWATCH_FIELDLENS_REVIEW:'1'};
  assert.equal(readConfig(flags).fieldLensNextSteps,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensNextSteps,false);
  for(const profile of [null,{...farmer,id:'other'},{...farmer,role:'technician'},{...farmer,role:'administrator'}])
    assert.equal(showNextSteps(data,profile),false);
  for(const crop of ['Rice',' PALAY ','humay',null,''])assert.equal(model({incident:{...incident,crop}}),null);
  for(const status of ['Resolved','Rejected','Closed','Submitted','Under Review'])
    assert.equal(model({incident:{...incident,status}}),null);
  for(const change of [{study:true},{enabled:false},{nextSteps:false}])
    assert.equal(model({fieldlens:{...fieldlens,...change}}),null);
});

test('questions, task deadlines and visit decisions are ordered and link to the existing forms',()=>{
  for(const lang of ['en','fil','ceb']){
    const result=model({},visit,plan,lang);
    assert.equal(result.title,nextCopy(lang).title);
    assert.deepEqual(result.rows.map(r=>r.source),['case-actions','case-recovery','case-visit']);
    assert.ok(result.rows.every(r=>r.kind==='action' && r.link));
    assert.equal(result.rows[0].text,request.message);
    assert.equal(result.rows[1].text,task.message);
    assert.ok(result.rows[1].status.includes(nextCopy(lang).dueToday));
  }
  assert.equal(model({}, {...visit,day:'2026-12-15'}).rows[1].source,'case-visit');
  assert.equal(model({incident:{...incident,status:'Assigned'}},null,null),null);
  assert.equal(model({fieldlens:{...fieldlens,recovery:false,visits:false}}).rows.length,1);
});

test('office requests before assignment work and stale, hidden or answered requests cannot supply text',()=>{
  const admin={...request,actor_role:'administrator',status_before:'Under Review',message:'Which barangay?'};
  const legacy={from_status:'Under Review',to_status:waiting,actor_role:'administrator',remarks:admin.message};
  assert.equal(model({actions:[admin]}).rows[0].text,admin.message);
  assert.equal(model({actions:[],history:[legacy]}).rows[0].text,admin.message);
  for(const change of [{visibility:'staff'},{actor_role:'farmer'},{status_before:'Under Review'},
    {actor_id:null},{action_type:'clarify'},{status_after:'Verified'}]){
    const row=model({actions:[{...request,...change},request],history:[legacy]}).rows[0];
    assert.equal(row.text,c.fallback);
  }
  for(const change of [{from_status:waiting},{case_action_id:'q'},{actor_role:'farmer'}])
    assert.equal(model({actions:[],history:[{...legacy,...change},legacy]}).rows[0].text,c.fallback);
  const answered=model({incident:{...incident,status:'Under Investigation'}});
  assert.ok(!JSON.stringify(answered).includes(request.message));
});

test('visits distinguish a proposal, a confirmed visit, a missed date and a reschedule',()=>{
  assert.equal(visitRow(visit).link,c.confirm);
  assert.equal(visitRow({...visit,state:'confirmed'}).kind,'info');
  assert.ok(visitRow({...visit,state:'confirmed',day:today}).status.includes(c.today));
  for(const state of ['proposed','confirmed']){
    const overdue=visitRow({...visit,state,day:'2026-12-01'});
    assert.match(overdue.status,/Past due/);
    assert.equal(overdue.link,c.change);
  }
  const moved=visitRow({...visit,state:'requested',preferred:'2026-12-24'});
  assert.equal(moved.kind,'info');
  assert.ok(moved.text.includes('2026-12-24') && !JSON.stringify(moved).includes(visit.day));
  for(const state of ['cancelled','completed','inactive',null])assert.equal(visitRow({...visit,state}),undefined);
  assert.equal(visitRow({...visit,active:false}),undefined);
});

test('only the current recovery task is actionable and a sent update cannot become a duplicate request',()=>{
  const old='2026-12-12';
  assert.match(taskRow({...plan,due:old,items:[{...task,due:old}]}).status,/Past due/);
  for(const change of [{active:false},{state:'inactive'},{state:'withdrawn'},{state:'finished'},{items:[]},
    {items:[{...task,current:false}]},{items:[{...task,revision:2}]},{items:[{...task,action:'update'},task]}])
    assert.equal(taskRow({...plan,...change}),undefined);
  const reviewed=taskRow({...plan,state:'review',revision:4,items:[
    {current:true,revision:4,action:'update',message:'private update'},task]});
  assert.equal(reviewed.status,c.submitted);
  assert.equal(reviewed.kind,'info');
  assert.equal(reviewed.text,'');
});

test('separate loading and failed reads clear stale dates without masking other tasks or sharing staff fields',()=>{
  const result=farmerSteps(data,farmer,undefined,'error','en',k=>k,d=>d);
  assert.deepEqual(result.rows.map(r=>r.kind),['action','error','loading']);
  assert.equal(result.rows[2].link,'');
  assert.equal(result.rows[1].link,c.planLink);
  assert.equal(visitRow('error').link,c.visitLink);
  const secret='staff-only evidence';
  const summary=model({notes:[{message:secret}],findings:[{assessment:secret}],actions:[
    {...request,action_type:'staff_message',visibility:'staff',message:secret},request]},
    {...visit,private:secret},{...plan,baseline:{message:secret},items:[task,{message:secret}]});
  assert.ok(!JSON.stringify(summary).includes(secret));
});
