const encoder = new TextEncoder();
const maxBytes = 8192;
const model = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
const windowMs = 60_000;
const error = status => Response.json({ error: 'Bantay inference unavailable.' }, { status });

async function readBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return text + decoder.decode();
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/infer') return error(404);
    const timestamp = request.headers.get('x-bantay-timestamp') ?? '';
    const signature = request.headers.get('x-bantay-signature') ?? '';
    if (!env.BANTAY_RELAY_SECRET || !/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > windowMs
        || !/^[a-f\d]{64}$/.test(signature)) return error(401);

    let body;
    try {
      body = await readBody(request);
    } catch {
      return error(400);
    }
    if (body === null) return error(413);
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.BANTAY_RELAY_SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const supplied = Uint8Array.from(signature.match(/../g), pair => Number.parseInt(pair, 16));
    if (!await crypto.subtle.verify('HMAC', key, supplied, encoder.encode(timestamp + '\n' + body))) return error(401);

    let messages;
    try {
      messages = JSON.parse(body)?.messages;
    } catch {
      return error(400);
    }
    if (!Array.isArray(messages) || ![2, 4, 6].includes(messages.length)
        || messages.some((message, index) => typeof message?.content !== 'string'
          || message.role !== (index === 0 ? 'system' : index % 2 ? 'user' : 'assistant'))) return error(400);

    try {
      const result = await env.AI.run(model, { messages, max_tokens: 256, temperature: 0.2 });
      return Response.json({ result }, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
      return error(503);
    }
  },
};
