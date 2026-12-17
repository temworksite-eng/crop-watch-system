import { questionForSign, reportedAnswer } from '../../public/assets/fieldlens.js';
import { HttpError } from '../errors.js';
import { MEDIA_BUCKET } from '../media.js';
import { MAX_PHOTO_BYTES, digest } from '../photos.js';
import { PHOTO_BUCKET } from '../supabase.js';
import { describeImage } from './embedding.js';

const unavailable = () => new HttpError(503,'Case comparison is temporarily unavailable.');
const specific = ['spots','holes','yellow','wilt'];

function evidenceTopic(pool) {
  if (pool.sign) return specific.includes(pool.sign) ? pool.sign : null;
  const question = reportedAnswer(pool.description)?.question;
  return specific.find(sign=>['en','fil','ceb'].some(lang=>questionForSign(sign,lang)===question));
}

// Compare the best pair of views. Ignore duplicate submissions, and require visual
// support even for a matching sign. These thresholds are retrieval heuristics.
export function rankCases(pool, images) {
  const topic = evidenceTopic(pool);
  const matches = [];
  const sources = pool.photos.map(p=>images.get(p.ref));
  for (const candidate of pool.candidates) {
    if (!specific.includes(candidate.sign)) continue;
    const photos = candidate.photos.map(p=>images.get(p.ref)).filter(x=>x?.vector);
    let best = -1, index = 0;
    for (const photo of photos) {
      for (const [i,source] of sources.entries()) {
        if (!source?.vector) continue;
        const similarity = source.vector.reduce((sum,value,j)=>sum+value*photo.vector[j],0);
        if (similarity>best) { best=similarity; index=i; }
      }
    }
    if (best < 0.75 || best >= 0.9999) continue;
    const reason = topic!==candidate.sign ? null : pool.sign ? 'review' : 'question';
    const priority = best + (reason==='review' ? 0.05 : reason==='question' ? 0.02 : 0);
    matches.push({candidate,index,priority,similarity:Math.floor(best*100)/100,reason,photos});
  }
  const seen = new Set();
  return matches.sort((a,b)=>b.priority-a.priority).filter(({photos})=>{
    if (photos.some(p=>seen.has(p.digest))) return false;
    for (const p of photos) seen.add(p.digest);
    return true;
  }).slice(0,5);
}

async function readImage(storage, photo, signal) {
  try {
    const bucket = photo.ref.startsWith('photos/') ? PHOTO_BUCKET : MEDIA_BUCKET;
    const {data,error} = await storage.from(bucket).download(photo.path,{}, {signal});
    if (error || !data?.size || data.size>MAX_PHOTO_BYTES || signal.aborted) return null;
    const bytes = Buffer.from(await data.arrayBuffer());
    const result = await describeImage(bytes);
    return result && {...result, digest:digest(bytes)};
  } catch { return null; }
}

// Limit concurrent storage reads and keep decoded evidence out of persistent caches.
export async function comparePhotos(pool, storage, signal, study=false) {
  const images = new Map();
  async function batch(photos) {
    const queue = photos.slice();
    async function run() {
      while (queue.length && !signal.aborted) {
        const photo=queue.shift();
        images.set(photo.ref,await readImage(storage,photo,signal));
      }
    }
    await Promise.all(Array.from({length:Math.min(queue.length,3)},run));
  }
  await batch(pool.photos);
  const sources = [...images.values()];
  if (!sources.some(x=>x?.vector)) {
    if (sources.some(x=>x?.hint)) return {state:'quality',matches:[]};
    throw unavailable();
  }
  const candidates = pool.candidates.flatMap(c=>c.photos);
  await batch(candidates);
  if (candidates.every(p=>!images.get(p.ref))) throw unavailable();
  const partial = [...pool.photos,...candidates].some(p=>!images.get(p.ref)?.vector);
  if (study) {
    if (partial) return {state:'incomplete'};
    return rankStudy(pool,images);
  }
  const matches = rankCases(pool,images);
  return {state:matches.length?'results':'weak',partial,matches};
}

// Keep the review-time ordering for the baseline. Both arms must see the
// same distinct evidence. Never let a re-upload of a source act as a match.
export function rankStudy(pool,images) {
  const sources=pool.photos.map(p=>images.get(p.ref));
  const seen=new Set(sources.map(p=>p.digest));
  const candidates=pool.candidates.filter(c=>{
    const photos=c.photos.map(p=>images.get(p.ref));
    if (photos.some(p=>seen.has(p.digest) || sources.some(s=>
      s.vector.reduce((sum,x,i)=>sum+x*p.vector[i],0)>=0.9999))) return false;
    for (const p of photos) seen.add(p.digest);
    return true;
  });
  const recent=candidates.find(c=>c.sign===pool.sign);
  if (!recent || candidates.length<2) return {state:'empty'};
  const ai=rankCases({...pool,candidates},images)[0]?.candidate;
  return ai ? {state:'ready',ai,recent} : {state:'weak'};
}
