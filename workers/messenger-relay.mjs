const endpoint = '/webhooks/messenger';
const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' };
const tokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const encoder = new TextEncoder();
const sizeLimit = 128 * 1024;
const retentionMs = 15 * 60_000;
const pagePattern = /^\d{1,32}$/;
const relayPrefix = '/internal/messenger/';
const graph = 'https://graph.facebook.com/v27.0';
const metaAppId = '1201146818929881';

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function matchToken(candidate, expected) {
  const [left, right] = await Promise.all([digest(candidate), digest(expected)]);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function readBody(request) {
  const raw = new Uint8Array(sizeLimit);
  let length = 0;
  const stream = request.body?.getReader();
  if (!stream) return new Response('Missing body', { status: 400, headers });
  try {
    while (true) {
      const { value, done } = await stream.read();
      if (done) break;
      if (length + value.byteLength > sizeLimit) {
        await stream.cancel();
        return new Response('Body too large', { status: 413, headers });
      }
      raw.set(value, length);
      length += value.byteLength;
    }
  } finally {
    stream.releaseLock();
  }

  return raw.subarray(0, length);
}

async function wakeInbox(secret) {
  const time = String(Date.now());
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode('wake:' + time));
  const signature = Array.from(new Uint8Array(mac), byte => byte.toString(16).padStart(2, '0')).join('');
  const response = await fetch('https://cropwatch-caraga.onrender.com/webhooks/messenger/wake', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25_000),
    headers: { 'X-CropWatch-Time': time, 'X-CropWatch-Signature': signature },
  });
  await response.body?.cancel();
}

async function receive(request, env, ctx) {
  const secret = env.CROPWATCH_META_APP_SECRET;
  const page = env.CROPWATCH_META_PAGE_ID;
  if (!/^[a-f0-9]{32,128}$/i.test(secret ?? '') || !pagePattern.test(page ?? '')) {
    return new Response('Message delivery is disabled', { status: 503, headers });
  }

  const signature = request.headers.get('X-Hub-Signature-256');
  if (!/^sha256=[a-f0-9]{64}$/.test(signature ?? '')) {
    return new Response('Invalid signature', { status: 401, headers });
  }

  const bytes = await readBody(request);
  if (bytes instanceof Response) return bytes;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const mac = Uint8Array.from(signature.slice(7).match(/../g), pair => Number.parseInt(pair, 16));
  if (!await crypto.subtle.verify('HMAC', key, mac, bytes)) {
    return new Response('Invalid signature', { status: 401, headers });
  }

  let event;
  try { event = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return new Response('Invalid JSON', { status: 400, headers }); }
  if (event?.object !== 'page' || !Array.isArray(event.entry)) {
    return new Response('Expected a Page event', { status: 400, headers });
  }
  const entries = event.entry.filter(entry => entry?.id === page);
  if (!entries.length) return new Response('Page does not match', { status: 403, headers });
  if (!env.MESSENGER_EVENTS) return new Response('Messenger relay unavailable', { status: 503, headers });

  const body = JSON.stringify({ object: 'page', entry: entries });
  const id = Array.from(await digest(body), byte => byte.toString(16).padStart(2, '0')).join('');
  const time = Date.now();
  await env.MESSENGER_EVENTS.batch([
    env.MESSENGER_EVENTS.prepare('DELETE FROM webhook_events WHERE received_at < ?').bind(time - retentionMs),
    env.MESSENGER_EVENTS.prepare('INSERT OR IGNORE INTO webhook_events (id, received_at, body) VALUES (?, ?, ?)').bind(id, time, body),
  ]);
  console.info('Accepted a signed CropWatch Messenger Page event');
  // A signed event can wake the Free Render web service while this reply returns to Meta.
  ctx.waitUntil(wakeInbox(env.CROPWATCH_MESSENGER_RELAY_TOKEN).catch(() => undefined));
  return new Response('OK', { headers });
}

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

async function senderProfile(request, env) {
  const raw = await readBody(request);
  if (raw instanceof Response) return raw;
  let id;
  try { id = JSON.parse(new TextDecoder().decode(raw)).id; } catch { return json({}, 400); }
  if (!pagePattern.test(id ?? '') || typeof id !== 'string') return json({}, 400);
  const response = await fetch(graph + '/' + id + '?fields=first_name,last_name,profile_pic', {
    headers: { Authorization: 'Bearer ' + env.CROPWATCH_META_PAGE_TOKEN },
    redirect: 'error', signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) return json({}, 404);
  const { first_name, last_name, profile_pic } = await response.json();
  return json({ first_name, last_name, profile_pic });
}

async function sendReply(request, env) {
  if (!env.CROPWATCH_META_PAGE_TOKEN || !pagePattern.test(env.CROPWATCH_META_PAGE_ID ?? '')) return json({}, 503);
  const auth = { Authorization: 'Bearer ' + env.CROPWATCH_META_PAGE_TOKEN };
  const invalid = () => json({ error: 'Invalid Messenger reply' }, 400);
  let body;
  if (request.headers.get('Content-Type')?.startsWith('multipart/form-data;')) {
    const size = Number(request.headers.get('content-length'));
    if (!size || size > 8 * 1024 ** 2) return invalid();
    let id, file;
    try {
      const form = await request.formData();
      id = JSON.parse(form.get('recipient')).id;
      file = form.get('filedata');
    } catch { return invalid(); }
    if (typeof id !== 'string' || !pagePattern.test(id) || file?.type !== 'image/jpeg' || !file.size) return invalid();
    body = new FormData();
    body.set('recipient', JSON.stringify({ id }));
    body.set('messaging_type', 'RESPONSE');
    body.set('message', JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: false } } }));
    body.set('filedata', file, 'photo.jpg');
  } else {
    const raw = await readBody(request);
    if (raw instanceof Response) return raw;
    let input;
    try { input = JSON.parse(new TextDecoder().decode(raw)); } catch { return invalid(); }
    const id = input?.recipient?.id;
    const message = input?.message;
    if (typeof id !== 'string' || !pagePattern.test(id) || input.messaging_type !== 'RESPONSE'
        || typeof message?.text !== 'string' || Array.from(message.text).length > 2000) return invalid();
    auth['Content-Type'] = 'application/json';
    body = JSON.stringify({ recipient: { id }, messaging_type: 'RESPONSE', message });
  }
  const response = await fetch(graph + '/' + env.CROPWATCH_META_PAGE_ID + '/messages', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(6500),
    headers: auth, body,
  });
  if (response.status >= 300 && response.status < 400) return json({ error: 'Unexpected Meta redirect' }, 502);
  if (response.ok) console.info('Meta accepted a CropWatch Messenger reply');
  const outgoing = new Headers({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
  const retry = response.headers.get('retry-after');
  if (retry) outgoing.set('Retry-After', retry);
  return new Response(response.body, { status: response.status, headers: outgoing });
}

async function relay(request, url, env) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1];
  const expected = env.CROPWATCH_MESSENGER_RELAY_TOKEN;
  if (!token || !tokenPattern.test(expected ?? '') || !await matchToken(token, expected)) {
    return json({ error: 'Unauthorized' }, 401);
  }
  if (!env.MESSENGER_EVENTS) return json({ error: 'Relay unavailable' }, 503);
  if (url.pathname === relayPrefix + 'status' && request.method === 'GET') {
    const tokenConfigured = Boolean(env.CROPWATCH_META_PAGE_TOKEN);
    const status = { pageId: env.CROPWATCH_META_PAGE_ID, tokenConfigured };
    if (!tokenConfigured || url.searchParams.get('check') !== 'page') return json(status);
    const response = await fetch(graph + '/me?fields=id', {
      signal: AbortSignal.timeout(6500), redirect: 'manual',
      headers: { Authorization: 'Bearer ' + env.CROPWATCH_META_PAGE_TOKEN },
    });
    const result = await response.json().catch(() => null);
    const graphError = result?.error;
    if (response.ok && result?.id === status.pageId) {
      return json({ ...status, pageTokenMatches: true, graphStatus: response.status });
    }
    const debugUrl = new URL(graph + '/debug_token');
    debugUrl.searchParams.set('input_token', env.CROPWATCH_META_PAGE_TOKEN);
    const diagnostic = await fetch(debugUrl, {
      signal: AbortSignal.timeout(6500), redirect: 'manual',
      headers: { Authorization: 'Bearer ' + metaAppId + '|' + env.CROPWATCH_META_APP_SECRET },
    });
    const detail = await diagnostic.json().catch(() => null);
    const tokenInfo = detail?.data;
    const debugError = detail?.error ?? tokenInfo?.error;
    const tokenType = ['PAGE', 'USER', 'APP', 'CLIENT'].includes(tokenInfo?.type) ? tokenInfo.type : null;
    const details = {
      valid: tokenInfo?.is_valid === true,
      pageMatches: tokenInfo?.profile_id === status.pageId,
      appMatches: tokenInfo?.app_id === metaAppId,
      canMessage: Array.isArray(tokenInfo?.scopes) && tokenInfo.scopes.includes('pages_messaging'),
    };
    return json({
      ...status, pageTokenMatches: diagnostic.ok && tokenType === 'PAGE' && Object.values(details).every(Boolean),
      graphStatus: response.status,
      graphCode: Number.isInteger(graphError?.code) ? graphError.code : null,
      graphSubcode: Number.isInteger(graphError?.error_subcode) ? graphError.error_subcode : null,
      debugStatus: diagnostic.status,
      debugCode: Number.isInteger(debugError?.code) ? debugError.code : null,
      debugSubcode: Number.isInteger(debugError?.error_subcode) ? debugError.error_subcode : null,
      tokenType, ...details,
    });
  }
  if (url.pathname === relayPrefix + 'events' && request.method === 'GET') {
    const cutoff = Date.now() - retentionMs;
    await env.MESSENGER_EVENTS.prepare('DELETE FROM webhook_events WHERE received_at < ?').bind(cutoff).run();
    const { results } = await env.MESSENGER_EVENTS.prepare(
      'SELECT id, body FROM webhook_events WHERE received_at >= ? ORDER BY received_at, id LIMIT 8',
    ).bind(cutoff).all();
    return json({ events: results });
  }
  if (url.pathname === relayPrefix + 'ack' && request.method === 'POST') {
    const id = url.searchParams.get('id');
    if (!/^[a-f0-9]{64}$/.test(id ?? '')) return json({ error: 'Invalid event ID' }, 400);
    await env.MESSENGER_EVENTS.prepare('DELETE FROM webhook_events WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  if (url.pathname === relayPrefix + 'profile' && request.method === 'POST') return senderProfile(request, env);
  if (url.pathname === relayPrefix + 'send' && request.method === 'POST') return sendReply(request, env);
  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith(relayPrefix)) return relay(request, url, env);
    if (url.pathname !== endpoint) return new Response('Not found', { status: 404, headers });
    if (request.method === 'POST') return receive(request, env, ctx);
    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
    }

    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const secret = env.CROPWATCH_META_VERIFY_TOKEN;
    if (mode !== 'subscribe' || !tokenPattern.test(token ?? '')
        || !tokenPattern.test(secret ?? '') || !/^\d{1,128}$/.test(challenge ?? '')
        || !await matchToken(token, secret)) {
      return new Response('Forbidden', { status: 403, headers });
    }
    return new Response(challenge, { headers });
  },
};
