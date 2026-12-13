import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, raw } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError, mutationData } from './errors.js';
import { pageEvent } from './assistant/page.js';
import { photoPayload, readPageMessage } from './messenger-inbox.js';
import { assistedEvent } from './assistant/messenger.js';
import { isUuid } from './validation.js';

const pageIdPattern = /^\d{1,32}$/;
const challengePattern = /^[a-f\d]{64}$/;
const actionPattern = /^(assistant|human|link|agree|settings|updates-on|updates-off|menu|threads|reports|knowledge|report|cancel|save-draft|question|update|unlink|(thread|confirm|submit):[a-f\d-]{36})$/;
const day = 24 * 60 * 60_000;
// Matches the Page app used by the relay. Direct integrations may use another app.
const relayAppId = '1201146818929881';

export function readMessengerConfig(env, ready) {
  if ((env.CROPWATCH_MESSENGER_ENABLED ?? env.CROPWATCH_MESSENGER_DEMO) !== '1') return null;
  const pageId = env.CROPWATCH_META_PAGE_ID?.trim();
  const relayUrl = env.CROPWATCH_MESSENGER_RELAY_URL?.trim();
  const relayToken = env.CROPWATCH_MESSENGER_RELAY_TOKEN?.trim();
  if (!ready || !pageIdPattern.test(pageId ?? '')) throw new Error('Configure the Messenger Page and database.');
  if (relayUrl || relayToken) {
    if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(relayUrl ?? '')
        || !challengePattern.test(relayToken ?? '')) throw new Error('Configure the dedicated Messenger relay URL and token.');
    return { pageId, pageUrl: 'https://m.me/' + pageId, relay: { url: relayUrl, token: relayToken } };
  }
  const appId = env.CROPWATCH_META_APP_ID?.trim();
  const appSecret = env.CROPWATCH_META_APP_SECRET?.trim();
  const pageToken = env.CROPWATCH_META_PAGE_TOKEN?.trim();
  const verifyToken = env.CROPWATCH_META_VERIFY_TOKEN?.trim();
  const version = env.CROPWATCH_META_GRAPH_VERSION?.trim();
  if (!/^[a-f\d]{32,128}$/i.test(appSecret ?? '')
      || !/^\S{20,4096}$/.test(pageToken ?? '') || !/^[A-Za-z\d_-]{32,128}$/.test(verifyToken ?? '')
      || !/^v\d{1,2}\.0$/.test(version ?? '')) throw new Error('Configure the Messenger Page, Graph version and server credentials.');
  return { pageId, ...(appId && { appId }), appSecret, pageToken, verifyToken, version, pageUrl: 'https://m.me/' + pageId };
}

function equal(left, right) {
  const hash = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(left), hash(right));
}

async function rpc(service, action, args) {
  return mutationData(await service.rpc('cw_messenger_' + action, args));
}

function validAt(value, now) {
  return Number.isSafeInteger(value) && value >= now - day && value <= now + 5 * 60_000;
}

async function receive(service, meta, entry, event, now) {
  const echo = event?.message?.is_echo === true;
  const psid = echo ? event.recipient?.id : event?.sender?.id;
  const pageId = echo ? event.sender?.id : event?.recipient?.id;
  if (typeof psid !== 'string' || !pageIdPattern.test(psid) || psid === meta.pageId || pageId !== meta.pageId) return;
  const time = event.timestamp ?? entry.time;
  if (!validAt(time, now)) return;
  const page = { p_page: meta.pageId, p_psid: psid };
  if (echo) {
    // The Page app's own sends already have a durable outbox record. Native
    // Facebook replies are recorded as Page messages, never as signed-in staff.
    const message = event.message;
    if (!meta.inbox || !validId(message.mid) || String(message.app_id) === (meta.appId || relayAppId)
        || message.metadata === 'cropwatch-outbox') return;
    const { text, photo } = await readPageMessage(service, message);
    if ((!text && !photo) || text.includes('\0') || Array.from(text).length > 2000) return;
    return rpc(service, 'page_echo', {
      ...page,p_at:timestamp(time),p_event:message.mid,p_text:text,p_photo:photo,
    });
  }
  if (Array.isArray(event.delivery?.mids) || validAt(event.read?.watermark, now)) {
    const mids = Array.isArray(event.delivery?.mids) ? event.delivery.mids.slice(0, 25).filter(validId) : [];
    await rpc(service, 'receipt', { ...page, p_ids: mids, p_read_before: mids.length ? null
      : validAt(event.read?.watermark, now) ? timestamp(event.read.watermark) : null });
    return;
  }
  if (event.account_linking?.status === 'unlinked') return;
  if (meta.inbox) {
    const control = event.message?.quick_reply?.payload ?? event.postback?.payload;
    const rawText = event.message?.text;
    if (typeof rawText === 'string' && (rawText.includes('\0') || Array.from(rawText).length > 2000)) return;
    if (!event.message && !control && !event.referral) return;
    const mid = event.message?.mid ?? event.postback?.mid;
    const fallback = [psid,time,control,rawText];
    if (event.message?.attachments?.length) fallback.push(event.message.attachments);
    const id = validId(mid) ? mid : createHash('sha256').update(JSON.stringify(fallback)).digest('hex');
    return pageEvent(service, meta, { psid, id, time: timestamp(time), message: event.message, control, referral: event.referral });
  }
  let action;
  const payload = event.message?.quick_reply?.payload ?? event.postback?.payload;
  if (payload !== undefined || event.referral) {
    action = typeof payload === 'string' && actionPattern.test(payload) ? payload : 'menu';
  } else if (event.message?.attachments?.length) action = 'attachment';
  else if (typeof event.message?.text === 'string') {
    action = /^(help|menu|start)$/i.test(event.message.text.trim()) ? 'menu' : 'text';
  } else return;
  const message = action === 'text' ? event.message.text.trim() : '';
  if (message.includes('\0') || Array.from(message).length > 2000) return;
  const mid = event.message?.mid ?? event.postback?.mid;
  const eventId = validId(mid) ? mid : createHash('sha256')
    .update(JSON.stringify([psid, time, action, message])).digest('hex');
  if (meta.assisted) {
    return assistedEvent(service,meta.ai,{page:meta.pageId,psid,id:eventId,time:timestamp(time),
      action,text:message,attachments:event.message?.attachments ?? []});
  }
  await rpc(service, 'receive', { ...page, p_event: eventId, p_at: timestamp(time),
    p_action: action, p_text: message, p_offer: randomBytes(32).toString('hex') });
}

function validId(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 300 && !value.includes('\0');
}

function timestamp(time) {
  return new Date(time).toISOString();
}

async function receivePage(service, meta, payload, notify) {
  if (payload?.object !== 'page' || !Array.isArray(payload.entry)) throw new HttpError(400, 'Expected a Page event.');
  const now = Date.now();
  for (const entry of payload.entry) {
    if (entry?.id !== meta.pageId || !Array.isArray(entry.messaging)) continue;
    try {
      for (const event of entry.messaging) await receive(service, meta, entry, event, now);
    } finally {
      // Earlier events may have committed even if a later one needs a retry.
      notify?.();
    }
  }
}

export function messengerWebhook(meta, service, notify, deliver) {
  const router = Router();
  if (meta?.relay && service) {
    router.post('/wake', (req, res) => {
      const time = req.get('x-cropwatch-time');
      const signature = req.get('x-cropwatch-signature');
      if (!/^\d{13}$/.test(time ?? '') || Math.abs(Date.now() - Number(time)) > 60_000 ||
          !/^[a-f0-9]{64}$/.test(signature ?? '') ||
          !equal(signature, createHmac('sha256', meta.relay.token).update('wake:' + time).digest('hex'))) return res.sendStatus(401);
      deliver?.();
      res.sendStatus(204);
    });
  }
  if (!meta?.appSecret || !service) return router;
  router.get('/', (req, res) => {
    const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
    if (mode !== 'subscribe' || typeof token !== 'string' || !equal(token, meta.verifyToken)
        || typeof challenge !== 'string' || !/^\d{1,128}$/.test(challenge)) return res.sendStatus(403);
    res.type('text').send(challenge);
  });
  router.post('/', raw({ type: 'application/json', limit: '128kb', inflate: false }), async (req, res) => {
    const signature = req.get('x-hub-signature-256');
    if (!Buffer.isBuffer(req.body) || !/^sha256=[a-f\d]{64}$/.test(signature ?? '')) return res.sendStatus(401);
    const expected = 'sha256=' + createHmac('sha256', meta.appSecret).update(req.body).digest('hex');
    if (!equal(signature, expected)) return res.sendStatus(401);
    let payload;
    try { payload = JSON.parse(req.body); } catch { return res.sendStatus(400); }
    await receivePage(service, meta, payload, notify);
    deliver?.();
    res.sendStatus(200);
  });
  router.use((error, _req, res, _next) => {
    console.error('CropWatch Messenger webhook rejected', error.code || error.type || error.name);
    res.sendStatus([400, 413, 415].includes(error.status) ? error.status : 503);
  });
  return router;
}

export function messengerAccountRoutes(meta, service, requireSession, notify) {
  const router = Router();
  if (!meta || !service) return router;
  const limit = rateLimit({ windowMs: 15 * 60_000, limit: 12, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false });
  router.get('/messenger/link', requireSession, async (req, res) => {
    const linked = await rpc(service, 'status', { p_page: meta.pageId, p_actor: req.actor.id });
    res.json({ linked, pageUrl: meta.pageUrl, ...(meta.inbox && { managedInbox: true }) });
  });
  router.post('/messenger/link', requireSession, limit, async (req, res) => {
    const { token, importText, conversation } = req.body ?? {};
    if (!challengePattern.test(typeof token === 'string' ? token : '') || typeof importText !== 'boolean'
        || (conversation != null && !isUuid(conversation))) throw new HttpError(422, 'Open a valid connection link from Messenger.');
    const allowed = await rpc(service, meta.assisted || meta.inbox ? 'assisted_consent' : 'consent', { p_page: meta.pageId, p_actor: req.actor.id,
      p_token: token, p_import: importText, p_thread: conversation ?? null });
    if (!allowed) throw new HttpError(409, 'This connection link expired or was used. Ask for a new link in Messenger.');
    res.json({ pageUrl: meta.pageUrl });
  });
  router.delete('/messenger/link', requireSession, limit, async (req, res) => {
    await rpc(service, 'unlink', { p_page: meta.pageId, p_actor: req.actor.id });
    notify?.();
    res.sendStatus(204);
  });
  return router;
}

function retrySeconds(header) {
  const seconds = Number(header);
  if (header && Number.isFinite(seconds) && seconds >= 0) return Math.min(1800, Math.ceil(seconds));
  const date = Date.parse(header);
  return Number.isNaN(date) ? 60 : Math.min(1800, Math.max(10, Math.ceil((date-Date.now())/1000)));
}

function relayRequest(meta, path, fetcher, options = {}) {
  return fetcher(meta.relay.url + '/internal/messenger/' + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: 'Bearer ' + meta.relay.token, ...(typeof options.body === 'string' && { 'Content-Type': 'application/json' }) },
  });
}

async function relayJson(meta, path, fetcher, options) {
  const response = await relayRequest(meta, path, fetcher, options);
  if (!response.ok) throw new Error('Messenger relay returned HTTP ' + response.status);
  return response.json();
}

export async function receiveMessengerRelay(meta, service, fetcher = fetch, notify) {
  const { events } = await relayJson(meta, 'events', fetcher);
  if (!Array.isArray(events) || events.length > 8) throw new Error('Invalid Messenger relay batch.');
  for (const event of events) {
    if (!challengePattern.test(event?.id ?? '') || typeof event.body !== 'string' || Buffer.byteLength(event.body) > 128 * 1024) {
      throw new Error('Invalid Messenger relay event.');
    }
    await receivePage(service, meta, JSON.parse(event.body), notify);
    await relayJson(meta, 'ack?id=' + event.id, fetcher, { method: 'POST' });
  }
  if (events.length) console.info('CropWatch chat relay=acknowledged batches=' + events.length);
  return events.length;
}

async function deliver(meta, origin, job, fetcher, service) {
  const { text, quick_replies, path } = job.content;
  const url = path?.startsWith('/') && !path.startsWith('//') ? new URL(path, origin) : null;
  const message = { ...(meta.inbox && {metadata:'cropwatch-outbox'}), text: url?.origin === origin ? text + '\n' + url.href : text, ...(quick_replies && { quick_replies }) };
  let body;
  if (job.content.photo) {
    try { body = await photoPayload(service, job); }
    catch { return { state: 'failed' }; }
  } else body = JSON.stringify({ recipient: { id: job.psid }, messaging_type: 'RESPONSE', message });
  try {
    const response = meta.relay
      ? await relayRequest(meta, 'send', fetcher, {method: 'POST', body})
      : await fetcher(`https://graph.facebook.com/${meta.version}/${meta.pageId}/messages`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + meta.pageToken, ...(typeof body === 'string' && { 'Content-Type': 'application/json' }) }, body,
      });
    const data = await response.json().catch(() => null);
    if (response.ok && validId(data?.message_id)) return { state: 'sent', external: data.message_id };
    if (response.status === 429 || [4, 17, 32, 613].includes(data?.error?.code)) {
      return { state: 'retry', retry: retrySeconds(response.headers.get('retry-after')) };
    }
    if ([10, 200].includes(data?.error?.code) || data?.error?.error_subcode === 2018278) return { state: 'restricted' };
    return { state: response.ok || response.status >= 500 ? 'uncertain' : 'failed' };
  } catch {
    // A timeout cannot tell us whether Meta accepted the message.
    return { state: 'uncertain' };
  }
}

export async function drainMessenger(meta, origin, service, fetcher = fetch) {
  const messages = await rpc(service, 'claim', { p_page: meta.pageId });
  await Promise.all(messages.map(async (job) => {
    const result = await deliver(meta, origin, job, fetcher, service);
    await rpc(service, 'finish', { p_page: meta.pageId, p_id: job.id, p_state: result.state,
      p_external: result.external ?? null, p_retry_seconds: result.retry ?? 0 });
    console.info('CropWatch chat destination=messenger result=' + result.state);
  }));
  return messages.length;
}

export function runMessengerDelivery(meta, origin, service, notify) {
  if (!meta || !service) return () => {};
  let busy = false;
  let checkAfter = 0;
  let relayReady = false;
  let again = false;
  let stopped = false;
  async function wake() {
    if (stopped) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      if (meta.relay) {
        if (Date.now() >= checkAfter) {
          const check = await relayJson(meta, 'status?check=page', fetch);
          const ready = check.pageTokenMatches === true && check.pageId === meta.pageId;
          if (ready && !relayReady) console.info('Meta confirmed the CropWatch Page token.');
          relayReady = ready;
          checkAfter = Date.now() + (ready ? 240_000 : 30_000);
        }
        if (!relayReady) return;
        try {
          if (await receiveMessengerRelay(meta, service, fetch, notify) === 8) again = true;
        } catch {
          // Keep the batch unacknowledged for retry. Independent, authorized
          // outbound jobs must still drain when an inbound event fails.
          console.error('CropWatch chat relay=receive-failed');
        }
      }
      // Claims serialize per recipient. Drain adjacent replies and photo captions in order.
      for (let n = 0; n < 8; n++) {
        if (!await drainMessenger(meta, origin, service)) break;
        notify?.();
      }
    } catch (error) {
      console.error('CropWatch Messenger delivery pass failed', error.name);
    } finally {
      busy = false;
      if (again) { again = false; void wake(); }
    }
  }
  const timer = setInterval(wake, 10_000);
  timer.unref();
  void wake();
  return Object.assign(() => { stopped = true; clearInterval(timer); }, { wake });
}
