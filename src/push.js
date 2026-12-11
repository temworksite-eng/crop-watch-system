import { dataOf } from './errors.js';
import { pushPreview } from './push-preview.js';

const endpoint = 'https://exp.host/--/api/v2/push';
const retryDelay = (attempt) => Math.min(1800, 30 * 2 ** attempt);

async function expoRequest(fetcher, accessToken, path, body) {
  const result = await fetcher(endpoint + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json',
      ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12_000), redirect: 'error',
  });
  if (!result.ok) throw new Error('Expo request failed');
  const { data } = await result.json();
  if (!data) throw new Error('Expo returned no delivery results');
  return data;
}

function outcome(item, job, receipt) {
  if (!item) return ['retry', null, 120];
  if (item.status === 'ok') {
    if (receipt) return ['finished', null, 30];
    return typeof item.id === 'string' ? ['ticket', item.id, 900] : ['retry', null, 60];
  }
  const code = item.details?.error;
  if (code === 'DeviceNotRegistered') return ['unregistered', null, 30];
  if (code === 'MessageTooBig') return ['failed', null, 30];
  // Configuration errors also retry within the delivery's bounded lifetime.
  return ['retry', null, retryDelay(job.attempts)];
}

export async function runPushDelivery(service, accessToken, fetcher = fetch) {
  if (!accessToken?.trim()) throw new Error('Expo push authorization is required.');
  return deliverPushJobs(
    async (name, args) => dataOf(await service.rpc(name, args)),
    (path, body) => expoRequest(fetcher, accessToken, path, body),
  );
}

export async function deliverPushJobs(rpc, expo) {
  const jobs = await rpc('cw_mobile_push_preview_claim', { p_limit: 50 });
  const sending = jobs.filter((job) => !job.ticket);
  const checking = jobs.filter((job) => job.ticket);
  const finish = (job, [status, ticket, delay]) => rpc('cw_mobile_push_finish', {
    p_notification: job.notification_id, p_device: job.device_id, p_lease: job.lease,
    p_result: status, p_ticket: ticket, p_delay: delay,
  });
  if (sending.length) {
    let results = [];
    try {
      results = await expo('/send', sending.map((job) => ({
        to: job.push_token, title: 'CropWatch',
        body: pushPreview(job.preview_type, job.locale) ?? 'Open CropWatch to see an update.',
        data: { notificationId: job.notification_id }, channelId: 'case-updates', priority: 'high', ttl: 3600,
        collapseId: job.notification_id, tag: job.notification_id,
      })));
      if (!Array.isArray(results) || results.length !== sending.length) results = [];
    } catch {
      console.warn('CropWatch push send will retry.');
    }
    await Promise.all(sending.map((job, index) => finish(job, outcome(results[index], job, false))));
  }
  if (checking.length) {
    let results = {};
    try {
      results = await expo('/getReceipts', { ids: checking.map((job) => job.ticket) });
      if (typeof results !== 'object' || Array.isArray(results)) results = {};
    } catch {
      console.warn('CropWatch push receipt check will retry.');
    }
    await Promise.all(checking.map((job) => finish(job, outcome(results[job.ticket], job, true))));
  }
  return jobs.length;
}
