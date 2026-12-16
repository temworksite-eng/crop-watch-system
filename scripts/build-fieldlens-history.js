import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { municipalities } from '../src/geography.js';
import { decodeImage, imageUrl, measure } from '../src/fieldlens/satellite.js';
import { download, monthAt } from '../src/fieldlens/providers.js';

const [end = monthAt(new Date(), -1), cache] = process.argv.slice(2);
if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(end) || end < '2024-01' || end > monthAt(new Date(), -1)) {
  throw new Error('Provide the last published full month YYYY-MM and optionally an input PNG directory');
}
const data = new URL('../src/fieldlens/data/', import.meta.url);
const start = '2014-01';
const series = Object.fromEntries([...municipalities.keys()].map(code => [code, []]));
const last = [];
for (let i = 0; ; i++) {
  const month = monthAt(new Date(start + '-01'), i);
  const buffer = cache ? await readFile(cache + '/' + month + '-01.png') : await download(imageUrl(month));
  const grid = await decodeImage(buffer);
  for (const code of municipalities.keys()) series[code].push(measure(grid, code).mean);
  if (!grid.some(Boolean)) console.warn('No coverage', month);
  last.push(buffer);
  if (last.length > 2) last.shift();
  if (month === end) break;
  if (!cache) await delay(500);
}
if (!Object.values(series).some(s => s.at(-1) !== null)) throw new Error('Last month unpublished');
const rows = Object.entries(series).map(([code, values]) => '    "' + code + '": ' + JSON.stringify(values));
await writeFile(new URL('history.json', data),
  `{\n  "start": "${start}",\n  "end": "${end}",\n  "series": {\n${rows.join(',\n')}\n  }\n}\n`);
await writeFile(new URL('previous.png', data), last[0]);
await writeFile(new URL('latest.png', data), last[1]);
