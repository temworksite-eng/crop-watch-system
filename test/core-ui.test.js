import assert from 'node:assert/strict';
import { readFile, readdir, access } from 'node:fs/promises';
import { test } from 'node:test';
import { tr } from '../public/assets/i18n.js';

test('retained report and navigation controls have Filipino and Cebuano copy',async () => {
  const mobile=new Map(JSON.parse(await readFile(new URL('../mobile/assets/copy.json',import.meta.url),'utf8')).map(row=>[row[0],row]));
  for(const label of ['Report an incident','My Reports','Notifications','Field animation','Navigation sounds','Save and close']) {
    assert.ok(mobile.get(label)?.[1] && mobile.get(label)?.[2],label);
    assert.notEqual(tr(label,'fil'),label,label+' fil');
    assert.notEqual(tr(label,'ceb'),label,label+' ceb');
  }
});

test('every local browser module import resolves after feature removal',async () => {
  const assets=new URL('../public/assets/',import.meta.url);
  for(const file of (await readdir(assets)).filter(name=>name.endsWith('.js'))) {
    const source=await readFile(new URL(file,assets),'utf8');
    for(const match of source.matchAll(/(?:from\s*|import\s*\()(['"])(\.\/[^'"\n]+)\1/g)) {
      await assert.doesNotReject(access(new URL(match[2],new URL(file,assets))),file+' imports '+match[2]);
    }
  }
});

test('web localization covers headings, generated messages and values inserted into them', () => {
  const examples = [
    ['Protect what', 'Protektahan ang', 'Panalipdi ang'],
    ['Case queue', 'Mga kasong naghihintay', 'Mga kasong naghulat'],
    ['1 resource found', '1 gabay ang natagpuan', '1 ka giya ang nakit-an'],
    ['CW-1001 · Case assigned', 'CW-1001 · Naitalaga ang kaso', 'CW-1001 · Gi-assign ang kaso'],
    ['Manage Ada Reyes', 'Pamahalaan si Ada Reyes', 'Dumalaa si Ada Reyes'],
    ['Welcome, Ada Reyes.', 'Maligayang pagdating, Ada Reyes.', 'Maayong pag-abot, Ada Reyes.'],
  ];
  for (const [source, fil, ceb] of examples) {
    assert.equal(tr(source, 'fil'), fil);
    assert.equal(tr(source, 'ceb'), ceb);
    assert.equal(tr(source, 'en'), source);
  }
  assert.equal(tr('  Manage    Users  ', 'ceb'), 'Dumalaa ang mga account');
});
