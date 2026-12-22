import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { resources } from '../public/assets/resource-catalog.js';
import { plans, comparisonHelp, noComparisons, planHelp } from '../public/assets/fieldlens-plans.js';
import { guideSlug, suggestQuestion, withAnswer, photoHint } from '../public/assets/fieldlens.js';
import { guideLines, markerFrame } from '../public/assets/fieldlens-ar.js';
import { AR } from '../public/assets/vendor/fieldlens-aruco.js';
import { tr } from '../public/assets/i18n.js';

test('a local prompt follows the observation and interface language, never diagnoses', () => {
  assert.equal(suggestQuestion('short'), null);
  for (const [note, expected] of [
    ['Brown spots on the leaf', /marks/], ['May mga butas sa dahon', /holes/],
    ['Nagkadalag ang dahon', /yellow/], ['Nalaya ang humay', /drooping/],
    ['No spots on this rice', /Which part/], ['I see holes and spots', /Which part/],
    ['An unfamiliar change', /Which part/],
  ]) assert.match(suggestQuestion(note), expected);
  assert.match(suggestQuestion('Rice leaves are yellow', 'fil'), /nanilaw/);
  assert.match(suggestQuestion('May mga batik sa dahon', 'ceb'), /mantsa/);
});

test('only an explicitly added answer is appended, with no repeats, overwrites or overflow', () => {
  const note = 'Naay mga mantsa sa dahon sa humay.';
  const question = suggestQuestion(note, 'ceb');
  const joined = withAnswer(note, question, ' Sa tunga. ');
  assert.equal(joined, note + '\n' + question + ' Sa tunga.');
  assert.equal(suggestQuestion(joined, 'fil'), null);
  assert.equal(withAnswer(joined, question, 'A duplicate'), null);
  assert.equal(withAnswer(note, question, ' '), null);
  assert.equal(withAnswer(note.padEnd(2000,'!'), question, 'x'), null);
  const boundary = note.padEnd(2000 - question.length - 3,'!');
  assert.equal(withAnswer(boundary, question, 'x').length, 2000);
});

test('quality checks are advisory and do not modify the supplied pixels', () => {
  const frame = n => ({width: 48, height: 48, data: new Uint8Array(48*48*4).fill(n)});
  assert.match(photoHint(frame(9)), /dark/);
  assert.match(photoHint(frame(254)), /bright/);
  assert.match(photoHint(frame(115)), /detail/);
  const image = frame(90);
  for(let i=0; i<image.data.length; i+=16) image.data[i]=230;
  const original = image.data.slice();
  assert.match(photoHint(image), /in focus/);
  assert.deepEqual(image.data, original);
  assert.equal(photoHint({width:0,height:0,data:[]}), '');
});

test('the downloadable marker really tracks and the overlay drops unknown, duplicate or cropped tags', async () => {
  const marker = await sharp(fileURLToPath(new URL('../public/assets/fieldlens-marker.svg', import.meta.url))).resize(150,150).png().toBuffer();
  const detector = new AR.Detector({dictionaryName:'ARUCO_MIP_36h12',maxHammingDistance:3});
  for(const angle of [0, 12, -12]) {
    const tag = await sharp(marker).rotate(angle,{background:'#fff'}).png().toBuffer();
    const data = await sharp({create:{width:640,height:420,channels:4,background:'#648757'}})
      .composite([{input:tag,left:60,top:120}]).raw().toBuffer();
    const found = detector.detect({width:640,height:420,data});
    assert.equal(found[0].id,23);
    assert.equal(guideLines(found,640,420).grid.length,4);
    assert.equal(guideLines([...found,...found],640,420),null);
    assert.equal(guideLines(found,190,420),null);
  }
  assert.equal(guideLines([{id:22}],640,420),null);
});

test('both camera implementations ship the same offline detector and marker', async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build-fieldlens-camera.js', import.meta.url)), '--check']);
  const worker = await readFile(new URL('../public/cropwatch-worker.js', import.meta.url),'utf8');
  for (const file of ['fieldlens-marker.svg','fieldlens.js','fieldlens-ar.js','fieldlens-photo.js','fieldlens-report.js','fieldlens-context.js','fieldlens-environment.js','vendor/fieldlens-aruco.js']) {
    assert.ok(worker.includes("'/assets/"+file+"'"),file);
  }
});

test('FieldLens labels are localized consistently on web and Android', async () => {
  const entries = JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  for (const label of ['FieldLens · Area conditions', 'Refresh conditions','Check PAGASA','Experimental NDVI outlook',
    'PAGASA farm forecast','Satellite greenness','NDVI change','Mean absolute error','FieldLens · Monthly comparisons','Review rise','Below doubling threshold','FieldLens · Field guide',
    'Office follow-up','Request field work','Save follow-up','References',comparisonHelp,noComparisons,planHelp,
    ...Object.values(plans).flatMap(plan=>[plan.label,plan.hint]),'FieldLens · AR framing','FieldLens · Optional question','Add to observation','Little detail visible. Check focus or move closer.','Marker aligned.',
    'Keep only one marker 23 in view.', 'Step back until the entire marker and grid fit.', 'Move closer to marker 23.',
    'Face the camera squarely toward the marker.', 'Hold still to align the grid.']) {
    const entry=entries.find(([key])=>key===label);
    for (const [index,lang] of ['en','fil','ceb'].entries()) assert.equal(tr(label,lang),entry[index]);
  }
});

test('FieldLens guides match the offline Knowledge Center across languages and give technician reviews priority', async () => {
  const mobile=JSON.parse(await readFile(new URL('../mobile/assets/content.json',import.meta.url),'utf8'));
  for (const lang of ['en','fil','ceb']) {
    const question=suggestQuestion('Brown spots on the leaf',lang);
    assert.equal(guideSlug(' Humay ',question),'rice-leaf-symptoms');
    assert.equal(guideSlug('Palay',question,'holes'),'rice-field-scouting');
    assert.equal(guideSlug('Rice',undefined,'yellow'),'rice-leaf-symptoms');
  }
  for (const [name,slug] of [['Mais','corn-fall-armyworm'],['Saging','banana-plant-symptoms'],
    ['Niyog','coconut-palm-observations'],['Kakaw','cacao-pod-changes'],['Talong','vegetable-crop-symptoms'],
    ['Kamote','sweetpotato-feeding-signs'],['Root crops','prepare-a-field-report'],['<script>rice','prepare-a-field-report']]) {
    assert.equal(guideSlug(name),slug);
  }
  for (const row of resources) {
    const twin=mobile.resources.find(item=>item.slug===row.slug);
    assert.deepEqual(twin.sections,row.sections);
    assert.deepEqual(twin.sources,row.sources);
    for (const [,url] of row.sources) assert.match(url,/^(https:\/\/|\/#reporting-guide$)/);
  }
});

test('AR distinguishes correctable framing problems without drawing an invalid guide', () => {
  const tag = (x,y,w,h) => ({ id:23, corners:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}] });
  const centered=tag(60,110,90,90);
  const inspect=(...tags)=>markerFrame(tags,640,420);
  assert.equal(inspect(centered).state,'aligned');
  for (const [state,tags] of [
    ['searching',[]],['multiple',[centered,centered]],['small',[tag(60,110,22,22)]],
    ['cropped',[tag(550,110,80,80)]],['tilted',[tag(60,110,92,42)]],
    ['tilted',[tag(60,110,0,90)]],['cropped',[tag(NaN,110,80,80)]],
  ]) assert.deepEqual(inspect(...tags),{state});
});
