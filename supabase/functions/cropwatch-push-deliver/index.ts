// Invoked by the database webhook and the Supabase retry schedule.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { deliverPushJobs } from '../../../src/push.js';

const encoder = new TextEncoder();
const endpoint = 'https://exp.host/--/api/v2/push';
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
    return Response.json({ processed: await deliverPushJobs(rpc, expo) });
  } catch {
    console.error('CropWatch push delivery failed.');
    return new Response('Push delivery failed', { status: 500 });
  }
});
