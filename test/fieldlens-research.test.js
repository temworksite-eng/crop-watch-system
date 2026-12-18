import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import { studyResults } from '../src/fieldlens/study.js';
import { researchCsv, researchSnapshot } from '../src/routes/fieldlens-research.js';
import { researchExample, researchSections, scoreInterval, canExport, researchPath } from '../public/assets/fieldlens-research.js';
import { researchView } from '../public/assets/fieldlens-research-copy.js';
import { researchSession } from '../public/assets/fieldlens-research-session.js';

const flags=Object.fromEntries(['REVIEW','STUDY','QUESTION_REVIEW','FRAMING','COMPARISON','MATCH_STUDY','RESEARCH',
  'PATTERNS','VISITS','INVESTIGATIONS','REPLAY'].map(k=>['CROPWATCH_FIELDLENS_'+k,'1']));
const config=readConfig(flags);
const actor={p_actor:'office',p_session:'session'};
const example=researchExample();

function fixtures(){
  const rice=Array.from({length:60},(_,i)=>({subject:i+1,lang:'fil',arm:i%2?'fixed':'model',
    topic:'spots',detail:'short',outcome:i%3?'complete':'missing',best:i%3?'holes':'spots',
    seconds:32+i,enrolled:i*100,rated:i*100+80,note:'secret-field'}));
  const question=Array.from({length:30},(_,i)=>({id:'secret-id',order:i+1,subject:i+10000,lang:'en',
    topic:'spots',detail:'medium',first:i%2?'none':'spots',second:i%2?'none':'spots',resolution:null}));
  return {study:rice,question_review:question,match_study:{...example.matches.data,private:'secret-pair'},
    framing:{...example.framing.data,previews:['secret-photo']}};
}

function mock(rows){
  const calls=[];
  return {calls,async rpc(name,args){
    calls.push(name);
    const key=name.replace('cw_fieldlens_','');
    assert.equal(args.p_actor,actor.p_actor);
    assert.equal(args.p_session,actor.p_session);
    assert.equal(args.op??args.a.action,key==='question_review'?'list':'summary');
    if(rows[key] instanceof Error)throw rows[key];
    if(typeof rows[key]==='string')return {error:{code:rows[key]}};
    return {data:rows[key]};
  }};
}

test('research flag requires review, individual source switches do not enable other studies',async()=>{
  assert.equal(config.fieldLensResearch,true);
  for(const key of ['RESEARCH','REVIEW'])assert.equal(readConfig({...flags,['CROPWATCH_FIELDLENS_'+key]:'0'}).fieldLensResearch,false);
  const service=mock(fixtures());
  const data=await researchSnapshot({...config,fieldLensStudy:false,fieldLensComparison:false,fieldLensPatterns:false},service,actor);
  assert.deepEqual(service.calls,['cw_fieldlens_framing']);
  assert.deepEqual(researchSections(data).map(x=>x.status),['off','ready','off','off','off']);
});

test('research returns comparable measures without participant data, duplicate model fitting rules or automatic replay',async()=>{
  const rows=fixtures(),service=mock(rows);
  const data=await researchSnapshot(config,service,actor);
  assert.equal(service.calls.length,4);
  assert.deepEqual(data.rice.data,studyResults(rows.study));
  assert.equal(data.rice.data.evaluation.test,12);
  assert.equal(data.labels.data.evaluation.test,6);
  const parts=researchSections(data);
  assert.deepEqual(parts.map(x=>x.status),['ready','ready','permission','ready','ready']);
  assert.deepEqual(parts[3].groups[0].rows.map(r=>[r.n,r.d]),[[16,24],[14,24]]);
  assert.deepEqual(parts[1].groups.slice(1).map(g=>g.rows[0].d),[20,20]);
  const csv=researchCsv(data);
  assert.match(csv,/farmer_cluster/);
  assert.match(csv,/wilson/);
  assert.doesNotMatch(csv,/replay|secret|10000|undefined|NaN|Infinity/);
  assert.doesNotMatch(JSON.stringify(data),/secret|"subject"|"first"|previews|10000/);
  assert.ok(csv.split('\r\n').every(line=>line.split(',').length===14));
  assert.equal(data.replay.data.through.length,7);
});

test('small samples, fixed zero baselines, missed reviews and outages are not treated as successful scores',async()=>{
  const rows=fixtures();
  rows.framing={pending:true};
  rows.match_study={state:'small'};
  rows.study=rows.study.slice(0,9);
  rows.question_review[0].second='none';
  let data=await researchSnapshot(config,mock(rows),actor);
  assert.deepEqual(researchSections(data).map(s=>s.status),['waiting','waiting','permission','waiting','partial']);
  assert.equal(data.labels.data.evaluation,null);
  assert.equal(canExport(data),false);
  assert.throws(()=>researchCsv(data),{status:409});
  rows.study=fixtures().study.map(row=>({...row,outcome:'complete'}));
  rows.framing='503';
  rows.match_study=Error('private error');
  data=await researchSnapshot(config,mock(rows),actor);
  assert.equal(data.framing.state,'unavailable');
  assert.equal(data.matches.state,'unavailable');
  assert.equal(data.rice.data.groups[0].fixed.interval,null);
  const targets=researchSections(data)[0].groups.find(g=>g.title==='targets');
  assert.equal(targets.rows[0].n,null);
  assert.doesNotMatch(researchCsv(data),/private error|agreement"|examples"/);
  rows.match_study='42501';
  await assert.rejects(researchSnapshot(config,mock(rows),actor),{status:403});
});

test('Wilson intervals and all localized study views distinguish practice and missing denominators',()=>{
  assert.deepEqual(scoreInterval(0,10),[0,27.8]);
  assert.deepEqual(scoreInterval(5,10),[23.7,76.3]);
  assert.deepEqual(scoreInterval(10,10),[72.2,100]);
  assert.equal(scoreInterval(0,0),null);
  for(const lang of ['en','fil','ceb'])for(const selected of ['rice','matches','labels','replay','framing']){
    const view=researchView({data:example,selected,areas:[],history:example.history},lang);
    assert.ok(view.badge && !view.canExport && view.groups.length);
    assert.ok(view.notes.every(Boolean));
    assert.ok(view.tabs.every(t=>t.status && t.title && !t.title.includes('undefined')));
    assert.ok(view.groups.every(g=>g.title && g.rows.every(r=>r.label && !/undefined|NaN/.test(r.value))));
  }
});

test('practice, rapid close, file picker cancellation and stale review permission leave no data behind',async()=>{
  let pending,requests=0,saved=0;
  const session=researchSession(async(path,opts)=>{
    requests++;
    if(requests===1)return new Promise(resolve=>{pending=resolve;});
    if(path===researchPath)return {...example,sample:false,asOf:new Date().toISOString()};
    assert.equal(opts.body.confirmed,true);
    throw Object.assign(Error('period'),{status:409});
  },async()=>[{value:'city',label:'Area'}],()=>new Promise(resolve=>{pending=resolve;}),()=>{});
  const first=session.run('refresh');
  session.clear();
  pending(example);await first;
  assert.equal(session.state.data,null);
  session.run('demo');session.run('export');session.run('saveCsv');
  assert.equal(requests,1);
  await session.run('refresh');session.run('export');
  const picking=session.run('saveCsv');session.clear();
  pending(()=>{saved++;});await picking;
  assert.equal(saved,0);assert.equal(requests,2);
  await session.run('refresh');
  session.run('select','replay');await session.run('areas');session.run('area','city');
  await session.run('run');assert.equal(requests,3);
  session.run('confirm');await session.run('run');
  assert.equal(session.state.notice,'stale');
  assert.equal(session.state.data,null);
});
