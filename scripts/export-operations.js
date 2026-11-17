import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';
import { mutationData } from '../src/errors.js';

const manilaDay = value => new Date(value + 8 * 3_600_000).toISOString().slice(0,10);
const next = value => new Date(Date.parse(value) + 86_400_000).toISOString().slice(0,10);
const config = readConfig(), clients = createClients(config);
const [output, first] = process.argv.slice(2);
const today = manilaDay(Date.now());
if (!clients || !output || !/^\d{4}-\d{2}-\d{2}$/.test(first || '') || !Number.isFinite(Date.parse(first))
  || new Date(first).toISOString().slice(0,10)!==first || first>=today || Date.now()-Date.parse(first)>181*86_400_000) {
  throw new Error('Supply a protected export directory and an ISO start date within the prior 180 days.');
}
await mkdir(output,{ recursive:true,mode:0o700 });
const checkpoint = join(output,'checkpoint.json');
let day = first;
try {
  const saved = JSON.parse(await readFile(checkpoint,'utf8'));
  if (saved.first !== first || saved.schema_version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(saved.next) || saved.next<first) {
    throw new Error('Use a new directory for a different export job.');
  }
  day = saved.next;
} catch (error) { if (error.code !== 'ENOENT') throw error; }
async function writeAtomic(filename, value) {
  await writeFile(filename+'.tmp',JSON.stringify(value)+'\n',{ mode:0o600 });
  await rename(filename+'.tmp',filename);
}
let days = 0;
while (day < today && days < 20) {
  const item = mutationData(await clients.service.rpc('cw_operations_export_day',{p_day:day}));
  await writeAtomic(join(output,day+'.ndjson'),item);
  day = next(day); days++;
  await writeAtomic(checkpoint,{ first,next:day,schema_version:1 });
}
console.log('Daily aggregate export complete for',days,'closed reporting days. Next day',day);
