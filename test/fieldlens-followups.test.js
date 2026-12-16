import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { observations, checkTitle, matchHelp, outcomesTitle, progress, reportDefaults, responseHelp, summaryHelp } from '../public/assets/fieldlens-followups.js';
import { tr } from '../public/assets/i18n.js';

const features={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_PATTERNS:'1',CROPWATCH_FIELDLENS_ADVISORIES:'1',CROPWATCH_FIELDLENS_FOLLOWUPS:'1'};

test('field checks use shared translations, crop and city defaults and separate case and photo progress', async()=>{
  const copy=JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for(const text of [checkTitle,outcomesTitle,...Object.values(observations),responseHelp,matchHelp,summaryHelp,
    'Save field check','FieldLens · Assigned follow-ups','Farmer’s advisory response']) {
    assert.deepEqual(copy.find(([en])=>en===text),[text,tr(text,'fil'),tr(text,'ceb')]);
    assert.notEqual(tr(text,'fil'),text);
  }
  assert.deepEqual(reportDefaults({code:'city',provinceCode:'province'},'Corn'),
    {province_code:'province',municipality_code:'city',crop:'Corn'});
  assert.equal(reportDefaults({code:'city',provinceCode:null},'Rice').province_code,'city');
  assert.deepEqual(reportDefaults(undefined,'Rice'),{});
  assert.deepEqual(progress([{reviewed:true,status:'Verified'},{reviewed:false,status:'Resolved'},{reviewed:false,status:'Closed'}]),
    [['Linked reports',3],['Reports with photo reviews',1],['Resolved or closed',2]]);
  assert.match(await readFile(new URL('../public/cropwatch-worker.js',import.meta.url),'utf8'),/fieldlens-followups\.js/);
});

test('web and Android isolate farmer responses from staff outcomes, reject unsafe links, and preserve the Phase 5 board on rollback',async t=>{
  for(const key of Object.keys(features)) assert.equal(readConfig({...features,[key]:'0'}).fieldLensFollowups,false);
  const id=randomUUID(), report=randomUUID(), endpoint='/field-tools/advisories';
  const own={revision:0,observation:null,report:null,reports:[],closed:false};
  const app=express(), calls=[];
  let missing=false;
  app.use(express.json());
  const db={rpc(name,{op,a}){
    if(name==='cw_bulletins') return {data:{items:[{id,state:'published',title:'Published'}],permissions:[]}};
    if(name==='cw_fieldlens_advisories') return {data:[]};
    assert.equal(name,'cw_fieldlens_followups');
    calls.push({op,a});
    if(missing) return {error:{code:'PGRST202'}};
    if(op==='mine') return {data:own};
    if(op==='outcomes') return {data:[{id,cases:[]}]};
    if(a.revision!==0) return {error:{code:'CW409',message:'Changed'}};
    return {data:{...own,...a,revision:1}};
  }};
  const session=(req,res,next)=>{req.actor={role:req.get('role'),id:randomUUID()};req.db=db;next();};
  for(const prefix of ['/api/mobile','/api','/off']){
    app.use(prefix,fieldRoutes(readConfig({...features,CROPWATCH_FIELDLENS_FOLLOWUPS:prefix==='/off'?'0':'1'}),session,{service:db}));
  }
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(path,role='farmer',body)=>fetch('http://127.0.0.1:'+server.address().port+path,{
    method:body?'PUT':'GET',headers:{role,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const body={revision:0,report,observation:'seen'};
  const off='/off'+endpoint+'/'+id;
  assert.equal((await call(off+'/follow-up','farmer',body)).status,404);
  assert.equal((await (await call(off)).json()).followup,undefined);
  assert.equal(calls.length,0);
  for(const prefix of ['/api','/api/mobile']){
    const board=prefix+endpoint, detail=board+'/'+id, save=detail+'/follow-up';
    assert.equal((await (await call(board)).json()).followups,undefined);
    const farmer=await call(detail);
    assert.match(farmer.headers.get('cache-control'),/no-store/);
    assert.deepEqual((await farmer.json()).followup,own);
    for(const role of ['administrator','technician']){
      assert.deepEqual((await (await call(board,role)).json()).followups,[{id,cases:[]}]);
      assert.equal((await (await call(detail,role)).json()).followup,undefined);
      assert.equal((await call(save,role,body)).status,403);
    }
    for(const change of [{revision:-1},{revision:1.2},{revision:undefined},{observation:'clear'},{observation:'verified'},{report:'bad'}]){
      assert.equal((await call(save,'farmer',{...body,...change})).status,422);
    }
    const response=await call(save,'farmer',{...body,farmer_id:'ignore',cases:[],message:'ignore'});
    assert.equal(response.status,200);
    assert.deepEqual(calls.at(-1),{op:'save',a:{id,...body}});
    assert.equal((await response.json()).followup.revision,1);
    assert.equal((await call(save,'farmer',{revision:0,observation:'clear'})).status,200);
    assert.equal((await call(save,'farmer',{...body,revision:1})).status,409);
    missing=true;
    assert.equal((await (await call(board,'administrator')).json()).followups,null);
    const preserved=await (await call(detail)).json();
    assert.equal(preserved.item.title,'Published');
    assert.equal(preserved.followup.unavailable,true);
    assert.equal((await call(save,'farmer',body)).status,503);
    missing=false;
  }
});
