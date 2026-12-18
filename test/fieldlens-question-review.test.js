import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { reviewQueue } from '../src/routes/fieldlens-question-review.js';
import { calibrate } from '../scripts/validate-fieldlens-study.js';
import { questionCopy, questionView } from '../public/assets/fieldlens-question-copy.js';
import { questionOptions, questionSession, reviewScores, safeNote, validExample } from '../public/assets/fieldlens-question-review.js';
import { questionForSign } from '../public/assets/fieldlens.js';

test('independent review is gated separately from the rice question study',()=>{
  const flags={CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_STUDY:'1',CROPWATCH_FIELDLENS_QUESTION_REVIEW:'1'};
  assert.equal(readConfig(flags).fieldLensQuestionReview,true);
  for(const feature in flags)assert.equal(readConfig({...flags,[feature]:'0'}).fieldLensQuestionReview,false);
  assert.equal(readConfig({...flags,CROPWATCH_FIELDLENS_QUESTION_REVIEW:'0'}).fieldLensStudy,true);
  assert.equal(readConfig(flags).fieldLensMatchStudy,false);
});

test('coded rice examples require distinct assignments and reject common identifiers and prior questions',()=>{
  const row={order:3,subject:85,note:'Naay mga mantsa sa dahon sa humay.',one:'A',two:'B',lang:'ceb'};
  assert.ok(validExample(row));
  for(const invalid of [{subject:'0'},{order:'4.1'},{lang:'unknown'},{one:'B'},{two:''},{subject:'9999999'}])
    assert.equal(validExample({...row,...invalid}),false);
  for(const note of ['','x'.repeat(401),'Brown spots <b>rice</b>','Rice in Barangay One','My name is Juan and I have rice',
    'Report CW-12345 rice','Text me 0917-222-3333','Call 0917 123 4567','contact@example.com','Rice at 8.9812,125.5000',
    'My plants https://example.com','Batik sa palay. '+questionForSign('spots','fil')+' Sa gilid.'])
    assert.equal(safeNote(note),false,note);
});

test('model comparison keeps farmer groups together and waits for every assignment and disagreement',()=>{
  const rows=Array.from({length:30},(_,i)=>({order:i+1,subject:i+1,lang:'fil',detail:'medium',topic:'spots',
    first:i%2?'none':'holes',second:i%2?'none':'holes',resolution:null}));
  rows.push({...rows[0],order:31,first:'wilt',second:'spots',resolution:'other'});
  const expected=calibrate(rows);
  const data=reviewQueue(rows.map(row=>({...row,id:'ex-'+row.order})),true);
  assert.deepEqual(data.summary.evaluation,expected.evaluation);
  assert.equal(data.summary.evaluation.train,24);
  assert.equal(data.summary.evaluation.test,6);
  assert.equal(data.summary.agreements,30);
  assert.equal(data.summary.subjects,30);
  assert.equal(data.items.at(-1).state,'resolved');
  for(const lang of ['en','fil','ceb']){
    const copy=questionCopy(lang);
    const scores=reviewScores(data.summary,copy);
    assert.equal(scores.metrics.length,3);
    assert.ok(scores.metrics.every(m=>m.title && m.value.includes('/ 6')));
    assert.deepEqual(scores.rows.at(-1),[copy.agreement,'30 / 31 (96.8%)']);
    assert.equal(questionOptions(lang,copy).length,6);
    assert.equal(questionOptions(lang,copy).at(-1).label,copy.none);
  }
  rows.at(-1).resolution=null;
  const open=reviewQueue(rows,true).summary;
  assert.equal(open.unresolved,1);
  assert.equal(open.evaluation,null);
  rows.at(-1).second=null;
  const pending=reviewQueue(rows,true).summary;
  assert.equal(pending.pending,1);
  assert.equal(pending.evaluation,null);
  assert.deepEqual(reviewQueue([{...rows[0],id:'example'}],false),{items:[{id:'example',lang:'fil'}]});
});

test('closing the question panel discards pending responses and practice never submits a review',async()=>{
  let done,signal,calls=0;
  const session=questionSession(false,(path,opts)=>new Promise(resolve=>{done=resolve;signal=opts.signal;calls++;}),()=>{});
  const load=session.run('refresh');
  session.clear();
  assert.ok(signal.aborted);
  done({items:[{id:'old',lang:'en'}]});
  await load;
  assert.equal(session.state.queue,null);
  session.run('practice','ceb');
  const view=questionView(session.state,false,'fil');
  assert.equal(view.options[1].label,questionForSign('spots','ceb'));
  assert.ok(view.sample);
  session.run('choose','none');
  session.run('submit');
  assert.equal(calls,1);
  assert.equal(session.state.item,null);
});
