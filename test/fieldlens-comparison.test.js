import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import sharp from 'sharp';
import { readConfig } from '../src/config.js';
import { rankCases } from '../src/fieldlens/comparison.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { questionForSign } from '../public/assets/fieldlens.js';
import { caseGuidance, comparison, comparisonStates } from '../public/assets/fieldlens-comparison.js';
import { tr } from '../public/assets/i18n.js';

test('comparison requires review, with consistent web and Android guidance in three languages',async()=>{
  const flag={CROPWATCH_FIELDLENS_COMPARISON:'1'};
  assert.equal(readConfig(flag).fieldLensComparison,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_REVIEW:'1'}).fieldLensComparison,false);
  const config=readConfig({...flag,CROPWATCH_FIELDLENS_REVIEW:'1'});
  assert.equal(config.fieldLensComparison,true);
  assert.equal(config.fieldLensAdvisories,false);
  const copy=JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for (const en of [...Object.values(comparison),...Object.values(comparisonStates)]) {
    assert.deepEqual(copy.find(([label])=>label===en),[en,tr(en,'fil'),tr(en,'ceb')]);
    assert.notEqual(tr(en,'fil'),en);
    assert.notEqual(tr(en,'ceb'),en);
  }
});

test('comparison reminders follow linked advisory checks and unfinished work on this case only',()=>{
  const data={fieldlens:{advisories:[{observation:'unsure'}],visits:true},incident:{location:{municipalityCode:'1630400000'}},
    actions:[{action_type:'work_request',id:'task',target_id:'tech'}]};
  assert.deepEqual(caseGuidance(data,'tech'),[comparison.linked,comparison.work]);
  assert.deepEqual(caseGuidance(data,'other'),[comparison.linked]);
  data.actions.push({action_type:'work_complete',related_action_id:'task'});
  assert.deepEqual(caseGuidance(data,'tech'),[comparison.linked]);
  data.fieldlens.advisories=[];
  assert.deepEqual(caseGuidance(data,'tech'),[]);
});

test('retrieval needs distinct visual evidence, uses both views, and caps unique results at five',()=>{
  const images=new Map([['a',{vector:[1,0,0]}],['b',{vector:[0,1,0]}]]);
  const pool={photos:[{ref:'a'},{ref:'b'}],candidates:[]};
  function add(ref,sign,score,hash=ref) {
    images.set(ref,{vector:[0,score,Math.sqrt(1-score**2)],digest:hash});
    pool.candidates.push({sign,id:ref,photos:[{ref}]});
  }
  add('weak','spots',0.65);
  add('same','spots',1);
  add('mixed','mixed',0.93);
  assert.deepEqual(rankCases(pool,images),[]);
  add('first','holes',0.88);add('second','spots',0.87);add('duplicate','spots',0.86,'second');
  const rank=()=>rankCases(pool,images).map(m=>m.candidate.id);
  assert.deepEqual(rank(),['first','second']);
  for (const lang of ['en','fil','ceb']) {
    pool.description='Observation\n'+questionForSign('spots',lang)+' Along the edge';
    assert.deepEqual(rank(),['second','first']);
    assert.equal(rankCases(pool,images)[0].reason,'question');
  }
  pool.sign='holes';
  assert.deepEqual(rank(),['first','second']);
  assert.equal(rankCases(pool,images)[0].index,1);
  for (let i=0;i<10;i++) add('extra'+i,'wilt',0.83);
  assert.equal(rank().length,5);
});

test('web and mobile run MobileNetV3 privately, recheck authorization, and bind ratings to the result',async t=>{
  const app=express(), id=randomUUID(), actor=randomUUID(), session=randomUUID(), candidate=randomUUID();
  const view='photos/'+randomUUID(), views=[view], target='media/'+randomUUID();
  const path='/incidents/'+id+'/comparison';
  const sample=async name=>new Blob([await readFile(new URL('../public/assets/'+name+'-small.webp',import.meta.url))]);
  const original=await sample('davao-rice'), similar=await sample('bukidnon-fields');
  const dim=new Blob([await sharp({create:{width:256,height:256,channels:3,background:'#111111'}}).webp().toBuffer()]);
  const pool={allowed:true,snapshot:'private-state',sign:'spots',description:'Sensitive observation',
    photos:[{ref:view,path:'private/source'}],
    candidates:[{id:candidate,sign:'spots',useful:null,photos:[{ref:target,path:'private/match',reply:true}]}]};
  let mode='normal',reads=0,writes=0,downloads=0;
  const service={
    storage:{from:bucket=>({async download(key){
      downloads++;
      assert.equal(bucket,key==='private/source'?'cropwatch-incident-photos':'cropwatch-case-media');
      if (key==='private/source') return {data:mode==='dark'?dim:original};
      assert.equal(key,'private/match');
      return {data:mode==='duplicate'?original:similar};
    }})},
    async rpc(name,{p_actor,p_session,p_case,op,a}){
      assert.equal(name,'cw_fieldlens_comparison');
      assert.deepEqual([p_actor,p_session,p_case],[actor,session,id]);
      if (op==='permission') return {data:{allowed:false,revision:0}};
      if (op==='save') {
        assert.deepEqual(a,{allowed:true,revision:0});
        return {data:{allowed:true,revision:1}};
      }
      if (op==='feedback') {
        assert.deepEqual(a,{views,candidate,snapshot:pool.snapshot,useful:true});
        writes++;
        return {data:{useful:true}};
      }
      assert.equal(op,'search');
      assert.deepEqual(a,{views});
      if (mode==='missing') return {error:{code:'PGRST202'}};
      if (mode==='disabled') return {data:{allowed:false}};
      if (mode==='empty') return {data:{...pool,candidates:[]}};
      if (mode==='transfer' && ++reads===2) return {error:{code:'42501',message:'private details'}};
      return {data:pool};
    },
  };
  const auth=(req,res,next)=>{
    if (!req.get('role')) return res.sendStatus(401);
    req.actor={role:req.get('role'),id:actor};
    req.authSession={token:'test.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.test'};
    next();
  };
  app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off']){
    const flags=readConfig({CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_COMPARISON:prefix==='/off'?'0':'1'});
    app.use(prefix,fieldRoutes({...flags,secretKey:'test-only'},auth,{service}));
  }
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(prefix,role='technician',method='POST',body={views},suffix='')=>
    fetch('http://127.0.0.1:'+server.address().port+prefix+path+suffix,
      {method,headers:{role,'Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(body)});
  assert.equal((await call('/off')).status,404);
  for(const prefix of ['/api','/api/mobile']){
    assert.equal((await call(prefix,'')).status,401);
    for(const role of ['farmer','administrator']) assert.equal((await call(prefix,role)).status,403);
    assert.equal((await call(prefix,'technician','PUT',{allowed:true,revision:0})).status,403);
    assert.equal((await call(prefix,'technician','POST',{views:[view,view]})).status,422);
    assert.equal((await call(prefix,'farmer','PUT',{allowed:'true',revision:0})).status,422);
    assert.deepEqual(await (await call(prefix,'farmer','GET')).json(),{allowed:false,revision:0});
    assert.deepEqual(await (await call(prefix,'farmer','PUT',{allowed:true,revision:0,actor})).json(),{allowed:true,revision:1});
    const before=downloads;
    mode='disabled';
    assert.equal((await (await call(prefix)).json()).state,'permission');
    mode='empty';
    assert.equal((await (await call(prefix)).json()).state,'empty');
    assert.equal(downloads,before);
    mode='normal';
    const response=await call(prefix);
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'),/no-store/);
    const data=await response.json();
    assert.equal(data.state,'results');
    const [match]=data.matches;
    assert.match(match.key,/^[a-f0-9]{64}$/);
    assert.ok(match.similarity>0.8 && match.similarity<0.87);
    assert.equal(match.reason,'review');
    assert.equal(match.reply,true);
    for(const value of [actor,session,id,candidate,target,view,'private','Sensitive','vector','description']) {
      assert.ok(!JSON.stringify(data).includes(value),value);
    }
    const rate=key=>call(prefix,'technician','PUT',{views,key,useful:true,candidate:actor},'/feedback');
    assert.equal((await rate('0'.repeat(64))).status,409);
    assert.equal((await rate(match.key)).status,200);
    pool.snapshot=randomUUID();
    assert.equal((await rate(match.key)).status,409);
    mode='transfer';reads=0;
    assert.equal((await call(prefix)).status,403);
    mode='duplicate';
    assert.equal((await (await call(prefix)).json()).state,'weak');
    mode='dark';
    assert.equal((await (await call(prefix)).json()).state,'quality');
    mode='missing';
    assert.equal((await call(prefix)).status,503);
  }
  assert.equal(writes,2);
});
