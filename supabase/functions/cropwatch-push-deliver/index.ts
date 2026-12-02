// Invoked by the database webhook and the Supabase retry schedule.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pushPreview } from '../../../src/push-preview.js';

const encoder = new TextEncoder();
const endpoint = 'https://exp.host/--/api/v2/push';
const pause = (attempt: number) => Math.min(1800, 30 * 2 ** attempt);
type Job = {
  notification_id: string; device_id: string; lease: string; push_token: string;
  ticket: string | null; attempts: number; locale: string; preview_type: string | null;
};
type Result = { status: string; id?: string; details?: { error?: string } };

function outcome(item: Result | undefined, job: Job, receipt: boolean): [string, string | null, number] {
  if (!item) return ['retry', null, 120];
  if (item.status === 'ok') {
    if (receipt) return ['finished', null, 30];
    return typeof item.id === 'string' ? ['ticket', item.id, 900] : ['retry', null, 60];
  }
  if (item.details?.error === 'DeviceNotRegistered') return ['unregistered', null, 30];
  if (item.details?.error === 'MessageTooBig') return ['failed', null, 30];
  return ['retry', null, pause(job.attempts)];
}

Deno.serve(async (request) => {
  const key = Deno.env.get('CROPWATCH_DB_SECRET_KEY');
  // Older deployments already keep the database key in Vault. Derive a scoped
  // scheduler credential until an explicitly provisioned webhook key is present.
  const webhookKey = Deno.env.get('CROPWATCH_PUSH_WEBHOOK_KEY')
    || (key ? createHmac('sha256', key).update('cropwatch-mobile-push-scheduler-v1').digest('hex') : undefined);
  const expoToken = Deno.env.get('EXPO_PUSH_ACCESS_TOKEN');
  const url = Deno.env.get('SUPABASE_URL');
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!key || !expoToken || !url || !webhookKey || !/^[a-f0-9]{64}$/i.test(webhookKey)) {
    return new Response('Worker is not configured', { status: 503 });
  }
  const supplied = request.headers.get('x-cropwatch-push-key') || '';
  if (!/^[a-f0-9]{64}$/i.test(supplied) || !timingSafeEqual(encoder.encode(webhookKey), encoder.encode(supplied))) {
    return new Response('Unauthorized', { status: 401 });
  }
  const rpc = async (name: string, body: Record<string, unknown>) => {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`Database ${name} returned ${response.status}`);
    return response.status === 204 ? null : await response.json();
  };
  const expo = async (path: string, body: unknown) => {
    const response = await fetch(endpoint + path, {
      method: 'POST', headers: { Authorization: `Bearer ${expoToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(12000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`Expo ${path} returned ${response.status}`);
    const result = await response.json();
    if (!result.data) throw new Error('Expo returned no results');
    return result.data;
  };
  try {
    const jobs = await rpc('cw_mobile_push_preview_claim', { p_limit: 50 }) as Job[];
    const sending = jobs.filter((job) => !job.ticket);
    const checking = jobs.filter((job) => job.ticket);
    const finish = (job: Job, [status, ticket, delay]: [string, string | null, number]) =>
      rpc('cw_mobile_push_finish', { p_notification: job.notification_id, p_device: job.device_id,
        p_lease: job.lease, p_result: status, p_ticket: ticket, p_delay: delay });
    if (sending.length) {
      let results: Result[] = [];
      try {
        const response = await expo('/send', sending.map((job) => ({
          to: job.push_token, title: 'CropWatch',
          body: pushPreview(job.preview_type, job.locale) ?? 'Open CropWatch to see an update.',
          data: { notificationId: job.notification_id }, channelId: 'case-updates', priority: 'high', ttl: 3600,
          collapseId: job.notification_id, tag: job.notification_id,
        })));
        if (Array.isArray(response) && response.length === sending.length) results = response;
      } catch { console.warn('CropWatch push send will retry.'); }
      await Promise.all(sending.map((job, index) => finish(job, outcome(results[index], job, false))));
    }
    if (checking.length) {
      let results: Record<string, Result> = {};
      try {
        const response = await expo('/getReceipts', { ids: checking.map((job) => job.ticket) });
        if (typeof response === 'object' && !Array.isArray(response)) results = response;
      } catch { console.warn('CropWatch push receipt check will retry.'); }
      await Promise.all(checking.map((job) => finish(job, outcome(results[job.ticket!], job, true))));
    }
    return Response.json({ processed: jobs.length });
  } catch {
    console.error('CropWatch push delivery failed.');
    return new Response('Push delivery failed', { status: 500 });
  }
});
