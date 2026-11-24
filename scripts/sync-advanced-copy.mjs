import { readFile,writeFile } from 'node:fs/promises';
const rows = (await readFile(new URL('../docs/ADVANCED_COPY.tsv',import.meta.url),'utf8')).trim().split(/\r?\n/).map(line=>line.split('\t'));
if (rows.some(row=>row.length!==3 || row.some(text=>!text)) || new Set(rows.map(row=>row[0])).size!==rows.length) throw new Error('Invalid localized copy table.');
const json=JSON.stringify(rows,null,2)+'\n';
await writeFile(new URL('../mobile/assets/advanced-copy.json',import.meta.url),json);
await writeFile(new URL('../public/assets/advanced-copy.js',import.meta.url),'export const advancedCopy = '+json.trimEnd()+';\n');
