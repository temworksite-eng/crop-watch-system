import { timingSafeEqual } from 'node:crypto';
import { browserPushConfig, processWebPush } from '../../../src/web-push.js';

const encoder = new TextEncoder();
Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const env = {
    CROPWATCH_WEB_PUSH_ENABLED: Deno.env.get('CROPWATCH_WEB_PUSH_ENABLED'),
    CROPWATCH_WEB_PUSH_PUBLIC_KEY: Deno.env.get('CROPWATCH_WEB_PUSH_PUBLIC_KEY'),
    CROPWATCH_WEB_PUSH_PRIVATE_KEY: Deno.env.get('CROPWATCH_WEB_PUSH_PRIVATE_KEY'),
    CROPWATCH_WEB_PUSH_SUBJECT: Deno.env.get('CROPWATCH_WEB_PUSH_SUBJECT'),
  };
  const vapid = browserPushConfig(env);
  const key = Deno.env.get('CROPWATCH_DB_SECRET_KEY');
  const gate = Deno.env.get('CROPWATCH_WEB_PUSH_WEBHOOK_KEY') || '';
  const rawUrl = Deno.env.get('SUPABASE_URL') || '';
  let url: URL;
  try { url = new URL(rawUrl); } catch { return new Response('Worker is not configured', { status: 503 }); }
  if (!vapid || !key || !/^[a-f0-9]{64}$/i.test(gate) || url.protocol !== 'https:'
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    return new Response('Worker is not configured', { status: 503 });
  }
  const supplied = request.headers.get('x-cropwatch-web-push-key') || '';
  if (!/^[a-f0-9]{64}$/i.test(supplied) || !timingSafeEqual(encoder.encode(supplied), encoder.encode(gate))) {
    return new Response('Unauthorized', { status: 401 });
  }
  const db = {
    rpc(name: string, body: Record<string, unknown>) {
      if (!['cw_web_push_preview_claim','cw_web_push_current','cw_web_push_finish'].includes(name)) throw new Error('Invalid worker operation');
      return { abortSignal: async (signal: AbortSignal) => {
        const response = await fetch(new URL('/rest/v1/rpc/' + name, url), {
          method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal, redirect: 'error',
        });
        if (!response.ok) return { error: { code: 'CW503' } };
        return { data: response.status === 204 ? null : await response.json(), error: null };
      } };
    },
  };
  try {
    const totals = await processWebPush(db, vapid);
    return Response.json(totals);
  } catch {
    console.error('CropWatch browser push delivery will retry.');
    return new Response('Delivery could not finish. Queued jobs remain recoverable.', { status: 503 });
  }
});
