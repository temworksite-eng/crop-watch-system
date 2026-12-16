import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { readConfig } from '../src/config.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { pushPreview } from '../src/push-preview.js';
import { tr } from '../public/assets/i18n.js';
import { visitActions, visitFilters, visitControls, visitDates, visitTitle, scheduleTitle } from '../public/assets/fieldlens-visits.js';

test('visits use the server day, share role controls and display localized private notices',async()=>{
  const proposal={active:true,today:'2028-02-28',state:'proposed',day:'2028-02-29'};
  const dates=visitDates(proposal);
  assert.equal(dates.length,30);
  assert.equal(dates[0],'2028-02-28');
  assert.equal(dates[1],'2028-03-01');
  assert.equal(dates.at(-1),'2028-03-29');
  assert.equal(visitControls(proposal,'farmer').confirm,true);
  assert.equal(visitControls({...proposal,today:'2028-03-01'},'farmer').confirm,false);
  assert.equal(visitControls({...proposal,state:'confirmed'},'technician').complete,false);
  assert.equal(visitControls({...proposal,state:'confirmed',today:proposal.day},'technician').complete,true);
  assert.equal(visitControls({...proposal,state:'completed'},'technician').propose,false);
  assert.equal(visitControls(proposal,'administrator').propose,false);
  const copy=JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for (const label of [visitTitle,scheduleTitle,...Object.values(visitActions),...Object.values(visitFilters),'Field visit update']) {
    const row=copy.find(([en])=>en===label);
    assert.deepEqual(row,[label,tr(label,'fil'),tr(label,'ceb')]);
    assert.notEqual(row[1],label);
    assert.notEqual(row[2],label);
  }
  for(const locale of ['en','fil','ceb']) assert.equal(pushPreview('field_visit',locale),tr('Field visit update',locale));
});

test('web and mobile visit routes validate input, preserve role boundaries and work independently of publication',async t=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_VISITS:'1'};
  assert.equal(readConfig({CROPWATCH_FIELDLENS_VISITS:'1'}).fieldLensVisits,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_REVIEW:'1'}).fieldLensVisits,false);
  const cfg=readConfig(flags);
  assert.equal(cfg.fieldLensVisits,true);
  assert.equal(cfg.fieldLensAdvisories,false);
  const app=express(), id=randomUUID(), actor=randomUUID(), calls=[];
  let missing=false, notifications=0;
  const db={
    from(table){
      assert.equal(table,'account_preferences');
      const q={select:()=>q,eq:()=>q,maybeSingle:()=>({data:{phone:'+639123456789'}})};
      return q;
    },
    rpc(name,args){
      assert.equal(name,'cw_fieldlens_visits');
      calls.push(args);
      if(missing) return {error:{code:'PGRST202'}};
      if(args.a.revision===3) return {error:{code:'CW409',message:'Updated'}};
      return {data:args.op==='list'?{items:[],page:args.a.page}:{state:'proposed',revision:1}};
    },
  };
  const session=(req,res,next)=>{
    if (!req.get('role')) return res.sendStatus(401);
    req.actor={id:actor,role:req.get('role')};req.db=db;next();
  };
  app.use(express.json());
  for(const prefix of ['/api/mobile','/api','/off'])
    app.use(prefix,incidentRoutes({service:db},session,()=>{notifications++;},true,false,prefix!=='/off'));
  app.use((error,req,res,next)=>res.status(error.status||500).json({message:error.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const call=(url,role,body)=>fetch('http://127.0.0.1:'+server.address().port+url,{
    method:body?'PUT':'GET',headers:{...(role?{role}:{}),'Content-Type':'application/json'},body:JSON.stringify(body)});
  const path='/incidents/'+id+'/visit',list='/fieldlens/visits';
  const proposal={action:'propose',revision:0,day:'2026-12-16'};
  assert.equal((await call('/off'+list,'administrator')).status,404);
  assert.equal((await call('/off'+path,'technician',proposal)).status,404);
  assert.equal(calls.length,0);
  for(const prefix of ['/api','/api/mobile']){
    const url=prefix+path;
    assert.equal((await call(url)).status,401);
    assert.equal((await call(url,'farmer',proposal)).status,403);
    assert.equal((await call(url,'administrator',proposal)).status,403);
    for(const change of [{revision:-1},{revision:'0'},{day:'2026-02-29'},{day:null},{action:'cancel'}])
      assert.equal((await call(url,'technician',{...proposal,...change})).status,422);
    assert.equal((await call(prefix+list+'?filter=constructor','administrator')).status,422);
    assert.equal((await call(prefix+list+'?page=0','technician')).status,422);
    const schedule=await call(prefix+list+'?filter=requested&page=2','administrator');
    assert.equal(schedule.status,200);
    assert.match(schedule.headers.get('cache-control'),/no-store/);
    assert.deepEqual(calls.at(-1),{op:'list',a:{filter:'requested',page:2}});
    assert.equal((await (await call(url,'farmer')).json()).visit.revision,1);
    assert.equal((await call(url,'technician',{...proposal,id:randomUUID(),farmer_id:actor})).status,200);
    assert.deepEqual(calls.at(-1),{op:'propose',a:{day:proposal.day,revision:0,id}});
    assert.equal((await call(url,'farmer',{action:'confirm',revision:3})).status,409);
    assert.equal((await call(url,'farmer',{action:'reschedule',revision:1})).status,200);
    missing=true;
    assert.equal((await call(url,'technician')).status,503);
    assert.equal((await call(url,'technician',proposal)).status,503);
    missing=false;
  }
  assert.equal(notifications,4);
});
