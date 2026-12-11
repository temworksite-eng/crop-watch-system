const endpoint = '/webhooks/messenger';
const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' };
const tokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const encoder = new TextEncoder();
const sizeLimit = 128 * 1024;

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function matchToken(candidate, expected) {
  const [left, right] = await Promise.all([digest(candidate), digest(expected)]);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function receive(request, env) {
  const secret = env.CROPWATCH_META_APP_SECRET;
  const page = env.CROPWATCH_META_PAGE_ID;
  if (!/^[a-f0-9]{32,128}$/i.test(secret ?? '') || !/^\d{1,32}$/.test(page ?? '')) {
    return new Response('Message delivery is disabled', { status: 503, headers });
  }

  const signature = request.headers.get('X-Hub-Signature-256');
  if (!/^sha256=[a-f0-9]{64}$/.test(signature ?? '')) {
    return new Response('Invalid signature', { status: 401, headers });
  }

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

  const bytes = raw.subarray(0, length);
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
  if (!event.entry.some(entry => entry?.id === page)) {
    return new Response('Page does not match', { status: 403, headers });
  }

  // The staging smoke test confirms receipt without recording the event body.
  console.info('Accepted a signed demo Messenger Page event');
  return new Response('OK', { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== endpoint) return new Response('Not found', { status: 404, headers });
    if (request.method === 'POST') return receive(request, env);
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
