import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import { evaluateQuestions,studyResults } from '../src/fieldlens/study.js';
import { calibrate } from '../scripts/validate-fieldlens-study.js';
import { questionForSign,withAnswer } from '../public/assets/fieldlens.js';
import { observation,studyPrompt,studyCards,studyCopy,rice } from '../public/assets/fieldlens-study.js';

test('Study is optional and depends only on the active photo review workflow',()=>{
  const pilot={CROPWATCH_FIELDLENS_STUDY:'1'};
  assert.equal(readConfig(pilot).fieldLensStudy,false);
  assert.equal(readConfig({CROPWATCH_FIELDLENS_REVIEW:'1'}).fieldLensStudy,false);
  const config=readConfig({...pilot,CROPWATCH_FIELDLENS_REVIEW:'1'});
  assert.equal(config.fieldLensStudy,true);
  assert.equal(config.fieldLensRecovery,false);
  for(const s of [' Rice ','PALAY','humay'])assert.ok(rice(s));
  for(const s of ['Rice grass','Corn',''])assert.equal(rice(s),false);
});

test('Question exposure records bounded pre-answer features with neutral fallback and preserves editable answer',()=>{
  for(const lang of ['en','fil','ceb']){
    const original='Small brown spots on the leaves';
    const payload=observation('t',original,lang);
    assert.deepEqual(payload,{trial:'t',lang,action:'show',topic:'spots',detail:'short'});
    assert.equal(observation('t','x',lang),null);
    assert.equal(observation('t','No yellow leaves or holes',lang).topic,'other');
    assert.equal(studyPrompt({},original,lang),questionForSign('spots',lang));
    assert.equal(studyPrompt({trial:'t'},original,lang),null);
    const fixed={trial:'t',question:'other'};
    const prompt=studyPrompt(fixed,original,lang);
    assert.equal(prompt,questionForSign('other',lang));
    const next=withAnswer(original,prompt,'Lower part');
    assert.ok(next.includes(original));
    assert.equal(studyPrompt(fixed,next,lang),null);
    assert.equal(observation('t',next,lang),null);
    assert.ok(Object.values(studyCopy(lang)).every(x=>x?.trim()));
  }
});

const cohort=Array.from({length:40},(_,i)=>({
  subject:i+1,arm:i%2?'model':'fixed',lang:'ceb',topic:i%4<2?'spots':'holes',detail:'medium',
  best:i%4<2?'holes':'spots',outcome:i<8||i===8?'missing':i<12?'mandatory':'complete',seconds:i%2?102:85,
}));

test('Shadow logistic regression learns systematic corrections, isolates farmers and never promotes a model',()=>{
  assert.equal(evaluateQuestions(cohort.slice(0,29)),null);
  assert.equal(evaluateQuestions(cohort.map(row=>({...row,best:'none'}))),null);
  const expected={train:32,test:8,fixed:0,current:0,candidate:8};
  assert.deepEqual(evaluateQuestions(cohort),expected);
  assert.equal(evaluateQuestions(cohort.map((r,i)=>({...r,enrolled:i,rated:i+12}))),null);
  assert.equal(evaluateQuestions(cohort.map((r,i)=>({...r,enrolled:i,rated:i+2}))).train,30);
  assert.deepEqual(evaluateQuestions([...cohort,...cohort]),expected);
  const changed=cohort.map((row,i)=>i<32?row:{...row,best:'other'});
  assert.deepEqual(evaluateQuestions(changed),{...expected,fixed:8,candidate:0});
  assert.deepEqual(evaluateQuestions(cohort.map(row=>({...row,arm:'model',outcome:'missing'}))),expected);
});

test('Admin summary hides small groups and small outcome cells even with repeated submissions',()=>{
  assert.deepEqual(studyResults(cohort.slice(0,9)),{groups:[],evaluation:null});
  assert.equal(studyResults([...cohort.slice(0,9),...cohort.slice(0,9)]).groups.length,0);
  const partial=cohort.map((r,i)=>i<9?r:{...r,seconds:null,outcome:null});
  const limited=studyResults(partial).groups[0];
  assert.equal(limited.fixed.starts,20);
  assert.equal(limited.fixed.submitted,undefined);
  const noReview=studyResults(cohort.map((row,i)=>i<9?row:{...row,outcome:null}));
  assert.equal(noReview.groups[0].model.reviewed,undefined);
  assert.equal(noReview.evaluation,null);
  assert.equal(studyResults(cohort.map((r,i)=>i<3?{...r,lang:'fil'}:r)).groups.length,1);
  assert.equal(studyResults(cohort.map((r,i)=>i<20?{...r,lang:'fil'}:r)).groups.length,3);
});

test('Study rates separate mandatory inspections, idle starts and zero baselines',()=>{
  const result=studyResults(cohort);
  const {fixed,model,change}=result.groups[0];
  assert.equal(fixed.missing,5);assert.equal(model.missing,4);
  assert.equal(model.mandatory,2);
  assert.equal(model.reviewed,20);
  assert.ok(fixed.interval[0]<25 && fixed.interval[1]>25);
  assert.deepEqual(change,{completion:0,seconds:17,reduction:20});
  assert.doesNotMatch(JSON.stringify(result),/subject|trial|spots|holes|reviewer|draft/);
  const empty=studyResults(cohort.map(row=>({...row,outcome:'complete'}))).groups[0];
  assert.equal(empty.change.reduction,undefined);
  const pending=studyResults([...cohort,{...cohort[0],arm:'fixed',outcome:null,seconds:null}]);
  assert.equal(pending.groups[0].fixed.starts,21);
  assert.equal(pending.groups[0].fixed.submitted,20);
  for(const lang of ['en','fil','ceb']){
    assert.doesNotMatch(JSON.stringify(studyCards(result,lang)),/NaN|undefined|Infinity/);
    assert.ok(studyCards(result,lang).at(-1).lines.some(line=>line.includes('8 / 8')));
  }
});

test('Two-reviewer replay requires resolution, rejects raw data and respects chronological order',()=>{
  const rows=cohort.map(({subject,topic,lang,detail,best})=>({subject,order:subject,topic,lang,detail,first:best,second:best}));
  assert.equal(calibrate(rows.reverse()).evaluation.candidate,8);
  rows[0].second='other';
  assert.deepEqual(calibrate(rows),{examples:40,farmers:40,agreements:39,unresolved:1,evaluation:null});
  rows[0].resolution='other';
  assert.equal(calibrate(rows).evaluation.candidate,7);
  assert.throws(()=>calibrate([...rows,rows[0]]));
  assert.throws(()=>calibrate([{...rows[0],description:'private'}]));
});
