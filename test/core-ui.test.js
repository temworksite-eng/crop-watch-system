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
