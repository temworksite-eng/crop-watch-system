import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import { changeFocus, evaluateReplay, focusReplay, offsetMonth, practiceReplay,
  replayFilters, replayWindow } from '../public/assets/fieldlens-replay.js';
import { comparisonCards, detailCards, replayCopy } from '../public/assets/fieldlens-replay-copy.js';

const through='2026-10';
const base={month:through,crop:'rice',sign:'spots',current:10,previous:5,annual:5,reporters:20,
  annualReporters:20,covered:true,verdict:'support'};

test('replay requires its own flag plus the monthly and field investigation prerequisites',()=>{
  const features=['REVIEW','PATTERNS','VISITS','INVESTIGATIONS','REPLAY'];
  const config=omit=>readConfig({APP_ORIGIN:'http://localhost:3000',...Object.fromEntries(features.map(key=>
    ['CROPWATCH_FIELDLENS_'+key,key===omit?'0':'1']))});
  for(const feature of features)assert.equal(config(feature).fieldLensReplay,false,feature);
  assert.equal(config().fieldLensReplay,true);
  assert.equal(config('REPLAY').fieldLensPatterns,true);
  assert.equal(config('REPLAY').fieldLensInvestigations,true);
  assert.equal(config().fieldLensFraming,false);
});

test('Philippine month boundaries reserve a full following month and use only earlier annual baselines',()=>{
  assert.deepEqual(replayWindow(Date.parse('2026-11-30T16:00:00Z')),{
    baseline:'2024-11',from:'2025-11',through,followup:'2026-11'});
  assert.equal(replayWindow(Date.parse('2026-11-30T15:59:59.999Z')).through,'2026-09');
  assert.equal(offsetMonth('2024-02',-14),'2022-12');
});

test('replay compares on common groups, separates inconclusive checks and never rounds before the threshold',()=>{
  const inputs=[
    base,
    {...base,month:'2026-09',reporters:40,verdict:'different'},
    {...base,month:'2026-08',previous:6,annualReporters:30},
    {...base,month:'2026-07',previous:6,annualReporters:15},
    {...base,month:'2026-06',verdict:'split'},
    {...base,month:'2026-05',verdict:'unknown'},
    {...base,month:'2026-04',covered:false},
    {...base,month:'2026-03',previous:4},
    {...base,month:'2026-02',annual:4},
    {...base,month:'2026-01',annualReporters:null},
    {...base,month:'2025-12',reporters:10001,annualReporters:10000,verdict:'different'},
    {...base,month:'2025-11',previous:null,annual:null},
  ];
  const data=evaluateReplay(inputs,through);
  assert.equal(data.paired,7);
  assert.equal(data.rows[10].seasonal,false);
  assert.equal(data.rows[6].seasonal,null);
  assert.equal(data.rows[7].previous,null);
  assert.equal(data.rows[8].annualReporters,null);
  assert.equal(data.rows[9].annual,null);
  assert.deepEqual(data.monthly,{flags:5,checked:3,supported:1,missed:2});
  assert.deepEqual(data.seasonal,{flags:4,checked:2,supported:2,missed:1});
  assert.deepEqual(comparisonCards(data,replayCopy('en')).map(c=>c.percent),[33,100]);
});

test('replay suppresses small, unknown and out-of-window groups and allows only aggregate fields',()=>{
  const invalid=[{current:4},{reporters:9},{crop:' '},{sign:'mixed'},{month:'2025-10'},{month:'2026-11'},{month:'2026-13'}];
  const data=evaluateReplay([...invalid.map(values=>({...base,...values})),
    {...base,notes:'PRIVATE',incident_id:'case',farmer_id:'farmer',verdict:'unexpected',previous:0,annual:null}],through);
  assert.equal(data.rows.length,1);
  assert.equal(data.paired,0);
  assert.equal(data.rows[0].verdict,'unknown');
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|incident_id|farmer_id|unexpected/);
  assert.deepEqual(comparisonCards(data,replayCopy('en')),[]);
});

test('local planting filters restrict only target groups and preserve the original references',()=>{
  const data=evaluateReplay([base,{...base,crop:'corn',month:'2025-11'},{...base,month:'2026-01'}],through);
  const options=replayFilters(data,through,'All');
  assert.deepEqual(options.crops.map(x=>x.label),['All','corn','rice']);
  assert.equal(options.months.length,12);
  const filter={crop:'rice',from:'2025-11',through:'2026-01'};
  const focused=focusReplay(data,filter);
  assert.equal(focused.paired,1);
  assert.equal(focused.rows[0].annual,5);
  assert.equal(focused.rows[0].month,'2026-01');
  assert.equal(changeFocus(filter,'from','2026-09').through,'2026-09');
  assert.equal(data.paired,3);
});

test('practice, insufficient coverage and unscored flags have distinct labels in all three languages',()=>{
  const sample=practiceReplay(through);
  assert.equal(sample.rows.length,4);
  assert.equal(sample.paired,3);
  for(const language of ['en','fil','ceb']){
    const c=replayCopy(language);
    assert.ok(Object.values(c).every(text=>text?.trim()));
    assert.equal(detailCards(sample.rows[3],c)[1].lines.at(-1),c.gap);
    const noChecks=evaluateReplay([{...base,verdict:'unknown'}],through);
    for(const card of comparisonCards(noChecks,c)){
      assert.equal(card.percent,null);
      assert.equal(card.value,c.noScore);
    }
    assert.equal(detailCards(noChecks.rows[0],c)[2].lines[0],c.unknown);
  }
});
