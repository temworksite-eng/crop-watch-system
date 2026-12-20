import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readConfig } from '../src/config.js';
import { registerVisits } from '../src/routes/fieldlens-visits.js';
import { feedbackController } from '../public/assets/fieldlens-visit-feedback.js';
import { dateRequestBody,dateRequestModel,dateRequestCopy,dateRequestPrompt } from '../public/assets/fieldlens-date-request.js';


const visit={active:true,state:'completed',today:'2027-01-01',day:'2026-12-31',revision:3};
const stamp='2027-01-01T11:30:00Z';
const feedback={day:visit.day,visitRevision:3,response:'wrong_date',revision:2,submitted:stamp,
  acknowledged:stamp,resolutionEnabled:true};
const sample={day:visit.day,visitRevision:3,feedbackRevision:2,revision:2,stage:'planned',deadlineGuide:true,
  step:'review',due:'2027-01-02',updated:stamp,today:visit.today};

const pending={state:'pending',date:'2027-01-03',revision:1,updated:stamp};
const kept={...pending,state:'kept',revision:2};
const offer={...sample,dateRequest:kept,alternative:visit.today,canDeclineSuggestion:true};
const reply={date:visit.today,declinedAt:stamp};
const savedPlan={...sample,dateRequest:{...kept,revision:3},alternative:null,suggestionReply:reply};

test('Phase 44 separates active and declined suggestions, dates and roles in all languages',()=>{
  for(const role of ['technician','administrator','farmer']){
    const offered=dateRequestModel(offer,role);
    assert.equal(offered.decline,role==='farmer');
    const answered=dateRequestModel(savedPlan,role);
    assert.deepEqual(answered.reply,reply);assert.equal(answered.decline,false);assert.equal(answered.alternative,null);
    assert.equal(answered.request,role==='farmer');
    assert.equal(dateRequestBody({...sample,dateRequest:answered},'decline',''),null);
    assert.equal(dateRequestBody({...sample,dateRequest:offered},'decline',pending.date),null);
    assert.equal(dateRequestModel({...offer,canDeclineSuggestion:false},role).decline,false);
    for(const lang of ['en','fil','ceb']){
      const c=dateRequestCopy(lang),prompt=dateRequestPrompt(c,'decline',{...sample,dateRequest:offered},'',d=>d);
      assert.ok(prompt.includes(offer.due) && prompt.includes(offer.alternative) && prompt.includes(c.declineHelp));
      assert.doesNotMatch(prompt,/undefined|NaN/);
    }
  }
  for(const bad of [{date:'2027-02-29'},{date:sample.due},{date:pending.date},{declinedAt:'invalid'}])
    assert.equal(dateRequestModel({...savedPlan,suggestionReply:{...reply,...bad}},'farmer').reply,null);
  assert.equal(dateRequestModel({...offer,suggestionReply:reply},'farmer').decline,false);
});

test('Phase 44 refuses conflicting drafts, late confirmations and duplicate sends',async()=>{
  let state;const writes=[];
  const controller=feedbackController(visit,'farmer',async(signal,body,kind)=>{
    if(kind==='feedback')return feedback;
    if(!body)return offer;
    writes.push({kind,body});return savedPlan;
  },s=>{state=s;},()=>{});
  await controller.refresh();
  const late=controller.prepareDateRequest('decline');
  controller.selectPreferred(visit.today);await late();
  assert.equal(controller.prepareDateRequest('decline'),null);
  controller.selectPreferred('');
  const superseded=controller.prepareDateRequest('decline');
  await controller.refresh();await superseded();assert.equal(writes.length,0);
  const send=controller.prepareDateRequest('decline');await Promise.all([send(),send()]);
  assert.deepEqual(writes,[{kind:'resolution/suggestion-reply',body:{action:'decline',date:visit.today,
    visitRevision:3,feedbackRevision:2,revision:2,requestRevision:2}}]);
  assert.deepEqual(state.followup.dateRequest.reply,reply);assert.equal(state.followup.due,sample.due);
  assert.equal(controller.prepareDateRequest('decline'),null);controller.dispose();
});

test('Phase 44 requires an eligible farmer, protects the reply route and keeps Phase 42 available',async t=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','VISIT_FEEDBACK','VISIT_RESOLUTION','VISIT_TASKS','WEEK',
    'VISIT_DEADLINES','DEADLINE_GUIDE','DATE_REQUEST','DATE_INBOX','PREFERRED_DATES','DATE_ALTERNATIVE','DATE_SUGGESTIONS','SUGGESTION_REPLY']
    .map(key=>['CROPWATCH_FIELDLENS_'+key,'1']));
  assert.equal(readConfig(flags).fieldLensSuggestionReply,true);
  for(const key of Object.keys(flags))assert.equal(readConfig({...flags,[key]:'0'}).fieldLensSuggestionReply,false);
  const app=express(),actor=randomUUID(),session=randomUUID(),id=randomUUID();
  app.use(express.json());
  let error,params,changed,alerts=0;
  const service={async rpc(name,args){
    if(name==='cw_fieldlens_visit_resolution')return {data:sample};
    if(name==='cw_fieldlens_date_alternative')return {data:{...offer,canDeclineSuggestion:undefined}};
    assert.equal(name,'cw_fieldlens_suggestion_reply');params=args;
    if(error==='malformed')return {data:{...savedPlan,changed:true,suggestionReply:{date:sample.due,declinedAt:stamp}}};
    if(error)return {error:{code:error,message:'private'}};
    if(args.p_action==='read')return {data:{...offer,suggestionReply:null}};
    return {data:{...savedPlan,suggestionReply:{...reply,note:'private'},changed,note:'private'}};
  }};
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={role:req.get('role'),id:actor};
    req.authSession={token:'a.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.b'};
    const prefs={select:()=>prefs,eq:()=>prefs,maybeSingle:()=>({data:{phone:req.get('phone')}})};
    req.db={from:()=>prefs};next();
  }
  for(const root of ['/api/mobile','/api','/off']){
    const router=express.Router();
    registerVisits(router,auth,(req,res,next)=>next(),()=>alerts++,null,null,null,null,service,{
      roles:['technician','farmer','administrator'],dateRequests:true,preferredDates:true,plans:true,dateAlternative:true,suggestionReply:root!=='/off',
    });
    app.use(root,router);
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  for(const root of ['/api','/api/mobile','/off']){
    error=null;
    const url='http://127.0.0.1:'+server.address().port+root+'/incidents/'+id+'/visit/resolution';
    const send={action:'decline',date:visit.today,revision:2,visitRevision:3,feedbackRevision:2,requestRevision:2};
    const call=(role='farmer',body=send,path='/suggestion-reply',phone='09123456789')=>fetch(url+path,{
      method:body?'PUT':'GET',headers:{role,phone,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
    const on=root!=='/off';
    assert.equal((await (await call('farmer',null,'')).json()).canDeclineSuggestion,on?true:undefined);
    assert.equal((await (await call('technician',null,'')).json()).canDeclineSuggestion,undefined);
    if(!on){assert.equal((await call()).status,404);continue;}
    assert.equal((await call('')).status,401);
    for(const role of ['technician','administrator'])assert.equal((await call(role)).status,403);
    assert.equal((await call('technician',null)).status,404);
    assert.equal((await call('farmer',send,'/date-request')).status,403);
    assert.equal((await call('farmer',send,'/suggestion-reply','')).status,422);
    for(const bad of [{date:'2027-02-29'},{actor},{requestRevision:0},{revision:0}])
      assert.equal((await call('farmer',{...send,...bad})).status,422);
    assert.equal((await call('farmer',send,'/suggestion-reply?role=x')).status,422);
    changed=true;alerts=0;const saved=await call();assert.equal(saved.status,200);
    assert.match(saved.headers.get('cache-control'),/no-store/);
    const data=await saved.json();assert.deepEqual(data.suggestionReply,reply);assert.equal(data.alternative,undefined);assert.ok(!data.note);
    assert.deepEqual(params,{p_actor:actor,p_session:session,p_case:id,p_action:'decline',p_visit:3,p_feedback:2,
      p_plan:2,p_revision:2,p_date:visit.today});
    changed=false;await call();assert.equal(alerts,1);
    for(const [code,status] of [['42501',403],['CW409',409],['XX000',503],['malformed',503]]){
      error=code;const r=await call();assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/private/);
    }
    const fallback=await (await call('technician',null,'')).json();
    assert.equal(fallback.canDeclineSuggestion,undefined);assert.equal(fallback.alternative,visit.today);
    assert.equal(alerts,1);
  }
});
