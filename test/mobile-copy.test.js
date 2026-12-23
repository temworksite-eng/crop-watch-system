import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import { pinSymbol, reportPin } from '../public/assets/report-pin.js';

const mobile = new URL('../mobile/', import.meta.url);
const read = path => readFile(new URL(path, mobile), 'utf8');
const entries = JSON.parse(await read('assets/copy.json'));
const lookup = new Map(entries.map(([en, fil, ceb]) => [en, { fil, ceb }]));

test('observation date accepts a numeric keyboard, pasted dates and partial edits', async () => {
  const source = (await read('src/observation.ts')).replace(/^export /gm, '');
  const format = vm.runInNewContext(stripTypeScriptTypes(source) + '\nobservationInput');
  assert.equal(format('20261203'), '2026-12-03');
  assert.equal(format('2026-12-03'), '2026-12-03');
  assert.equal(format('2026-12-0'), '2026-12-0');
  assert.equal(format('2026-1'), '2026-1');
  assert.equal(format(''), '');
});

test('Android interface strings and bundled guidance have Filipino and Cebuano translations', async () => {
  const content = JSON.parse(await read('assets/content.json'));
  const guide = JSON.parse(await read('assets/workspace-guide.json'));
  const copy = [
    'CropWatch update available', 'Later', 'Version {version} (Build {build}) is ready. Download the APK from CropWatch now?',
    'Could not open the download. Visit the CropWatch website to get the update.',
    'Language on this device', 'Interface language', 'Language saved.', 'No drafts saved on this device.',
    'Report crop concerns and follow updates from your agriculture office.', 'Search conversations',
    'Conversation details', 'Accepted by Meta', 'Ask Bantay…', 'Submit the reviewed report?',
    'Opening your workspace', 'Philippines reporting map', 'Loading the street map…',
    'Zoom in', 'Zoom out', 'Staff activity', 'Your advisory area', 'Check case access again',
    ...Object.values(guide).flat(2),
    ...Object.values(content.legal).flatMap(rows => rows.map(row => row.text)),
    ...content.resources.flatMap(row => [row.title, row.description, row.crop, row.topic,
      ...row.sections.flat(), ...row.sources.map(([label]) => label)]),
  ];
  assert.equal(lookup.size, entries.length, 'duplicate interface strings');
  for (const value of copy) {
    const row = lookup.get(value);
    assert.ok(row?.fil?.trim() && row?.ceb?.trim(), 'Missing Filipino or Cebuano copy for ' + value);
  }
});

test('localized dates use Manila time and translated templates preserve original names and counts', async () => {
  // The test runs the pure functions without initializing React Native or the device store.
  const source = (await read('src/copy.tsx')).replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  const runtime = stripTypeScriptTypes(source) + '\n({ translate, formatDate })';
  const { translate, formatDate } = vm.runInNewContext(runtime, { entries, createContext: () => null });
  assert.equal(translate('Step {current} of {total}', 'fil', { current: 2, total: 3 }), 'Hakbang 2 sa 3');
  assert.equal(translate('{count} unread', 'ceb', { count: 3 }), '3 wala pa mabasa');
  assert.equal(translate('Manage {name}', 'fil', { name: 'Reyes {role}', role: 'farmer' }), 'Pamahalaan si Reyes {role}');
  assert.equal(translate('A farmer message as typed', 'ceb'), 'A farmer message as typed');
  assert.equal(formatDate('2026-01-02', 'en'), formatDate('2026-01-01T17:00:00Z', 'en'));
  assert.match(formatDate('2026-01-02', 'ceb'), /Ene/i);
  assert.equal(formatDate(undefined, 'fil'), '—');
});

test('the Android street map includes localized labels without introducing executable markup', async () => {
  const source = (await read('src/map-document.ts')).replace(/^import .*report-pin\.js';/m, '').replace(/^export /gm, '');
  const mapDocument = vm.runInNewContext(stripTypeScriptTypes(source) + '\nmapDocument', { URL, pinSymbol });
  const html = mapDocument('https://cropwatch.example', 'ceb', (key) =>
    key === 'Zoom in' ? '</script><script>bad</script>' : lookup.get(key)?.ceb || key);
  assert.match(html, /<html lang="ceb">/);
  assert.match(html, /Gikarga ang mapa sa mga dalan/);
  assert.match(html, /\\u003c\/script>/);
  assert.doesNotMatch(html, /<script>bad/);
});

test('map pins anchor at the point and reserve numbers for groups', () => {
  const pin = reportPin(1);
  assert.match(pin.html, /<path/);
  assert.doesNotMatch(pin.html, /<text/);
  assert.deepEqual(pin.iconAnchor, [pin.iconSize[0] / 2, pin.iconSize[1] - 1]);
  assert.match(reportPin(12).html, />12<\/text>/);
  assert.match(reportPin(1200).html, />999\+<\/text>/);
  assert.deepEqual(reportPin('<script>'), pin);
});
