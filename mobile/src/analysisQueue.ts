import { api, ApiError } from './api';
import { clearCache, loadCache, storeCache } from './device';

type Intent = { endpoint: string; image_id: string; expires: number; request?: { id: string; version: string } };
const key = 'queued-analysis';
const lifetime = 24 * 60 * 60_000;
const changes = new Map<string, Promise<unknown>>();

function serial<T>(owner:string, work:() => Promise<T>) {
  const pending = (changes.get(owner) || Promise.resolve()).catch(() => undefined).then(work);
  changes.set(owner,pending);
  const cleanup = () => { if (changes.get(owner) === pending) changes.delete(owner); };
  pending.then(cleanup,cleanup);
  return pending;
}

export async function queuedAnalysis(owner:string) {
  const payload = await loadCache<Intent[]>(owner,key,lifetime);
  return (payload?.data || []).filter(row => row.expires >= Date.now());
}

export function queueConsentConfirmedAnalysis(owner:string, endpoint:string, image_id:string, request?: Intent['request']) {
  return serial(owner, async () => {
    const intents = await queuedAnalysis(owner);
    const newIntents = intents.filter(row => row.endpoint!==endpoint || row.image_id!==image_id);
    if (newIntents.length>=12) throw new Error('Finish or cancel pending analysis requests first.');
    await storeCache(owner,key,[...newIntents,{ endpoint,image_id,request,expires:Date.now()+lifetime }]);
  });
}

export function requestPhotoAnalysis(owner: string, endpoint: string, imageId: string, requestId: string,
  modelVersion: string, signal?: AbortSignal) {
  return api<{id: string}>(owner, endpoint + '/analysis/requests', {
    method: 'POST', body: { image_id: imageId, request_id: requestId, model_version: modelVersion, consent: true }, signal,
  });
}

export function cancelPendingAnalysis(owner:string, endpoint?:string, imageId?:string) {
  return serial(owner,async () => {
    if (!endpoint) return clearCache(owner,key);
    await storeCache(owner,key,(await queuedAnalysis(owner)).filter(row => row.endpoint!==endpoint || (imageId && row.image_id!==imageId)));
  });
}

export function flushPendingAnalysis(owner:string, signal:AbortSignal) {
  return serial(owner,async () => {
    const intents = await queuedAnalysis(owner);
    if (!intents.length) return 0;
    const waiting:Intent[] = [];
    for (const row of intents) {
      if (signal.aborted) { waiting.push(row); continue; }
      try {
        if (row.request) {
          await requestPhotoAnalysis(owner,row.endpoint,row.image_id,row.request.id,row.request.version,signal);
        } else {
          const { items } = await api<{ items:{ image_id:string;revoked_at?:string }[] }>(owner,row.endpoint+'/ai-research',{ signal });
          if (!items.some(item => item.image_id===row.image_id && !item.revoked_at)) continue;
          await api(owner,row.endpoint+'/analysis',{method:'POST',body:{image_id:row.image_id},signal});
        }
      } catch (problem) {
        if (!(problem instanceof ApiError) || ![400,403,404,409,422].includes(problem.status)) waiting.push(row);
      }
    }
    if (waiting.length) await storeCache(owner,key,waiting);
    else await clearCache(owner,key);
    return waiting.length;
  });
}
