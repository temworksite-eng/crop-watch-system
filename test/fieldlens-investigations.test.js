import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { checkDays, checkGuidance, checkOptions, checkPayload, completeCheck, dueDays, fieldBrief, fieldCopy, investigation,
  reminderState, sampleLabel, sampleValid, startCheck, suggestedStep, taskFilters, validCheck } from '../public/assets/fieldlens-investigations.js';
import { tr } from '../public/assets/i18n.js';

const entry={assignment:'2026-12-12T00:00:00+00:00',day:'2026-12-16',sign:'spots',extent:'patch',
  evidence:'different',followup:'monitor',notes:'Marks near the edges of older leaves.'};

test('investigations require both earlier flags and have matching localized Android and browser prompts',async()=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1',CROPWATCH_FIELDLENS_INVESTIGATIONS:'1'};
  for(const key in flags) assert.equal(readConfig({...flags,[key]:'0'}).fieldLensInvestigations,false);
  assert.equal(readConfig(flags).fieldLensInvestigations,true);
  const copy=JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for(const en of [...Object.values(investigation),...Object.values(taskFilters),...Object.values(fieldCopy),...Object.values(checkOptions).flatMap(Object.values)]){
    assert.deepEqual(copy.find(([label])=>label===en),[en,tr(en,'fil'),tr(en,'ceb')]);
    assert.notEqual(tr(en,'fil'),en);
    assert.notEqual(tr(en,'ceb'),en);
  }
});

test('field checks restore only the current assignment, exclude used days and ask about evidence and changes',()=>{
  const earlier={...entry,day:'2026-12-15',current:true,extent:'plant'};
  const log={today:entry.day,earliest:'2026-12-14',assignment:entry.assignment,items:[earlier]};
  assert.deepEqual(checkDays(log),[log.today,log.earliest]);
  assert.deepEqual(checkDays({...log,assignment:null}),[]);
  assert.equal(startCheck(log,entry),entry);
  assert.equal(startCheck(log,{...entry,assignment:'old'}).notes,'');
  assert.equal(startCheck(log,earlier).notes,'');
  assert.ok(completeCheck(entry));
  for(const invalid of [{sign:'constructor'},{extent:'all'},{notes:'  '},{followup:''},{evidence:[]},{notes:'z'.repeat(601)}])
    assert.ok(!completeCheck({...entry,...invalid}));
  const [question,...hints]=checkGuidance(entry,log.items,'fil');
  assert.match(question,/bahagi ng dahon/);
  assert.deepEqual(hints,[investigation.mismatch,investigation.wider]);
  for(const changed of [{extent:'unsure'},{sign:'holes'},{day:entry.day}]){
    assert.ok(!checkGuidance(entry,[{...earlier,...changed}],'en').includes(investigation.wider));
  }
});

test('web and Android field logs check staff access, required contact and session identity and whitelist input',async t=>{
  const app=express(), id=randomUUID(), session=randomUUID(), actor=randomUUID();
  let calls=0, error=null;
  const service={async rpc(name,args) {
    calls++;
    assert.equal(name,'cw_fieldlens_investigations');
    assert.deepEqual([args.p_session,args.p_case,args.p_actor],[session,id,actor]);
    if (args.entry) assert.deepEqual(args.entry,entry);
    return error ? {error} : {data:{items:args.entry?[args.entry]:[]}};
  }};
  const auth=(req,res,next)=>{
    if (!req.get('role')) return res.sendStatus(401);
    req.actor={id:actor,role:req.get('role')};
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.x'};
    req.db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{phone:req.get('phone')}})})})})};
    next();
  };
  app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off'])
    app.use(prefix,incidentRoutes({service},auth,null,true,true,true,true,prefix!=='/off'));
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(prefix,role,body,phone='+639123456789')=>fetch('http://127.0.0.1:'+server.address().port+prefix+
    '/incidents/'+id+'/investigations',{method:body?'POST':'GET',headers:{role,phone,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined});
  assert.equal((await call('/off','technician')).status,404);
  assert.equal((await call('/api','')).status,401);
  assert.equal((await call('/api','farmer')).status,403);
  assert.equal((await call('/api','administrator',entry)).status,403);
  assert.equal((await call('/api','technician',entry,'')).status,422);
  assert.equal((await call('/api','technician',{...entry,day:'2026-02-30'})).status,422);
  assert.equal(calls,0);
  for(const prefix of ['/api/mobile','/api']){
    const response=await call(prefix,'administrator');
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.status,200);
    const saved=await call(prefix,'technician',{...entry,notes:'  '+entry.notes+' ',visit:true,p_actor:randomUUID()});
    assert.deepEqual(await saved.json(),{items:[entry]});
  }
  assert.equal(calls,4);
  for(const [code,status] of [['42501',403],['CW409',409],['22023',422]]){
    error={code,message:'private database detail'};
    const response=await call('/api/mobile','technician',entry);
    assert.equal(response.status,status);
    assert.ok(!(await response.text()).includes(error.message));
  }
});

test('sample ranges, date boundaries and reminders use the field day and Philippine clock from the server',()=>{
  const log={today:'2026-12-16',earliest:'2026-12-14',assignment:entry.assignment,items:[]};
  const draft={...entry,inspected:'12',affected:'3',due:'2027-01-15'};
  assert.ok(validCheck(draft,log));
  assert.equal(sampleLabel(draft),'3 / 12 (25%)');
  assert.equal(sampleLabel({...draft,affected:'0'}),'0 / 12 (0%)');
  assert.ok(sampleValid({...draft,inspected:10000,affected:10000}));
  assert.ok(validCheck({...entry,due:''},log));
  assert.equal(dueDays(log,entry.day).length,31);
  assert.equal(dueDays(log,log.earliest).at(0),log.earliest);
  for(const bad of [{assignment:'previous'},{inspected:''},{affected:''},{affected:'13'},{inspected:'01'},{inspected:'10001'},
    {inspected:'2.5'},{affected:-1},{affected:['2']},{due:'2027-01-16'},{due:'2026-12-15'},{day:''}])
    assert.ok(!validCheck({...draft,...bad},log),JSON.stringify(bad));
  assert.equal(reminderState(draft,log.today),'upcoming');
  assert.equal(reminderState({...draft,due:log.today},log.today),'today');
  assert.equal(reminderState({...draft,due:'2026-12-15'},log.today),'overdue');
  assert.equal(reminderState({...draft,finished:'2026-12-16'},log.today),'finished');
  assert.equal(reminderState(entry,log.today),null);
});

test('field guidance combines case evidence without putting the answer, peer sign or staff work in storage',()=>{
  const data={incident:{description:'Leaf marks.\nWhere on the leaf do you see the marks? Along the edge.'},
    assignment:{technician_id:'tech'},fieldlens:{review:{sign:'spots'},advisories:[{title:'Notice A',observation:'seen'}]},
    actions:[{id:'done',action_type:'work_request',target_id:'tech',message:'Handled'},
      {action_type:'work_complete',related_action_id:'done'},
      {action_type:'work_request',target_id:'old',message:'Other assignment'},
      {action_type:'work_request',target_id:'tech',message:'Check west row'}]};
  const rows=fieldBrief(data,'admin','holes','fil');
  assert.deepEqual(rows.map(r=>r.label),[fieldCopy.response,fieldCopy.review,fieldCopy.work,'Farmer’s advisory response',fieldCopy.match]);
  assert.equal(rows[2].text,'Check west row');
  assert.match(rows.at(-1).text,/butas/);
  assert.equal(fieldBrief(data,'admin',null,'en').length,4);
  assert.deepEqual(fieldBrief({},'tech',null,'ceb'),[]);
  assert.deepEqual(checkPayload({...data,...entry,match:'holes',op:'finish',outcome:'staff'}),entry);
  const draft={...entry,evidence:'consistent'};
  assert.equal(suggestedStep({...draft,day:''},[]),null);
  assert.equal(suggestedStep(draft,[],'holes').step,'review');
  assert.equal(suggestedStep({...draft,sign:'mixed'},[]).step,'review');
  assert.equal(suggestedStep(entry,[]).step,'photos');
  assert.equal(suggestedStep(draft,[{...draft,day:'2026-12-15',extent:'plant'}]).step,'revisit');
  assert.equal(suggestedStep({...draft,extent:'unsure'},[]).step,'revisit');
  assert.equal(suggestedStep(draft,[]).step,'monitor');
  assert.ok(checkGuidance(draft,[],'en','yellow').includes(fieldCopy.conflict));
  assert.ok(checkGuidance(draft,[{...draft,day:'2026-12-15',extent:'wide'}],'en').includes(fieldCopy.smaller));
});
