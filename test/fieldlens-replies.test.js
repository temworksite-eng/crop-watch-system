import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { evidenceRequest } from '../public/assets/fieldlens-coach.js';
import { photoRequest } from '../public/assets/fieldlens-review.js';
import { guidedRound, replyChecklist, replyCopy, replyRound, replyTopics } from '../public/assets/fieldlens-replies.js';

const farmer={id:randomUUID(),role:'farmer'}, tech={id:randomUUID(),role:'technician'};
const admin={id:randomUUID(),role:'administrator'};
const waiting='Needs More Information', active='Under Investigation';
const request={id:randomUUID(),actor_id:tech.id,actor_role:tech.role,visibility:'farmer',
  action_type:'request_info',message:'How many rows? When did it start? Please send a photo.',
  status_before:active,status_after:waiting,created_at:'2026-12-01T02:00:00Z'};
const reply={id:randomUUID(),actor_role:farmer.role,actor_id:farmer.id,action_type:'clarify',visibility:'farmer',
  status_before:waiting,status_after:active,created_at:'2026-12-02T02:00:00Z',message:'Two rows.'};
const incident={id:randomUUID(),farmer_id:farmer.id,status:waiting,crop:'Corn',description:'Yesterday. Yellow leaves in 10 rows.'};
const assignment={technician_id:tech.id};
const enabled={enabled:true,replies:true};
const view={reply:true,actionId:reply.id,ref:'media/'+randomUUID()};

test('Phase 20 prompts produce exactly the selected topics across languages',()=>{
  const cues={part:false,change:false,extent:false,photo:false};
  for(const lang of ['en','fil','ceb']){
    const c=replyCopy(lang);
    for(let mask=1;mask<16;mask++){
      const keys=Object.keys(cues).filter((_,i)=>mask & (1<<i));
      const message=evidenceRequest(cues,keys,lang);
      assert.deepEqual(replyTopics(message),keys);
      assert.ok(replyChecklist(message,message,0,lang).every(row=>!row.present));
      assert.ok(replyChecklist(message,'Black spots on leaves in two rows.',1,lang).every(row=>row.present));
    }
    assert.ok(c.guide && c.review && c.timeHint && c.manualReview);
  }
  assert.deepEqual(replyTopics(photoRequest),['photo','change']);
  assert.deepEqual(replyTopics('How many days and how many plants?'),['extent','time']);
  assert.deepEqual(replyTopics('Pila ka adlaw?'),['time']);
  assert.equal(replyChecklist('Ilang araw?', 'Tatlong araw.',0,'fil')[0].present,true);
  assert.equal(replyChecklist('How many plants?', '12',0,'en')[0].present,true);
  assert.equal(replyChecklist('How many plants? When?', '12',0,'en')[0].present,false);
  assert.deepEqual(replyTopics('When did it start?\nWhat color do you see? How many rows? Attach a picture.'),
    ['time','change','extent','photo']);
  assert.deepEqual(replyTopics('Kailan nagsimula? Ilang halaman? Magpadala ng larawan.'),['time','extent','photo']);
  assert.deepEqual(replyTopics('Kanus-a nagsugod? Pila ka tanom? Palihog padala og litrato.'),['time','extent','photo']);
  assert.deepEqual(replyTopics('How many plants? How many rows? Which variety?'),['extent','manual']);
  assert.deepEqual(replyTopics('No photo needed. Which variety?'),['manual']);
});

test('checklist uses only the new answer, never marks unrecognized questions complete',()=>{
  const status=(text,count=0)=>replyChecklist(request.message,text,count,'en').map(r=>r.present);
  assert.deepEqual(status(''),[false,false,false]);
  assert.deepEqual(status('I checked it yesterday.'),[false,true,false]);
  assert.deepEqual(status('Gahapon, upat ka tanom.',1),[true,true,true]);
  assert.deepEqual(status('Tatlong halaman kahapon.',1),[true,true,true]);
  assert.deepEqual(status('How many rows? 3 rows.'),[true,false,false]);
  assert.deepEqual(status('2026-12-07'),[false,true,false]);
  const unknown=replyChecklist('Which seed variety?',incident.description,3,'en');
  assert.equal(unknown[0].status,replyCopy('en').manualReview);
  assert.equal(unknown[0].present,false);
});

test('latest round is scoped to the reporting farmer and assigned technician, including after transfer',()=>{
  const prior={...reply,id:randomUUID(),message:incident.description,created_at:'2026-11-29T02:00:00Z'};
  const old={...request,id:randomUUID(),message:'Which part?'};
  const note={action_type:'staff_message',visibility:'staff',message:'Yesterday.'};
  const data={incident,assignment,fieldlens:enabled,actions:[note,request,prior,old]};
  assert.equal(guidedRound(data,farmer).request.id,request.id);
  for(const actor of [tech,admin,{...farmer,id:'someone else'}])assert.equal(guidedRound(data,actor),null);
  for(const fieldlens of [{...enabled,study:true},{enabled:true},{replies:true},undefined]){
    assert.equal(guidedRound({...data,fieldlens},farmer),null);
  }
  for(const changes of [{actor_role:'administrator'},{visibility:'staff'},{message:' '},{status_before:'Under Review'}]){
    assert.equal(replyRound({...data,actions:[{...request,...changes},prior,old]},farmer),null);
  }
  const answered={...data,incident:{...incident,status:active},actions:[reply,...data.actions],
    fieldlens:{...enabled,views:[view,{...view,actionId:prior.id},{reply:false}]}};
  const current=guidedRound(answered,tech);
  assert.equal(current.request.id,request.id);
  assert.equal(current.reply.id,reply.id);
  assert.equal(current.photos,1);
  assert.deepEqual(replyChecklist(current.request.message,current.reply.message,current.photos,'en').map(row=>row.present),
    [true,false,true]);
  for(const actor of [admin,farmer,{...tech,id:'other'}])assert.equal(guidedRound(answered,actor),null);
  const transfer={...answered,assignment:{technician_id:'other'}};
  assert.equal(guidedRound(transfer,tech),null);
  assert.equal(guidedRound(transfer,{...tech,id:'other'}).reply.id,reply.id);
  for(const changes of [{actor_id:'wrong'},{actor_role:'technician'},{visibility:'staff'},
    {status_after:'Under Review'},{created_at:request.created_at}]){
    assert.equal(guidedRound({...answered,actions:[{...reply,...changes},...data.actions]},tech),null);
  }
  assert.equal(guidedRound({...answered,actions:[request,...answered.actions]},tech),null);
  assert.equal(guidedRound({...answered,incident:{...incident,status:'Closed'}},tech),null);
});

test('web and mobile serve the guide only for eligible rounds, preserving coach and rice-study access',async t=>{
  const config=readConfig({CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_STUDY:'1',
    CROPWATCH_FIELDLENS_COACH:'1',CROPWATCH_FIELDLENS_REPLIES:'1'});
  assert.equal(config.fieldLensReplies,true);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_REPLIES:'1'}).fieldLensReplies,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_COACH:'1',CROPWATCH_FIELDLENS_REPLIES:'1'}).fieldLensReplies,false);
  const rows={incidents:[{...incident}],case_actions:[request],profiles:[farmer,tech,admin]};
  const db={
    from(table){
      const q={data:rows[table]||[],select:()=>q,eq:()=>q,in:()=>q,order:()=>q,maybeSingle:()=>({data:q.data[0]||null})};
      return q;
    },
    rpc(name){return {data:name==='cw_case_assignment'?[{...assignment}]:[]};},
  };
  const session=(req,res,next)=>{req.actor={farmer,technician:tech,administrator:admin}[req.headers.role];req.db=db;next();};
  const app=express();
  for(const prefix of ['/api/mobile','/api','/disabled']){
    app.use(prefix,incidentRoutes({service:db},session,()=>{},true,false,false,false,false,false,false,true,
      false,false,false,config.fieldLensCoach,prefix!=='/disabled' && config.fieldLensReplies));
  }
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const read=async (prefix,actor)=>{
    const result=await fetch('http://127.0.0.1:'+server.address().port+prefix+'/incidents/'+incident.id,
      {headers:{role:actor.role}});
    assert.equal(result.status,200);
    return result.json();
  };
  for(const prefix of ['/api','/api/mobile']){
    rows.incidents[0]={...incident};
    rows.case_actions=[request];
    assert.deepEqual((await read(prefix,farmer)).fieldlens,enabled);
    for(const actor of [admin,tech])assert.equal((await read(prefix,actor)).fieldlens.replies,undefined);
    assert.equal((await read('/disabled',farmer)).fieldlens.replies,undefined);
    for(const crop of ['Rice',' PALAY ','humay']){
      rows.incidents[0].crop=crop;
      assert.equal((await read(prefix,farmer)).fieldlens.replies,undefined);
    }
    rows.incidents[0].status=active;
    rows.case_actions=[reply,request];
    const rice=await read(prefix,tech);
    assert.equal(rice.fieldlens.study,true);
    assert.equal(rice.fieldlens.replies,undefined);
    rows.incidents[0].crop='Corn';
    const reviewed=await read(prefix,tech);
    assert.equal(reviewed.fieldlens.coach,true);
    assert.equal(guidedRound(reviewed,tech).reply.id,reply.id);
    assert.equal((await read('/disabled',tech)).fieldlens.coach,true);
    for(const actor of [admin,farmer])assert.equal((await read(prefix,actor)).fieldlens.replies,undefined);
  }
});
