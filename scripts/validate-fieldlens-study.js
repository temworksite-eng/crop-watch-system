// Independent, offline label reconciliation for approved, de-identified pilot examples.
// Only coded rows are accepted. No requests, production writes or model export.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { calibrate } from '../src/fieldlens/calibration.js';
export { calibrate };

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(!process.argv[2]) throw Error('Supply a local coded JSON file. See docs/FieldLens.md.');
  let rows;
  try {rows=JSON.parse(await readFile(process.argv[2],'utf8'));}
  catch {throw Error('The coded JSON file could not be read.');}
  console.log(JSON.stringify(calibrate(rows),null,2));
}
