import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { briefAllowed, briefCopy, briefVisit, caseBrief, photoCount } from '../public/assets/fieldlens-brief.js';

const tech={id:'t',role:'technician'};
const active='Under Investigation',waiting='Needs More Information';
const incident={farmer_id:'f',status:active,crop:'Corn',description:'Yellow leaves.'};
const assignment={technician_id:'t'};
const request={id:'q',actor_id:'t',actor_role:'technician',action_type:'request_info',visibility:'farmer',
  status_before:active,status_after:waiting,created_at:'2026-12-10T01:00:00Z',
  message:'Which part? How many rows? When did it start? Send a photo.'};
const reply={id:'a',actor_id:'f',actor_role:'farmer',action_type:'clarify',visibility:'farmer',
  status_before:waiting,status_after:active,created_at:'2026-12-11T01:00:00Z',message:'Three rows.'};
const older={...reply,id:'old',created_at:'2026-12-05T01:00:00Z',message:'I first noticed it yesterday.'};
const fieldlens={enabled:true,coach:true,replies:true,replyAssistant:true,caseBrief:true,
  views:[{reply:false,ref:'private image'},{reply:true,actionId:'old'}]};
const data={incident,assignment,fieldlens,actions:[reply,request,older]};
const c=briefCopy('en');
const brief=(changes={})=>caseBrief({...data,...changes},tech,'en');

test('brief defaults off, requires the earlier coaching tools, and works without analytics or visits',()=>{
  const flags=['REVIEW','COACH','REPLIES','REPLY_ASSISTANT','CASE_BRIEF'];
  const env=Object.fromEntries(flags.map(key=>['CROPWATCH_FIELDLENS_'+key,'1']));
  for(const key of Object.keys(env))assert.equal(readConfig({...env,[key]:undefined}).fieldLensCaseBrief,false);
  assert.equal(readConfig(env).fieldLensCaseBrief,true);
  assert.equal(readConfig(env).fieldLensEvidence,false);
});

test('brief rejects protected crops, closed cases, other roles and a stale assignment on either client',()=>{
  for(const crop of [' RICE ','palay','HuMay',null,' '])assert.equal(brief({incident:{...incident,crop}}),null);
  for(const status of ['Rejected','Closed','Resolved','Submitted','Under Review'])
    assert.equal(briefAllowed({...incident,status},assignment,tech),false);
  for(const profile of [{...tech,id:'other'},{...tech,role:'farmer'},{...tech,role:'administrator'},null])
    assert.equal(caseBrief(data,profile,'en'),null);
  for(const flags of [{enabled:false},{caseBrief:false},{study:true}])
    assert.equal(brief({fieldlens:{...fieldlens,...flags}}),null);
  assert.equal(brief({assignment:null}),null);
  assert.equal(brief({incident:{...incident,farmer_id:undefined}}),null);
});

test('the latest pair uses report and earlier cues but requires new photos on this reply',()=>{
  for(const lang of ['en','fil','ceb']){
    const {c,records,older,focus,topics}=caseBrief(data,tech,lang);
    assert.deepEqual(records.map(item=>item.source),['case-report','action-q','action-a']);
    assert.deepEqual(records.map(item=>item.photos),[1,undefined,0]);
    assert.equal(older[0].photos,1);
    assert.equal(photoCount(records[0].photos,c),c.oneImage);
    assert.equal(photoCount(records[1].photos,c),'');
    assert.equal(photoCount(records[2].photos,c),c.noImages);
    assert.equal(photoCount(3,c),'3 '+c.images);
    assert.equal(focus,c.gaps);
    assert.deepEqual(topics,[c.photo]);
  }
  const updated=brief({fieldlens:{...fieldlens,views:[...fieldlens.views,{reply:true,actionId:'a'}]}});
  assert.deepEqual(updated.topics,[]);
  assert.equal(updated.focus,c.matched);
  assert.equal(updated.review,true);
  assert.equal(updated.records[2].photos,1);
  const verified=brief({incident:{...incident,status:'Verified'},fieldlens:{...fieldlens,replyAssistant:false,coach:false}});
  assert.deepEqual(verified.topics,[c.photo]);
  const manual={...request,message:'Which variety did you plant? How many rows?'};
  assert.deepEqual(brief({actions:[reply,manual]}).topics,[c.manualReview]);
});

test('a pending request cannot reuse a previous reply and invalid exchanges cannot resurrect an old checklist',()=>{
  const next={...request,id:'next',message:'Which day?',created_at:'2026-12-12T01:00:00Z'};
  const pending=brief({incident:{...incident,status:waiting},actions:[next,...data.actions],
    fieldlens:{...fieldlens,coach:false,replies:false,replyAssistant:false}});
  assert.equal(pending.focus,c.pending);
  assert.equal(pending.review,false);
  assert.deepEqual(pending.topics,[c.time]);
  assert.deepEqual(pending.records.map(r=>r.source),['case-report','action-next']);
  assert.deepEqual(pending.older.map(r=>r.source),['action-a','action-old']);
  for(const change of [{actor_role:'administrator'},{visibility:'staff'},{status_before:'Under Review'},{actor_id:null}]){
    const stale=brief({incident:{...incident,status:waiting},actions:[{...next,...change},...data.actions]});
    assert.equal(stale.focus,c.reviewSources);
    assert.ok(!stale.records.some(r=>r.source==='action-next'||r.source==='action-q'));
  }
  for(const item of [next,{...reply,created_at:request.created_at},{...reply,actor_id:'other'}]){
    assert.deepEqual(brief({actions:[item,...data.actions]}).topics,[]);
  }
});

test('only attributable farmer sources can fill gaps, including legacy replies, and excerpts are bounded',()=>{
  const privateText='private yesterday';
  const legacy={from_status:waiting,actor_role:'farmer',changed_by:'f',created_at:older.created_at,remarks:older.message};
  const changes={actions:[reply,request,...[{actor_role:'administrator'},{actor_id:'other'},{visibility:'staff'},
    {action_type:'staff_message'}].map(row=>({...older,...row,message:privateText}))],
    history:[{...legacy,changed_by:'other',remarks:privateText},{...legacy,case_action_id:'old',remarks:privateText}],
    notes:[{message:privateText}],people:[{phone:'private number'}]};
  const result=brief(changes);
  assert.deepEqual(result.topics,[c.time,c.photo]);
  assert.deepEqual(result.older,[]);
  assert.ok(!JSON.stringify(result).includes('private'));
  const withHistory=brief({...changes,history:[...changes.history,legacy]});
  assert.deepEqual(withHistory.topics,[c.photo]);
  assert.equal(withHistory.older[0].source,'history-2');
  const fresh=brief({actions:[],incident:{...incident,status:'Assigned',description:'🍃'.repeat(400)},
    fieldlens:{...fieldlens,views:[]}});
  assert.equal(fresh.focus,c.evidence);
  assert.equal(fresh.topics.length,4);
  assert.equal(Array.from(fresh.records[0].text).length,140);
  assert.ok(fresh.records[0].text.endsWith('🍃…'));
});

test('visit status distinguishes unavailable, absent, pending, past due and completed dates',()=>{
  const show=value=>briefVisit(value,c,x=>x,x=>x);
  assert.equal(show(null),'');
  assert.match(show('error'),/unavailable/);
  assert.match(show(undefined),/Loading/);
  assert.equal(show({state:null}),c.unscheduled);
  const visit={state:'requested',day:'2026-12-01',preferred:'2026-12-22',today:'2026-12-18',active:true};
  assert.match(show(visit),/New date requested.*Past due.*2026-12-22/);
  assert.equal(show({...visit,state:'completed',preferred:null}),'Visit completed · 2026-12-01');
});
