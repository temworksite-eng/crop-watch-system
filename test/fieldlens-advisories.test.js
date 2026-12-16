import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import express from 'express';
import { readConfig } from '../src/config.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { accountRoutes } from '../src/routes/accounts.js';
import { localDraft, supportsAdvisory, evidenceHelp, requestHelp, sent, draftHelp, languages } from '../public/assets/fieldlens-advisories.js';
import { questionForSign } from '../public/assets/fieldlens.js';
import { tr } from '../public/assets/i18n.js';

const key='a'.repeat(32);
const brief={id:randomUUID(),area:'1630400000',crop:'Rice',sign:'spots',state:'requested'};
const draft={...localDraft(brief,'Butuan','en',['Crop health']),id:randomUUID()};
const env={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_PATTERNS:'1',CROPWATCH_FIELDLENS_ADVISORIES:'1'};

test('only supported observation prompts enter local drafts in all three languages',async()=>{
  const copy=JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for(const label of [requestHelp,evidenceHelp,sent,draftHelp,'FieldLens · Local advisories','Request local advisory',
    'Save local draft','Connect to load advisories.','Agricultural advisories']) {
    const row=copy.find(([en])=>en===label);
    assert.deepEqual(row,[label,tr(label,'fil'),tr(label,'ceb')]);
    assert.notEqual(row[1],label);
  }
  for(const sign of ['spots','holes','wilt','yellow']) for(const {value} of languages) {
    const d=localDraft({...brief,sign,description:'PRIVATE',current:1234,farmer:'PRIVATE',forecast:'PRIVATE'},
      'Butuan',value,['General notice']);
    assert.ok(d.message.includes(questionForSign(sign,value)));
    assert.doesNotMatch(d.title+d.message,/PRIVATE|1234|outbreak/i);
    assert.ok(d.title.length<=100 && d.message.length<=1200);
    assert.equal(d.category,'General notice');
    assert.equal(d.priority,'normal');
  }
  assert.equal(supportsAdvisory('RICE'),true);
  assert.equal(localDraft({...brief,crop:'Not a standard crop'},'Butuan','en',[]),null);
  assert.equal(localDraft({...brief,sign:'mixed'},'Butuan','en',[]),null);
  assert.equal(localDraft(brief,'Butuan','en',[]).category,'');
});

test('both API prefixes gate requests, isolate staff briefs, preserve ordinary drafts, and restore advisory notifications only when enabled',async t=>{
  for(const name of Object.keys(env)) assert.equal(readConfig({...env,[name]:'0'}).fieldLensAdvisories,false);
  let offline=false;
  const app=express(),calls=[];
  const db={
    from(table){
      if(table==='notifications') {
        let filter=false;
        const query={select:()=>query,order:()=>query,range:()=>query,is:()=>query,eq:()=>query,
          or(value){ if(value.includes('mao_advisory')) filter=true; return query; },
          then(done){done({data:filter?[]:[{advisory_id:draft.id,event_type:'mao_advisory'}],count:filter?0:1});}};
        return query;
      }
      assert.equal(table,'account_preferences');
      const query={select:()=>query,eq:()=>query,maybeSingle:()=>({data:{phone:'+639123456789'}})};
      return query;
    },
    rpc(name,args){
      calls.push([name,args]);
      if(name==='cw_bulletins') return {data:args.op==='list'?{permissions:[{}],items:[]}:draft.id};
      assert.equal(name,'cw_fieldlens_advisories');
      if(offline) return {error:{code:'PGRST202'}};
      if(args.op==='list') return {data:[brief]};
      if(args.op==='request') return args.a.revision===1?{data:true}:{error:{code:'CW409',message:'Changed'}};
      return {data:draft.id};
    },
  };
  const session=(req,res,next)=>{req.actor={id:randomUUID(),role:req.get('x-test-role')}; req.db=db;next();};
  app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off']) {
    const config=readConfig(prefix==='/off'?{}:env);
    app.use(prefix,accountRoutes(config,{service:db},session),fieldRoutes(config,session,{service:db}));
  }
  app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(url,role,body)=>fetch('http://127.0.0.1:'+server.address().port+url,{
    method:body?'POST':'GET',headers:{'x-test-role':role,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const request='/analytics/fieldlens/'+key+'/advisory', board='/field-tools/advisories', confirm={revision:1,confirmed:true};
  assert.equal((await call('/off'+request,'administrator',confirm)).status,404);
  assert.equal((await call('/off'+board,'technician',draft)).status,404);
  assert.equal((await (await call('/off/notifications','farmer')).json()).unread,0);
  for(const base of ['/api','/api/mobile']){
    const path=base+board;
    assert.equal((await call(base+request,'technician',confirm)).status,403);
    assert.equal((await call(base+request,'administrator',{revision:1})).status,422);
    assert.equal((await call(base+request,'administrator',{...confirm,revision:2})).status,409);
    assert.equal((await call(base+request,'administrator',{...confirm,cases:['ignored']})).status,204);
    assert.deepEqual(calls.at(-1),['cw_fieldlens_advisories',{op:'request',a:{key,revision:1}}]);
    assert.equal((await (await call(path,'farmer')).json()).fieldlens,undefined);
    assert.deepEqual((await (await call(path,'technician')).json()).fieldlens,[brief]);
    assert.equal((await call(path,'administrator',draft)).status,403);
    assert.equal((await call(path,'technician',{...draft,brief:'bad'})).status,422);
    assert.equal((await call(path,'technician',{...draft,priority:'urgent'})).status,201);
    assert.equal(calls.at(-1)[1].a.priority,'normal');
    assert.equal((await (await call(base+'/notifications?scope=announcements','farmer')).json()).unread,1);
    offline=true;
    assert.equal((await (await call(path,'administrator')).json()).fieldlens,null);
    assert.equal((await call(path,'technician',{...draft,brief:undefined})).status,201);
    assert.equal(calls.at(-1)[0],'cw_bulletins');
    offline=false;
  }
});
