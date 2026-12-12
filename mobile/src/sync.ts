import * as Network from 'expo-network';
import { File, UploadType } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { api, apiUrl, ApiError, getAccess, responseError } from './api';
import { resumeLargeAttachment } from './resumable';
import { recoverAttachment, withPlainFile } from './device';
import { runReportQueue, syncDraftMedia } from './reportQueue';
import type { Draft, LocalFile, Receipt, ServerDraft, Snapshot } from './contracts';

export const isOnline = (state: Network.NetworkState) =>
  state.isConnected !== false && state.isInternetReachable !== false;

export function snapshot(draft: Draft): Snapshot {
  return {
    fields: draft.fields,
    files: draft.files.map(({ id, name, type, size, stageId }) =>
      ({ id, name, type, size, ...(stageId ? { stageId } : {}) })),
  };
}

export function sameDraftContents(draft: Draft, remote: Snapshot) {
  const keys = new Set([...Object.keys(draft.fields), ...Object.keys(remote.fields)]) as Set<keyof Draft['fields']>;
  return [...keys].every(key => (draft.fields[key] || '') === (remote.fields[key] || ''))
    && draft.files.length === remote.files.length && draft.files.every((file, i) => {
      const other = remote.files[i];
      return file.id === other.id && file.name === other.name && file.type === other.type && file.size === other.size;
    });
}

export function fromServer(owner: string, record: ServerDraft, previous?: Draft): Draft {
  const files = record.snapshot.files.map(item => {
    const prior = previous?.files.find(file => file.id === item.id && file.size === item.size && file.type === item.type);
    return recoverAttachment(owner, { ...item, stageId: item.stageId || prior?.stageId, local: false });
  });
  return {
    id: record.submission_key, version: record.version, fields: record.snapshot.fields,
    files,
    status: 'saved', savedAt: record.updated_at,
    pending: files.some((file, i) => Boolean(file.stageId && !record.snapshot.files[i].stageId)),
  };
}

export function newDraft(): Draft {
  return { id: randomUUID(), version: 0, fields: {}, files: [], status: 'saved', pending: false, savedAt: new Date().toISOString() };
}

export async function uploadFile(
  owner: string, scope: string, item: LocalFile, incident?: string,
  progress?: (percentage: number) => void, signal?: AbortSignal, conversation?: string,
) {
  if (!incident && !conversation) {
    const resumed = await resumeLargeAttachment(owner,scope,item,progress,signal);
    if (resumed) return resumed;
  }
  return withPlainFile(owner, item, async file => {
    const session = await getAccess(owner);
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, 65_000);
    try {
      const result = await file.createUploadTask(apiUrl('/media/stage'), {
        fieldName: 'file', mimeType: item.type, uploadType: UploadType.MULTIPART, sessionType: 'foreground',
        headers: { Authorization: 'Bearer ' + session.access_token, Accept: 'application/json' },
        parameters: {
          scope_key: scope,
          ...(incident && { incident_id: incident }),
          ...(conversation && { conversation_id: conversation }),
        },
        signal: controller.signal, onProgress: ({ bytesSent, totalBytes }) => {
          if (totalBytes) progress?.(Math.min(99, Math.round(bytesSent / totalBytes * 100)));
        },
      }).uploadAsync();
      const data = parse(result.body);
      if (result.status !== 201 || !data?.media?.id) throw responseError(result.status, data);
      return data.media.id as string;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, 'The file upload was interrupted. The file is still saved on this device.');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  });
}

function parse(body: string) {
  try { return JSON.parse(body); } catch { return undefined; }
}
export async function uploadAvatar(owner: string, uri: string, mimeType: string) {
  const session = await getAccess(owner);
  const result = await new File(uri).createUploadTask(apiUrl('/account/avatar'), {
    uploadType: UploadType.MULTIPART, fieldName: 'picture', mimeType, sessionType: 'foreground',
    headers: { Authorization: 'Bearer ' + session.access_token, Accept: 'application/json' },
  }).uploadAsync();
  if (result.status !== 201) throw responseError(result.status, parse(result.body));
}

const reported = async (owner: string, key: string, signal?: AbortSignal) => {
  try { return (await api<{ report: Receipt }>(owner, '/submissions/' + key, { signal })).report; }
  catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
};

export async function saveServerDraft(owner: string, draft: Draft, signal?: AbortSignal) {
  return api<{ version: number }>(owner, '/drafts/' + draft.id, {
    method: 'PUT', body: { version: draft.version, snapshot: snapshot(draft) }, signal,
  });
}

export const serverDrafts = (owner: string) => api<{ drafts: ServerDraft[] }>(owner, '/drafts');

function mediaSync(owner: string, signal: AbortSignal, progress?: (text: string) => void) {
  return {
    signal, saveRevision: async (draft: Draft) => (await saveServerDraft(owner, draft, signal)).version,
    readyFiles: async (key: string) => {
      const response = await api<{ items: { id: string; ready: boolean }[] }>(owner, '/media/stage?scope=' + key, { signal });
      return new Set(response.items.filter(item => item.ready).map(item => item.id));
    },
    upload: (key: string, item: LocalFile) => uploadFile(owner, key, item, undefined,
      amount => progress?.('Uploading ' + item.name + ' · ' + amount + '%'), signal),
  };
}

export function syncAccountDraft(owner: string, draft: Draft, persist: (value: Draft) => Promise<void>, signal: AbortSignal) {
  return syncDraftMedia(draft, { ...mediaSync(owner, signal), persist });
}

export async function synchronizeReport(
  owner: string, original: Draft, persist: (draft: Draft) => Promise<void>,
  progress: (text: string) => void, signal: AbortSignal,
) {
  return runReportQueue(original, {
    persist, ...mediaSync(owner, signal, progress),
    receipt: key => reported(owner, key, signal),
    send: async draft => {
      const media = [...new Set(draft.files.flatMap(item => item.stageId ? [item.stageId] : []))];
      const result = await api<{ report: Receipt }>(owner, '/incidents', {
        method: 'POST', body: { ...draft.fields, submission_key: draft.id, draft_version: draft.version, media_ids: media }, signal,
      });
      return result.report;
    },
    online: () => Network.getNetworkStateAsync().then(isOnline).catch(() => false),
    announceSubmit: () => progress('Submitting to the agriculture office…'),
  });
}
