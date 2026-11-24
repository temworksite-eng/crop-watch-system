import { fetch as expoFetch } from 'expo/fetch';
import { withPlainFile } from './device';
import { api, apiUrl, ApiError, getAccess, responseError } from './api';
import type { LocalFile } from './contracts';

const expectedChunkSize = 1024 ** 2;
type Status = { chunk_bytes:number; next_part:number; media_id?:string };
const validated = (state:Status, max:number) => state.chunk_bytes === expectedChunkSize
  && Number.isInteger(state.next_part) && state.next_part >= 0 && state.next_part <= max;

async function uploadPart(owner:string,path:string,bytes:Uint8Array<ArrayBuffer>,signal?:AbortSignal) {
  const session = await getAccess(owner);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort',abort);
  const timeout = setTimeout(abort,40_000);
  try {
    const response = await expoFetch(apiUrl(path),{
      method:'PUT',headers:{ Authorization:'Bearer '+session.access_token, 'Content-Type':'application/octet-stream', Accept:'application/json' },
      body:bytes,signal:controller.signal,redirect:'error',
    });
    const data = await response.json().catch(() => undefined);
    if (!response.ok) throw responseError(response.status,data);
    return data as Status;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0,'The connection was interrupted. CropWatch will resume saved parts.');
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort',abort); }
}

export async function resumeLargeAttachment(owner:string,scope:string,item:LocalFile,
  progress?: (percentage:number) => void, signal?:AbortSignal,
) {
  if (item.size <= expectedChunkSize) return undefined;
  const root = '/media/resume/'+item.id;
  const count = Math.ceil(item.size/expectedChunkSize);
  let status:Status;
  try {
    status = await api<Status>(owner,root,{ method:'POST', body:{ scope,size:item.size,type:item.type,name:item.name },signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
  if (!validated(status,count)) throw new ApiError(503,'CropWatch could not verify upload progress.');
  if (status.media_id) {
    const { items } = await api<{ items: { id: string; ready: boolean }[] }>(owner, '/media/stage?scope=' + scope, { signal });
    return items.some(entry => entry.id === status.media_id && entry.ready) ? status.media_id : undefined;
  }
  if (status.next_part < count) await withPlainFile(owner, item, async file => {
    const handle = file.open();
    try {
      while (status.next_part < count) {
        if (signal?.aborted) throw new ApiError(0,'The file upload was interrupted. The file is still saved on this device.');
        const part = status.next_part;
        handle.offset = part*expectedChunkSize;
        const length = Math.min(expectedChunkSize,item.size-part*expectedChunkSize);
        const bytes = await handle.readBytes(length);
        if (bytes.length !== length) throw new Error('The saved attachment could not be read.');
        progress?.(Math.min(99,Math.floor(100 * handle.offset/item.size)));
        status = await uploadPart(owner,root+'/parts/'+part,bytes,signal);
        if (!validated(status,count) || status.next_part <= part) throw new ApiError(503,'CropWatch could not verify upload progress.');
      }
    } finally { handle.close(); }
  });
  const finished = await api<Status>(owner,root+'/finish',{method:'POST',body:{},signal});
  if (!finished.media_id) throw new ApiError(503,'CropWatch could not confirm the attachment.');
  return finished.media_id;
}
