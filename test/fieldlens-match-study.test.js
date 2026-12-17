import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import express from 'express';
import { rankStudy } from '../src/fieldlens/comparison.js';
import { blindPair } from '../src/routes/fieldlens-match-study.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { readConfig } from '../src/config.js';
import { matchSession, practice, scores, studyText } from '../public/assets/fieldlens-match-study.js';

const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_COMPARISON:'1',CROPWATCH_FIELDLENS_MATCH_STUDY:'1'};
test('match study requires review, ordinary comparison and an independent feature flag',()=>{
  assert.equal(readConfig(flags).fieldLensMatchStudy,true);
  for(const key of Object.keys(flags)){
    const config=readConfig({...flags,[key]:'0'});
    assert.equal(config.fieldLensMatchStudy,false);
    if(key.endsWith('STUDY'))assert.equal(config.fieldLensComparison,true);
  }
});

test('the simple baseline uses recency and sign, while Phase 8 ranks the same distinct photos',()=>{
  const images=new Map([['source',{vector:[1,0],digest:'original'}]]);
  const pool={photos:[{ref:'source'}],sign:'spots',candidates:[]};
  function candidate(id,sign,score,digest=id){
    images.set(id,{vector:[score,Math.sqrt(1-score**2)],digest});
    pool.candidates.push({id,sign,photos:[{ref:id}]});
  }
  candidate('copy','spots',1);
  candidate('reupload','spots',.95,'original');
  candidate('latest','spots',.40);
  candidate('duplicate','spots',.95,'latest');
  assert.equal(rankStudy(pool,images).state,'empty');
  candidate('weak','holes',.74);
  assert.equal(rankStudy(pool,images).state,'weak');
  candidate('winner','holes',.92);
  candidate('older','spots',.81);
  const {ai,recent}=rankStudy(pool,images);
  assert.equal(ai.id,'winner');
  assert.equal(recent.id,'latest');
  pool.sign='wilt';
  assert.equal(rankStudy(pool,images).state,'empty');
});

test('blinding uses a stable report order, collapses identical cards and binds the key to the session',()=>{
  const a={id:'one',sign:'holes',photos:[{ref:'private'}]}, b={...a,id:'two'};
  const actor={p_case:'case',p_actor:'staff',p_session:'session'},pool={snapshot:'123'};
  const p=blindPair('test',actor,pool,a,b);
  assert.deepEqual(p.cards,[{sign:'holes',pair:false,reply:false}]);
  assert.equal(p.shared,true);
  assert.notEqual(p.key,blindPair('test',actor,pool,b,a).key);
  const next=blindPair('test',{...actor,p_session:'changed'},pool,a,b);
  assert.notEqual(p.key,next.key);
  assert.equal(next.flip,p.flip);
  assert.notEqual(p.key,blindPair('test',actor,{snapshot:'updated'},a,b).key);
  assert.equal(blindPair('test',actor,pool,a,{...b,photos:[{reply:true}]}).cards.length,2);
  const orders=Array.from({length:24},(_,i)=>blindPair('test',{...actor,p_case:i},pool,a,b).flip);
  assert.equal(new Set(orders).size,2);
});

test('practice uses the same paired denominator and cancellation suppresses late results',async()=>{
  for(const lang of ['en','fil','ceb']){
    const c=studyText(lang);
    assert.ok(Object.values(c).every(x=>x.trim()));
    const result=scores(practice('administrator'),c);
    assert.deepEqual(result.metrics.map(m=>m.value),['8 / 12 (66.7%)','7 / 12 (58.3%)']);
    assert.deepEqual(result.rows[1],[c.unclear,3]);
  }
  let done;
  const s=matchSession('technician','/incidents/example',()=>new Promise(resolve=>{done=resolve;}),()=>{});
  const pending=s.run('refresh');
  s.clear();
  done({state:'ready',cards:[{sign:'holes'}]});
  await pending;
  assert.equal(s.view('en').cards,undefined);
});

test('real MobileNet suggestions stay blinded on both API paths and stale or forged ratings fail',async t=>{
  const app=express(),id=randomUUID(),actor=randomUUID(),session=randomUUID();
  const sample=async name=>new Blob([await readFile(new URL('../public/assets/'+name+'-small.webp',import.meta.url))]);
  const assets={source:await sample('davao-rice'),first:await sample('bukidnon-fields'),second:await sample('mindanao-field')};
  const photo=path=>({ref:'photos/'+randomUUID(),path,reply:false});
  const candidates=['first','second'].map((name,i)=>({id:randomUUID(),photos:[photo(name)],useful:true,sign:i?'holes':'spots'}));
  const pool={state:'ready',snapshot:'private-snapshot',sign:'spots',photos:[photo('source')],candidates};
  let mode,reads=0,downloads=0;
  const saved=[];
  const service={
    storage:{from:()=>({async download(path){
      downloads++;
      return {data:mode==='partial' && path==='second'?null:assets[path]};
    }})},
    async rpc(name,{p_actor,p_session,p_case,op,a}){
      assert.equal(name,'cw_fieldlens_match_study');
      assert.deepEqual([p_actor,p_session,p_case],[actor,session,op==='summary'?null:id]);
      if(op==='summary')return {data:{state:'small'}};
      if(op==='permission')return {data:{allowed:false,enabled:true,revision:0,comparisonRevision:2}};
      if(op==='save'){
        assert.deepEqual(a,{allowed:true,revision:0,comparisonRevision:2});
        return {data:{allowed:true,enabled:true,revision:1,comparisonRevision:2}};
      }
      if(op==='rate'){saved.push(a);return {data:{state:'rated'}};}
      assert.equal(op,'search');
      if(mode==='transfer' && ++reads===2)return {data:{...pool,snapshot:'changed'}};
      if(mode==='off')return {data:{state:'permission'}};
      return {data:pool};
    },
  };
  function auth(req,res,next){
    if(!req.get('role'))return res.sendStatus(401);
    req.actor={id:actor,role:req.get('role')};
    req.authSession={token:'x.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.x'};
    next();
  }
  app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off']){
    const config=readConfig({...flags,CROPWATCH_FIELDLENS_MATCH_STUDY:prefix==='/off'?'0':'1'});
    app.use(prefix,fieldRoutes({...config,secretKey:'fixture'},auth,{service}));
  }
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const path='/incidents/'+id+'/match-study';
  let prefix='/off';
  async function call(role,method,status,body,endpoint=path){
    const res=await fetch('http://127.0.0.1:'+server.address().port+prefix+endpoint,{
      method,headers:{role,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const raw=await res.text();
    assert.equal(res.status,status,raw.slice(0,140));
    if(status===200){
      assert.match(res.headers.get('cache-control'),/no-store/);
      assert.doesNotMatch(raw,/private-|photos\/|path|candidate|useful|similarity|reason|recent|flip|source|[a-f0-9]{8}-[a-f0-9]{4}-/);
      return JSON.parse(raw);
    }
  }
  await call('technician','POST',404);
  for(prefix of ['/api','/api/mobile']){
    await call('','POST',401);
    await call('farmer','POST',403);
    await call('administrator','POST',403);
    await call('technician','GET',403);
    await call('technician','GET',403,null,'/analytics/fieldlens/match-study');
    await call('administrator','GET',200,null,'/analytics/fieldlens/match-study');
    await call('farmer','GET',200);
    await call('farmer','PUT',422,{allowed:true,revision:0});
    await call('farmer','PUT',200,{allowed:true,revision:0,comparisonRevision:2,actor:'other'});
    const previous=downloads;
    mode='off';
    assert.deepEqual(await call('technician','POST',200),{state:'permission'});
    assert.equal(downloads,previous);
    mode='transfer';reads=0;
    await call('technician','POST',409);
    mode='partial';
    assert.deepEqual(await call('technician','POST',200),{state:'incomplete'});
    mode='normal';
    const {state,key,cards}=await call('technician','POST',200);
    assert.equal(state,'ready');
    assert.deepEqual(Object.keys(cards[0]).sort(),['pair','reply','sign']);
    const before=downloads;
    const vote=(key,votes,status)=>call('technician','PUT',status,{key,votes,ai:'client',recent:'client'},path+'/ratings');
    await vote('0'.repeat(64),['yes'],409);
    await vote(key,['invalid'],422);
    await vote(key,cards.length===1?['yes','no']:['yes'],422);
    const choices=cards.map(c=>c.sign==='spots'?'no':'yes');
    assert.deepEqual(await vote(key,choices,200),{state:'rated'});
    assert.equal(saved.at(-1).recent,candidates[0].id);
    assert.equal(saved.at(-1).recentVote,'no');
    assert.equal(saved.at(-1).aiVote,cards.length===1?'no':'yes');
    assert.equal(downloads,before);
    pool.snapshot+='x';
    await vote(key,choices,409);
  }
  assert.equal(saved.length,2);
});
