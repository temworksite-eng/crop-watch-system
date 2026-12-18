import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { studyResults } from '../src/fieldlens/study.js';
import { researchCsv, researchSnapshot } from '../src/routes/fieldlens-research.js';
import { planInput, validatePlan, projectPlan, pilotEvidence } from '../public/assets/fieldlens-pilot.js';
import { researchSession } from '../public/assets/fieldlens-research-session.js';
import { researchExample, researchPath } from '../public/assets/fieldlens-research.js';
import { researchView } from '../public/assets/fieldlens-research-copy.js';

const plan={revision:0,target:40,retention:75,baseline:25};
const settings=Object.fromEntries(['PILOT','REVIEW','RESEARCH','STUDY'].map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
const config=readConfig(settings);

test('pilot planning requires all four switches and accepts bounded whole numbers only',()=>{
  assert.equal(config.fieldLensPilot,true);
  for(const key of Object.keys(settings))assert.equal(readConfig({...settings,[key]:'0'}).fieldLensPilot,false);
  assert.deepEqual(projectPlan(plan),{enroll:54,rate:20});
  const fields={target:'40',baseline:'25',retention:'75'};
  assert.deepEqual(planInput(fields,0),plan);
  for(const target of ['19','-20','1000001','40.2','1e2',' ','40%'])
    assert.equal(planInput({...fields,target},0),null);
  for(const patch of [{retention:0},{baseline:101},{revision:-1},{revision:0.5},{target:'40'},{extra:1}])
    assert.equal(validatePlan({...plan,...patch}),false);
  assert.ok(validatePlan({revision:1,target:20,retention:100,baseline:1}));
});

test('only the administrator snapshot reports distinct reviewed farmers after both arms clear the floor',async()=>{
  const rows=[];
  for(const arm of ['fixed','model'])for(let i=0;i<6;i++)for(let j=0;j<3;j++)rows.push({
    arm,subject:arm+i,seconds:58,lang:'en',outcome:i===0?'mandatory':'missing',
  });
  const calls=[];
  const service={rpc:async(name,args)=>{
    calls.push(name);
    if(name==='cw_fieldlens_study')return {data:rows};
    assert.equal(name,'cw_fieldlens_pilot');
    assert.equal(args.a,null);
    return {data:{...plan,revision:2,updated:'2026-01-01T01:00:00Z',extra:'ignore-me'}};
  }};
  const read=()=>researchSnapshot(config,service,{});
  const d=await read();
  assert.equal(d.rice.data.groups[0].fixed.reviewedFarmers,6);
  assert.equal(d.rice.data.groups[0].model.reviewed,18);
  assert.equal(d.rice.data.groups[0].fixed.mandatory,3);
  assert.equal(d.pilot.data.revision,2);
  assert.doesNotMatch(JSON.stringify(d),/ignore-me|fixed1|"subject"/);
  assert.doesNotMatch(researchCsv(d),/reviewedFarmers|retention|baseline|revision/);
  assert.equal(studyResults(rows).groups[0].fixed.reviewedFarmers,undefined);
  calls.length=0;
  const legacy=await researchSnapshot(config,service,{},false);
  assert.deepEqual(calls,['cw_fieldlens_study']);
  assert.equal(legacy.pilot,undefined);
  assert.equal(legacy.rice.data.groups[0].model.reviewedFarmers,undefined);
  for(const r of rows)if(['fixed1','fixed2'].includes(r.subject))r.outcome=null;
  const partial=await read();
  assert.doesNotMatch(JSON.stringify(partial),/reviewedFarmers/);
  assert.deepEqual(pilotEvidence(partial.rice,plan),{status:'waiting'});
  service.rpc=async name=>name.endsWith('pilot')?{error:{code:'503'}}:{data:rows};
  const down=await read();
  assert.equal(down.rice.state,'ok');
  assert.equal(down.pilot.state,'unavailable');
  service.rpc=async name=>name.endsWith('pilot')?{error:{code:'42501'}}:{data:rows};
  await assert.rejects(read(),{status:403});
});

function compare(fixed={},model={},p=plan){
  const base={starts:100,farmers:70,submitted:80,reviewed:80,reviewedFarmers:50,
    seconds:100,missing:20,mandatory:3,interval:[15,35]};
  return pilotEvidence({state:'ok',data:{groups:[{lang:'all',fixed:{...base,...fixed},
    model:{...base,missing:16,seconds:130,...model}}]}},p);
}

test('plan assumptions never replace observed outcomes, targets are inclusive and checked before rounding',()=>{
  const met=compare();
  assert.equal(met.status,'discuss');
  assert.deepEqual(met.targets.map(t=>t.met),[true,true,true]);
  assert.deepEqual(compare({},{},{...plan,baseline:1,retention:1}).targets,met.targets);
  assert.equal(compare({},{seconds:131}).status,'revisit');
  assert.equal(compare({submitted:82,reviewed:82},{missing:15}).targets[1].met,true);
  assert.equal(compare({submitted:83,reviewed:83},{missing:15}).targets[1].met,false);
  const n={starts:10000,submitted:10000,reviewed:10000};
  const near=compare({...n,missing:5000},{...n,missing:4001});
  assert.equal(near.targets[0].value.toFixed(1),'20.0');
  assert.equal(near.targets[0].met,false);
  const zero=compare({missing:0},{missing:0});
  assert.equal(zero.targets[0].met,null);
  assert.ok(zero.issues.includes('zero'));
  assert.equal(compare({},{interval:null}).status,'limited');
  assert.equal(compare({},{reviewedFarmers:9,interval:null}).arms[1].remaining,31);
  assert.equal(compare({},{},null).status,'limited');
  assert.equal(compare({},{reviewed:81}).status,'unavailable');
  assert.equal(compare({},{reviewedFarmers:4}).status,'unavailable');
});

test('pending reviews test both extremes without treating required inspections as extra contacts',()=>{
  const fixed={submitted:85};
  assert.equal(compare(fixed,{submitted:85}).sensitivity,'couldChange');
  assert.equal(compare(fixed,{submitted:85,missing:0}).sensitivity,'holds');
  assert.equal(compare(fixed,{submitted:85,missing:30}).sensitivity,'stillMiss');
  assert.equal(compare(fixed,{submitted:85,missing:0}).status,'limited');
  assert.equal(compare({missing:0,submitted:85}).sensitivity,null);
  assert.deepEqual(compare({mandatory:42},{mandatory:0}).targets,compare().targets);
});

test('a private preview cannot write sample data or survive a refresh, logout or stale save',async()=>{
  const data={...researchExample(true),sample:false,asOf:'2026-12-18T00:00:00Z'};
  let finish,writes=0;
  const session=researchSession(async(path,options)=>{
    if(path===researchPath)return data;
    writes++;
    assert.equal(path,researchPath+'/pilot');
    assert.equal(options.body.target,60);
    return new Promise(resolve=>{finish=()=>resolve({...options.body,revision:2});});
  },null,null,()=>{});
  const {run,field}=session;
  function preview(){
    run('pilot');run('editPlan');field('target','60');run('previewPlan');
  }
  await run('refresh');run('demo');preview();
  for(const lang of ['en','fil','ceb']){
    const v=researchView(session.state,lang).pilot;
    assert.ok(v.open);
    assert.equal(v.actions.some(a=>a.key==='savePlan'),false);
    assert.doesNotMatch(JSON.stringify(v),/undefined|Infinity|NaN/);
  }
  await run('savePlan');
  assert.equal(writes,0);
  await run('refresh');
  assert.equal(session.state.pilot,null);
  preview();
  const request=run('savePlan');
  run('savePlan');
  assert.equal(writes,1);
  session.clear();
  finish();await request;
  assert.equal(session.state.data,null);
  assert.equal(session.state.pilot,null);
  delete data.pilot;
  await run('refresh');run('demo');
  assert.equal(researchView(session.state,'en').pilot,null);
});
