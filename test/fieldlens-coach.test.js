import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { authRoutes } from '../src/routes/auth.js';
import { mobileRoutes } from '../src/routes/mobile.js';
import { readConfig } from '../src/config.js';
import { photoHint, questionForSign, withAnswer } from '../public/assets/fieldlens.js';
import { topics } from '../public/assets/fieldlens-study.js';
import { canCoach, coachCopy, cueRows, evidenceCues, evidenceRequest, photoCheck,
  technicianCues } from '../public/assets/fieldlens-coach.js';

test('coach is opt-in and suppresses all study crops independent of enrollment and arm',()=>{
  const options={CROPWATCH_FIELDLENS_COACH:'1',CROPWATCH_FIELDLENS_REVIEW:'1'};
  assert.equal(readConfig({CROPWATCH_FIELDLENS_COACH:'1'}).fieldLensCoach,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_REVIEW:'1'}).fieldLensCoach,false);
  const all=readConfig(options).fieldLensCoach;
  const study=readConfig({...options,CROPWATCH_FIELDLENS_STUDY:'1'}).fieldLensCoach;
  assert.equal(all,'all');
  assert.equal(study,'non-rice');
  for(const name of ['RiCe',' palay  ','HUMAY']){
    assert.equal(canCoach(name,all),true);
    assert.equal(canCoach(name,study),false);
    assert.equal(canCoach(name,all,true),false);
  }
  for(const scope of [false,undefined,true,'unexpected'])assert.equal(canCoach('Corn',scope),false);
  for(const name of [undefined,'  ',null])assert.equal(canCoach(name,all),false);
  assert.equal(canCoach('Corn',study,true),true);
});

test('web and Android give the same coaching scope only to farmers and keep existing study access',async t=>{
  const app=express();
  const db={from(){
    const q={select:()=>q,eq:()=>q,maybeSingle:()=>({data:{language:'fil'}})};
    return q;
  },rpc:()=>({data:[]})};
  function read(req){
    req.db=db;
    return req.actor={id:'fixture',role:req.headers['x-role']};
  }
  const required=(req,res,next)=>{read(req);next();};
  for(const state of ['off','on']){
    const config=readConfig({CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_STUDY:'1',
      CROPWATCH_FIELDLENS_COACH:state==='on'?'1':'0'});
    app.use('/'+state+'/api/mobile',mobileRoutes(config,null,required));
    app.use('/'+state+'/api',authRoutes(config,null,{required,read}).router);
  }
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  for(const role of ['farmer','technician','administrator']){
    for(const state of ['on','off']){
      const call=async path=>fetch('http://127.0.0.1:'+server.address().port+'/'+state+'/api/'+path,
        {headers:{'x-role':role}}).then(r=>r.json());
      const {profile:web}=await call('context');
      const {profile:android}=await call('mobile/session');
      assert.equal(web.fieldlensCoach,state==='on'&&role==='farmer'?'non-rice':undefined);
      assert.equal(android.fieldlensCoach,web.fieldlensCoach);
      assert.equal(android.fieldlensStudy,role==='farmer'?true:undefined);
      assert.equal(android.language,'fil');
    }
  }
});

const empty={part:false,change:false,extent:false},full={part:true,change:true,extent:true};
test('coach ignores authored Phase 1 prompts and keeps the farmer’s own answer in all languages',()=>{
  for(const language of ['en','fil','ceb']){
    for(const topic of topics){
      const prompt=questionForSign(topic,language);
      assert.deepEqual(evidenceCues('Something changed.\n'+prompt+' '),empty);
      assert.deepEqual(evidenceCues(prompt.toUpperCase().replaceAll(' ','  ')),empty);
      assert.deepEqual(evidenceCues(withAnswer('Something changed.',prompt,'Black spots on leaves in four rows.')),full);
    }
  }
  assert.deepEqual(evidenceCues('I checked on 12/14 at 3 pm.'),empty);
  assert.deepEqual(evidenceCues('Stems look unusual.'),{...empty,part:true});
  assert.deepEqual(evidenceCues('Ragged edges near the ground.'),{...empty,change:true});
  for(const note of ['3 plants have yellowing leaves.','Black spots on the stem in 10% of the field.',
    'May mga butas sa dahon ng limang halaman.','Naay buslot sa dahon sa duha ka tanom.',
    'Nagkadalag ang dahon sa 3 ka tanom.','May batik sa bunga ng 2 sa 8.']){
    assert.deepEqual(evidenceCues(note),full,note);
  }
});

test('assigned technician reviews the submitted farmer evidence and can draft only selected gaps',()=>{
  const profile={id:'t',role:'technician'};
  const reply={action_type:'clarify',visibility:'farmer',actor_role:'farmer',actor_id:'f',message:'Two rows.'};
  const data={assignment:{technician_id:'t'},incident:{farmer_id:'f',status:'Under Investigation',description:'The leaves look unusual.'},
    fieldlens:{enabled:true,coach:true,views:[]},actions:[{...reply,actor_role:'technician'},
      {...reply,actor_id:'other'}, {...reply,visibility:'internal'}, {...reply,action_type:'request_info'}],notes:[{message:'Black spots'}]};
  const cues=technicianCues(data,profile);
  assert.deepEqual(cues,{...empty,part:true,photo:false});
  for(const language of ['en','fil','ceb']){
    const c=coachCopy(language);
    assert.deepEqual(cueRows(cues,c).map(x=>x.question),['',c.changeAsk,c.extentAsk,c.photoAsk]);
    assert.equal(evidenceRequest(cues,['part','unknown','photo','photo','extent'],language),
      [c.request,c.extentAsk,c.photoAsk].join(' '));
    assert.equal(evidenceRequest(cues,['part','unknown'],language),'');
  }
  for(const role of ['administrator','farmer'])assert.equal(technicianCues(data,{...profile,role}),null);
  assert.equal(technicianCues(data,{...profile,id:'other'}),null);
  for(const key of [{coach:false},{study:true},{enabled:false}]){
    assert.equal(technicianCues({...data,fieldlens:{...data.fieldlens,...key}},profile),null);
  }
  data.actions.push(reply);
  data.fieldlens.views.push({ref:'photos/1'});
  data.history=[{actor_role:'farmer',changed_by:'f',from_status:'Needs More Information',remarks:'Brown dots'}];
  assert.deepEqual(technicianCues(data,profile),{...full,photo:true});
  data.incident.status='Verified';
  assert.equal(technicianCues(data,profile),null);
});

test('local photo results distinguish lighting, low detail, focus reminder and manual inspection',()=>{
  const hint=value=>photoHint({width:4,height:4,data:Uint8Array.from({length:64},(_,i)=>value??(i<32?0:160))});
  for(const lang of ['en','fil','ceb']){
    const c=coachCopy(lang);
    for(const [result,text] of [[hint(4),c.dark],[hint(245),c.glare],[hint(125),c.detail],[hint(),c.focus],
      ['',c.manual],[undefined,c.manual],[null,c.checking]])assert.equal(photoCheck(result,c),text);
  }
});
