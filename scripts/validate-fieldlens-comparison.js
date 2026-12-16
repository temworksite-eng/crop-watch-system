// A reproducible same-scene retrieval check using two existing sizes of public
// website photos. No farmer data, upload, database or agricultural labels.
import { readFile } from 'node:fs/promises';
import { describeImage } from '../src/fieldlens/embedding.js';
import { rankCases } from '../src/fieldlens/comparison.js';
import { digest } from '../src/photos.js';

const images = new Map();
const scenes = ['bukidnon-fields','davao-rice','mindanao-field','philippine-coconut-poster',
  'surigao-coconut-fields','tagum-banana'];
const durations=[];
async function load(ref) {
  const bytes = await readFile(new URL('../public/assets/'+ref+'.webp',import.meta.url));
  const start = performance.now();
  const result = await describeImage(bytes);
  durations.push(Math.round(performance.now()-start));
  if (!result) throw new Error('Feature extraction failed for '+ref);
  images.set(ref,{...result,digest:digest(bytes)});
}
for (const scene of scenes) {
  await load(scene);
  await load(scene+'-small');
}
// Identical placeholder metadata gives every reference equal priority before ranking.
const candidates = scenes.map(id=>({id,sign:'spots',photos:[{ref:id}]}));
const results=scenes.map(scene=>{
  const matches = rankCases({candidates,photos:[{ref:scene+'-small'}]},images);
  return matches.findIndex(match=>match.candidate.id===scene)+1;
});
const hits=limit=>results.filter(rank=>rank>0 && rank<=limit).length;
console.log(JSON.stringify({task:'Same public scene at two sizes',queries:scenes.length,
  first:hits(1),topFive:hits(5),fixedOrder:{first:1,topFive:5},
  coldMs:durations.shift(),warmMedianMs:durations.sort((a,b)=>a-b)[Math.floor(durations.length/2)]},null,2));
