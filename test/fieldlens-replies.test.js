import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { evidenceRequest } from '../public/assets/fieldlens-coach.js';
import { photoRequest } from '../public/assets/fieldlens-review.js';
import { followUpDraft, guidedRound, replyChecklist, replyCopy, replyRound, replyTopics } from '../public/assets/fieldlens-replies.js';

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
  assert.deepEqual(status('May 3 halaman.'),[true,false,false]);
  assert.deepEqual(status('May 12 na hanay.'),[true,false,false]);
  assert.deepEqual(status('I noticed it on May 12.'),[false,true,false]);
  assert.deepEqual(status('A week ago.'),[false,true,false]);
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

const assistantCase={
  incident:{...incident,status:active,description:'I need help.'},assignment,
  fieldlens:{...enabled,coach:true,replyAssistant:true,views:[]},actions:[reply,request],
};
function reviewRows(data,lang='en'){
  const {request,reply,photos,earlier}=guidedRound(data,tech);
  return replyChecklist(request.message,reply.message,photos,lang,earlier);
}

test('follow-up drafts round trip through the farmer guide for every topic selection and language',()=>{
  const all=['part','change','extent','photo','time'];
  for(const lang of ['en','fil','ceb']){
    const c=replyCopy(lang);
    const ask=[c.request,...all.map(key=>c[key+'Ask'])].join(' ');
    const data={...assistantCase,actions:[{...reply,message:'I will check.'},{...request,message:ask}]};
    const rows=reviewRows(data,lang);
    assert.deepEqual(rows.map(row=>row.key),all);
    assert.equal(followUpDraft(rows,[],lang),'');
    for(let mask=1;mask<32;mask++){
      const keys=all.filter((_,i)=>mask & (1<<i));
      const message=followUpDraft(rows,[...keys,keys[0],'manual','untrusted'],lang);
      assert.deepEqual(replyTopics(message),keys);
      assert.equal(message,[c.request,...keys.map(key=>c[key+'Ask'])].join(' '));
      assert.ok(message.length<=2000);
    }
  }
});

test('the assistant proposes only requested gaps and uses only attributable farmer evidence',()=>{
  const c=replyCopy('en');
  const ask={...request,message:'Which part? What color? When? How many rows? Send a photo. Which variety?'};
  const prior={...reply,id:randomUUID(),created_at:'2026-11-05T12:00:00Z',message:'Brown marks.'};
  const history={from_status:waiting,changed_by:farmer.id,actor_role:'farmer',remarks:'Yesterday.',created_at:prior.created_at};
  const data={...assistantCase,incident:{...assistantCase.incident,symptoms:'Leaf'},
    actions:[reply,ask,prior,{...prior,actor_role:'technician',message:'Yesterday.'}],
    fieldlens:{...assistantCase.fieldlens,views:[{reply:false},{...view,actionId:prior.id}]}};
  const selected=['photo','extent','manual','part','time','change'];
  const rows=reviewRows(data);
  assert.deepEqual(rows.map(r=>r.status),[c.inReport,c.priorReply,c.check,c.found,c.check,c.manualReview]);
  assert.equal(followUpDraft(rows,selected,'en'),[c.request,c.timeAsk,c.photoAsk].join(' '));
  assert.equal(followUpDraft(rows,['photo'],'en'),c.request+' '+c.photoAsk);
  assert.equal(followUpDraft(rows,['change','manual','part','extent'],'en'),'');
  const done={...data,history:[history],fieldlens:{...data.fieldlens,views:[view]}};
  assert.equal(followUpDraft(reviewRows(done),selected,'en'),'');
  const quoted={...ask,message:c.partAsk+' '+c.changeAsk};
  for(const other of [{actor_id:'another farmer'},{visibility:'staff'},{actor_role:'administrator'},
    {created_at:reply.created_at},{message:quoted.message},{action_type:'staff_message'}]){
    const clean=reviewRows({...assistantCase,actions:[reply,quoted,{...prior,...other}],
      history:[{...history,remarks:'Yellow leaves.',case_action_id:reply.id}]});
    assert.equal(followUpDraft(clean,selected,'en'),[c.request,c.partAsk,c.changeAsk].join(' '));
  }
});

test('a bare count only carries forward with an unambiguous earlier question',()=>{
  const answer={...reply,message:'I need to look again.'};
  const prior={...reply,id:randomUUID(),created_at:'2026-11-05T12:00:00Z',message:'12'};
  const earlier={...request,id:randomUUID(),created_at:'2026-11-04T12:00:00Z',message:'How many rows?'};
  const countRow=question=>reviewRows({...assistantCase,actions:[answer,request,prior,question]})[0];
  assert.equal(countRow(earlier).status,replyCopy('en').priorReply);
  for(const changes of [{message:'When? How many?'},{visibility:'staff'},{actor_role:'administrator'},
    {created_at:prior.created_at},{action_type:'clarify'}]){
    assert.equal(countRow({...earlier,...changes}).question,replyCopy('en').extentAsk);
  }
});

test('assistant never drafts for disabled, protected, stale or read-only rounds',()=>{
  const data=assistantCase;
  assert.equal(guidedRound(data,admin),null);
  assert.equal(guidedRound(data,{...tech,id:'other'}),null);
  assert.equal(guidedRound({...data,actions:[{...request,id:randomUUID()},reply,request]},tech),null);
  for(const flags of [{study:true},{replies:false},{enabled:false}]){
    assert.equal(guidedRound({...data,fieldlens:{...data.fieldlens,...flags}},tech),null);
  }
  assert.ok(reviewRows({...data,incident:{...data.incident,status:'Verified'}}).every(row=>!row.question));
  for(const flags of [{replyAssistant:false},{coach:false}]){
    assert.ok(reviewRows({...data,fieldlens:{...data.fieldlens,...flags}}).every(row=>!row.question));
  }
  assert.equal(guidedRound({...data,incident,actions:[request]},farmer).earlier,null);
});

test('web and mobile serve the guide only for eligible rounds, preserving coach and rice-study access',async t=>{
  const config=readConfig({CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_STUDY:'1',
    CROPWATCH_FIELDLENS_CASE_BRIEF:'1',CROPWATCH_FIELDLENS_NEXT_STEPS:'1',
    CROPWATCH_FIELDLENS_COACH:'1',CROPWATCH_FIELDLENS_REPLIES:'1',CROPWATCH_FIELDLENS_REPLY_ASSISTANT:'1'});
  assert.equal(config.fieldLensReplies,true);
  assert.equal(config.fieldLensReplyAssistant,true);
  const flags=['REVIEW','COACH','REPLIES','REPLY_ASSISTANT'];
  for(const off of flags)assert.equal(readConfig(Object.fromEntries(flags.map(name=>
    ['CROPWATCH_FIELDLENS_'+name,name===off?'0':'1']))).fieldLensReplyAssistant,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_REPLIES:'1'}).fieldLensReplies,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_COACH:'1',CROPWATCH_FIELDLENS_REPLIES:'1'}).fieldLensReplies,false);
  const rows={incidents:[{...incident}],case_actions:[request],profiles:[farmer,tech,admin],assignment:{...assignment}};
  const db={
    from(table){
      const q={data:rows[table==='cw_my_reports'?'incidents':table]||[],select:()=>q,eq:()=>q,in:()=>q,order:()=>q,maybeSingle:()=>({data:q.data[0]||null})};
      return q;
    },
    rpc(name){return {data:name==='cw_case_assignment'?[{...rows.assignment}]:[]};},
  };
  const session=(req,res,next)=>{req.actor={farmer,technician:tech,administrator:admin}[req.headers.role];req.db=db;next();};
  const app=express();
  for(const prefix of ['/api/mobile','/api','/disabled','/previous']){
    app.use(prefix,incidentRoutes({service:db},session,()=>{},true,false,false,false,false,false,false,true,
      false,false,false,config.fieldLensCoach,prefix!=='/disabled' && config.fieldLensReplies,
      prefix!=='/previous' && config.fieldLensReplyAssistant,config.fieldLensCaseBrief,
      prefix.startsWith('/api') && config.fieldLensNextSteps));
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
    assert.deepEqual((await read(prefix,farmer)).fieldlens,{...enabled,nextSteps:true});
    assert.deepEqual((await read('/previous',farmer)).fieldlens,enabled);
    for(const staff of [tech,admin])assert.equal((await read(prefix,staff)).fieldlens.nextSteps,undefined);
    rows.incidents[0].farmer_id='different-farmer';
    assert.equal((await read(prefix,farmer)).fieldlens.nextSteps,undefined);
    rows.incidents[0].farmer_id=farmer.id;
    assert.equal((await read(prefix,tech)).fieldlens.caseBrief,true);
    assert.equal((await read(prefix,admin)).fieldlens.caseBrief,undefined);
    for(const actor of [admin,tech])assert.equal((await read(prefix,actor)).fieldlens.replies,undefined);
    assert.equal((await read('/disabled',farmer)).fieldlens.replies,undefined);
    for(const crop of ['Rice',' PALAY ','humay']){
      rows.incidents[0].crop=crop;
      assert.equal((await read(prefix,farmer)).fieldlens.replies,undefined);
      assert.equal((await read(prefix,farmer)).fieldlens.nextSteps,undefined);
    }
    rows.incidents[0].status=active;
    rows.case_actions=[reply,request];
    const rice=await read(prefix,tech);
    assert.equal(rice.fieldlens.study,true);
    assert.equal(rice.fieldlens.caseBrief,undefined);
    assert.equal(rice.fieldlens.replies,undefined);
    for(const crop of ['Rice',' PALAY ','humay']){
      rows.incidents[0].crop=crop;
      assert.equal((await read(prefix,tech)).fieldlens.replyAssistant,undefined);
    }
    rows.incidents[0].crop='Corn';
    const reviewed=await read(prefix,tech);
    assert.equal(reviewed.fieldlens.coach,true);
    assert.equal(reviewed.fieldlens.replyAssistant,true);
    assert.equal(reviewed.fieldlens.caseBrief,true);
    assert.equal((await read('/disabled',tech)).fieldlens.caseBrief,undefined);
    assert.equal((await read('/disabled',tech)).fieldlens.replyAssistant,undefined);
    const previous=await read('/previous',tech);
    assert.equal(previous.fieldlens.replies,true);
    assert.equal(previous.fieldlens.replyAssistant,undefined);
    assert.equal(previous.fieldlens.caseBrief,undefined);
    assert.equal(guidedRound(reviewed,tech).reply.id,reply.id);
    assert.equal((await read('/disabled',tech)).fieldlens.coach,true);
    for(const actor of [admin,farmer]){
      const result=await read(prefix,actor);
      assert.equal(result.fieldlens.replies,undefined);
      assert.equal(result.fieldlens.replyAssistant,undefined);
      assert.equal(result.fieldlens.caseBrief,undefined);
    }
    rows.incidents[0].status='Verified';
    const verified=await read(prefix,tech);
    assert.equal(verified.fieldlens.replies,true);
    assert.equal(verified.fieldlens.replyAssistant,undefined);
    assert.equal(verified.fieldlens.caseBrief,true);
    rows.incidents[0].status='Resolved';
    assert.equal((await read(prefix,farmer)).fieldlens.nextSteps,undefined);
    assert.equal((await read(prefix,tech)).fieldlens.caseBrief,undefined);
    rows.incidents[0].status='Assigned';
    rows.assignment.technician_id='transferred';
    assert.equal((await read(prefix,tech)).fieldlens.caseBrief,undefined);
    rows.assignment.technician_id=tech.id;
    assert.equal((await read(prefix,tech)).fieldlens.caseBrief,true);
  }
});
