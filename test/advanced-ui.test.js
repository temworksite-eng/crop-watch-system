import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { advancedCopy } from '../public/assets/advanced-copy.js';
import { inspectPlantFrame, alignmentLabels, qualityLabels } from '../public/assets/plant-frame.js';
import { operationGroups, operationLabels } from '../public/assets/operations-labels.js';
import { tr } from '../public/assets/i18n.js';

test('web and Android share approved camera and operations text and preserve previous translations',async () => {
  const mobile = JSON.parse(await readFile(new URL('../mobile/assets/advanced-copy.json',import.meta.url),'utf8'));
  assert.deepEqual(mobile,advancedCopy);
  const baseline = JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8'));
  const known = new Map([...advancedCopy,...baseline].map(row=>[row[0],row]));
  for (const label of [...Object.values(alignmentLabels),...Object.values(qualityLabels),...Object.values(operationGroups),
    ...Object.values(operationLabels)]) {
    const copy = known.get(label);
    assert.ok(copy?.[1]?.length && copy?.[2]?.length,'Missing copy for '+label);
    assert.ok(tr(label,'fil').length && tr(label,'ceb').length);
  }
  for (const file of ['plant-frame.js','operations-labels.js']) {
    assert.equal(await readFile(new URL('../public/assets/'+file,import.meta.url),'utf8'),
      await readFile(new URL('../mobile/src/'+file,import.meta.url),'utf8'));
  }
});

test('camera guides distinguish unusable lighting from an in-frame green region',()=>{
  function frame(width,height,background,rect) {
    const pixels = new Uint8Array(width*height*4);
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      const inside = rect && x>=rect[0] && x<=rect[2] && y>=rect[1] && y<=rect[3];
      pixels.set(inside?[38,113,43,255]:[...background,255],(y*width+x)*4);
    }
    return inspectPlantFrame(pixels,width,height);
  }
  assert.equal(frame(64,64,[16,16,16]).box,null);
  assert.ok(frame(64,64,[16,16,16]).quality.includes('dark'));
  assert.ok(frame(64,64,[255,255,255]).quality.includes('glare'));
  const leaf = frame(64,64,[196,192,180],[16,13,46,49]);
  assert.equal(leaf.alignment,'ready');
  assert.ok(leaf.box.width > .45 && leaf.box.width < .5);
  assert.equal(frame(64,64,[194,192,180],[0,8,30,55]).alignment,'edge');
});
