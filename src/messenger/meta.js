import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const pageId = /^(?:[0-9]{1,30})$/;
const token = /^[A-Za-z0-9_-]{43}$/;
export const referralToken = value => typeof value === 'string' && token.test(value);
export const digest = value => createHash('sha256').update(value).digest('hex');

export function demoConfig(env, origin, ready) {
  if (env.CROPWATCH_META_DEMO !== '1') return null;
  const id = env.CROPWATCH_META_PAGE_ID?.trim();
  const version = env.CROPWATCH_META_GRAPH_VERSION?.trim();
  const secret = env.CROPWATCH_META_APP_SECRET?.trim();
  const verify = env.CROPWATCH_META_VERIFY_TOKEN?.trim();
  const access = env.CROPWATCH_META_PAGE_TOKEN?.trim();
  if (!ready || !pageId.test(id || '') || !/^v\d+\.\d+$/.test(version || '')
    || !secret || !verify || !access) {
    throw new Error('Configure the isolated CropWatch database, demo Page ID, Graph API version and Messenger credentials.');
  }
  // Refuse the known live CropWatch host and require explicit staging confirmation.
  if (env.CROPWATCH_META_ISOLATED_DATABASE !== '1' || new URL(origin).hostname === 'cropwatch-caraga.onrender.com') {
    throw new Error('The Messenger demonstration requires a separate CropWatch environment and database.');
  }
  return { id, version, secret, verify, access, origin, pageUrl: 'https://m.me/' + id };
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function authentic(body, signature, secret) {
  return Buffer.isBuffer(body) && /^sha256=[a-f0-9]{64}$/.test(signature || '')
    && safeEqual(signature, 'sha256=' + createHmac('sha256', secret).update(body).digest('hex'));
}

export function linkToken(secret, id) {
  return createHmac('sha256', secret).update('cropwatch-meta-connect/v1:' + id).digest('base64url');
}

function bounded(value, size) {
  return typeof value === 'string' && value.length <= size && !value.includes('\0') ? value : '';
}

export function webhookEvents(payload, id, now = Date.now()) {
  const events = [];
  if (payload?.object !== 'page' || !Array.isArray(payload.entry)) return events;
  for (const entry of payload.entry) {
    if (entry?.id !== id || !Array.isArray(entry.messaging)) continue;
    for (const item of entry.messaging) {
      const psid = item?.sender?.id;
      const at = item?.timestamp;
      if (typeof psid !== 'string' || !pageId.test(psid) || psid === id || item?.recipient?.id !== id
        || !Number.isSafeInteger(at) || at > now + 120_000 || at < now - 86_400_000 || item.message?.is_echo) continue;
      const push = (key, data) => events.push({ psid, at, key, data });
      const ref = item.referral?.ref || item.postback?.referral?.ref;
      if (typeof ref === 'string' && ref.startsWith('cw_') && referralToken(ref.slice(3))) {
        push('ref:' + digest(ref), { type: 'referral', ref: digest(ref.slice(3)) });
      } else if (item.message) {
        const mid = bounded(item.message.mid, 250);
        if (!mid) continue;
        const attachments = Array.isArray(item.message.attachments) ? item.message.attachments : [];
        push('msg:' + mid, { type: 'message', text: bounded(item.message.text, 4000),
          quick: bounded(item.message.quick_reply?.payload, 100),
          photo: attachments.length === 1 && attachments[0]?.type === 'image' ? bounded(attachments[0].payload?.url, 2500) : '',
          hasAttachment: attachments.length > 0 });
      } else if (item.postback) {
        const mid = bounded(item.postback.mid, 250) || psid + ':' + at;
        push('post:' + mid, { type: 'postback', quick: bounded(item.postback.payload, 100) });
      } else if (Array.isArray(item.delivery?.mids)) {
        const mids = item.delivery.mids.slice(0, 100).map(mid => bounded(mid, 250)).filter(Boolean);
        if (mids.length) push('delivery:' + psid + ':' + at + ':' + digest(mids.join('|')), { type: 'delivery', mids });
      } else if (Number.isSafeInteger(item.read?.watermark) && item.read.watermark > 0 && item.read.watermark <= now + 120_000) {
        push('read:' + psid + ':' + item.read.watermark, { type: 'read', watermark: item.read.watermark });
      }
    }
  }
  return events;
}

export async function sendMessage(config, psid, message, transport = fetch) {
  try {
    const response = await transport('https://graph.facebook.com/' + config.version + '/' + config.id + '/messages', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + config.access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message }),
    });
    const result = await response.json().catch(() => ({}));
    const code = result.error?.code;
    if (response.ok && typeof result.message_id === 'string' && result.message_id.length <= 250) {
      return { status: 'done', mid: result.message_id };
    }
    if (response.status === 429 || [4, 17, 32, 613].includes(code)) {
      return { status: 'retry', delay: Number(response.headers.get('retry-after')) || 0 };
    }
    if ([10, 200, 551].includes(code)) return { status: 'restricted' };
    // Meta does not expose a Send API idempotency key. An ambiguous outcome needs review.
    return { status: response.ok || response.status >= 500 ? 'uncertain' : 'failed' };
  } catch {
    return { status: 'uncertain' };
  }
}

export async function downloadPhoto(value, transport = fetch) {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port
    || !/^(?:[a-z0-9-]+\.)+(?:fbcdn\.net|fbsbx\.com)$/.test(url.hostname)) throw new Error('Unsupported photo host');
  const response = await transport(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  const limit = 5 * 1024 ** 2;
  const type = response.headers.get('content-type')?.split(';')[0];
  if (!response.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type)
    || Number(response.headers.get('content-length')) > limit || !response.body) throw new Error('Unsupported photo');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Photo exceeds the size limit');
    chunks.push(chunk);
  }
  return { data: Buffer.concat(chunks), type };
}
