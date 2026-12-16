import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { readConfig } from '../src/config.js';
import { pushPreview } from '../src/push-preview.js';
import { tr } from '../public/assets/i18n.js';
import * as shared from '../public/assets/fieldlens-recovery.js';

test('Phase 11 needs its own switch and existing investigations, while Phase 10 stays independent',()=>{
  const flags=Object.fromEntries(['REVIEW','VISITS','INVESTIGATIONS','KNOWLEDGE','RECOVERY']
    .map(name=>['CROPWATCH_FIELDLENS_'+name,'1']));
  assert.equal(readConfig({}).fieldLensRecovery,false);
  assert.equal(readConfig(flags).fieldLensRecovery,true);
  for(const key of Object.keys(flags)){
    const result=readConfig({...flags,[key]:'0'});
    assert.equal(result.fieldLensRecovery,key.endsWith('KNOWLEDGE'));
    if(key.endsWith('RECOVERY')) {
      assert.equal(result.fieldLensInvestigations,true);
      assert.equal(result.fieldLensKnowledge,true);
    }
  }
});

test('Recovery controls expose only permitted next steps and use the server calendar',()=>{
  const {recoveryDates,recoveryControls,planHighlights}=shared;
  const dates=recoveryDates('2028-02-28');
  assert.equal(dates.length,31);assert.equal(dates[1],'2028-02-29');assert.equal(dates.at(-1),'2028-03-29');
  const allowed=(state,role,active=true)=>Object.entries(recoveryControls({state,active},role))
    .filter(([,yes])=>yes).map(([key])=>key);
  for(const state of [null,...Object.keys(shared.states)]){
    assert.deepEqual(allowed(state,'administrator'),[]);
    assert.deepEqual(allowed(state,'technician',false),[]);
    assert.deepEqual(allowed(state,'farmer',false),[]);
    assert.deepEqual(allowed(state,'farmer'),state==='waiting'?['update']:[]);
    assert.deepEqual(allowed(state,'technician'),state==='waiting'?['withdraw']:
      state==='review'?['share','finish','withdraw']:['share']);
  }
  const older={current:true,action:'update',change:'same',inspected:8,affected:1};
  const latest={action:'update',change:'help',inspected:20,affected:0};
  const task={current:true,action:'share'},items=[latest,task,older];
  const plan={state:'review',items,today:dates[2],due:dates[0]};
  assert.deepEqual(planHighlights(plan),{latest,task,previous:older,overdue:false,urgent:true});
  for(const boundary of [{current:false,action:'share'},{current:true,action:'finish'},{current:true,action:'withdraw'}])
    assert.equal(planHighlights({...plan,items:[latest,task,boundary,older]}).previous,null);
  assert.equal(planHighlights({...plan,state:'waiting',items:[task]}).overdue,true);
  assert.equal(shared.recoverySample(latest),'0 / 20 (0.0%)');
  assert.equal(shared.suggestTask({followup:'photos',inspected:50}),'photo');
  assert.equal(shared.suggestTask({inspected:50}),'count');
  assert.equal(shared.suggestTask({extent:'wide'}),'spread');
});

test('A newly saved investigation updates only the current assignment and excludes private fields',()=>{
  const privateCheck={notes:'private',outcome:'staff only',day:'2026-12-14',current:true,inspected:10,affected:1};
  const saved=shared.recoveryCheck({assignment:'abc',items:[{...privateCheck,current:false,day:'2026-12-15'},privateCheck]});
  const plan={active:true,assignment:'abc',baseline:null};
  assert.equal(shared.suggestTask(shared.latestBaseline(plan,saved)),'count');
  assert.equal(shared.latestBaseline({...plan,assignment:'other'},saved),null);
  assert.equal(shared.latestBaseline({...plan,active:false},saved),null);
  assert.equal(shared.latestBaseline({...plan,baseline:{day:'2026-12-16'}},saved).day,'2026-12-16');
  assert.doesNotMatch(JSON.stringify(saved),/private|staff only|2026-12-15/);
});

test('A submitted task cannot include staff context or someone else’s identity',()=>{
  const {recoveryBody,sampleInput}=shared;
  const common={assignment:'one',revision:0,message:'Check the lower leaves.'};
  const task={...common,action:'share',due:'2028-02-29',task:'photo'};
  const privateFields={staffNotes:'private',actor_id:'admin',baseline:{},photoReference:'private',match:'other case'};
  assert.deepEqual(recoveryBody({...task,...privateFields,change:'worse',inspected:9,affected:3}),task);
  const update={...common,action:'update',change:'same'};
  assert.deepEqual(recoveryBody({...update,...privateFields,due:'x',task:'photo'}),update);
  for(const bad of [{inspected:4},{affected:3},{inspected:'4',affected:3},{inspected:3,affected:4},
    {inspected:10001,affected:0},{inspected:2.5,affected:0},{change:'constructor'},{action:'__proto__'},
    {message:'a\x00b'},{message:'   '},{revision:0.1},{revision:2147483647}])
    assert.equal(recoveryBody({...update,...bad}),null);
  assert.equal(sampleInput(''),null);
  assert.equal(sampleInput('0'),0);
  assert.ok(Number.isNaN(sampleInput('2e1')));
});

test('Recovery copy and private notification previews match across both apps in all languages',async()=>{
  const rows=JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for(const label of new Set([...Object.values(shared).flatMap(v=>Object.values(v)),'Recovery plan updated'])){
    const row=rows.find(([en])=>en===label);
    assert.deepEqual(row,[label,tr(label,'fil'),tr(label,'ceb')],label);
    assert.notEqual(row[1],label);assert.notEqual(row[2],label);
  }
  for(const lang of ['en','fil','ceb']) assert.equal(pushPreview('field_recovery',lang),tr('Recovery plan updated',lang));
});

test('Recovery summary stays within one plan and excludes staff and personal fields',()=>{
  const update=(revision,affected=8,extra={})=>({action:'update',task:'count',current:true,revision,
    recorded:'2026-12-16',change:'same',inspected:25,affected,message:'PRIVATE',actor:'PRIVATE',...extra});
  const plan={state:'finished',baseline:{notes:'PRIVATE'},items:[
    {current:true,action:'finish',message:'PRIVATE'},update(4,3),{current:true,action:'share'},update(2)]};
  const summary=shared.recoverySummary(plan);
  assert.deepEqual(summary.rows.map(row=>row.sample),['8 / 25 (32.0%)','3 / 25 (12.0%)']);
  assert.equal(summary.delta,'-5 / 25');
  assert.equal(summary.next,shared.summaryCopy.finished);
  assert.doesNotMatch(JSON.stringify(summary),/PRIVATE/);
  for(const boundary of [{action:'finish',current:true},{action:'withdraw',current:true},{action:'share',current:false}]){
    const {count,delta}=shared.recoverySummary({...plan,items:[...plan.items,boundary,update(1,0)]});
    assert.equal(count,2);
    assert.equal(delta,'-5 / 25');
  }
  for (const items of [[],[update(1,3,{current:false})]]) assert.equal(shared.recoverySummary({...plan,items}),null);
  assert.equal(shared.recoverySummary({...plan,state:'inactive'}),null);
  const many=shared.recoverySummary({...plan,items:Array.from({length:9},(_,n)=>update(9-n))});
  assert.equal(many.count,9);
  assert.deepEqual(many.rows.map(r=>r.revision),[5,6,7,8,9]);
});

test('Recovery summary handles urgency, zero, missing and mismatched samples without inferring recovery',()=>{
  const {recoverySummary,summaryCopy}=shared;
  const older={current:true,task:'count',action:'update',change:'same',inspected:25,affected:0};
  const next=extra=>recoverySummary({state:'review',items:[{...older,...extra},older]});
  assert.equal(next({}).delta,'0 / 25');
  assert.equal(next({affected:7}).delta,'+7 / 25');
  assert.equal(next({inspected:35}).different,true);
  assert.equal(next({task:'compare'}).delta,'');
  for(const inspected of [35,null,0,10001]) assert.equal(next({inspected}).delta,'');
  for(const affected of [-1,26,null,1.5]) assert.equal(next({affected}).rows.at(-1).sample,'');
  for(const change of ['help','worse']) assert.equal(next({change}).next,summaryCopy.urgent);
  assert.equal(next({change:'better'}).next,summaryCopy.review);
  const waiting={state:'waiting',due:'2027-03-01',items:[{current:true,action:'share'}]};
  assert.equal(recoverySummary(waiting).next,summaryCopy.first);
  assert.equal(recoverySummary(waiting).due,waiting.due);
  assert.equal(recoverySummary({...waiting,state:'withdrawn'}).due,null);
});
