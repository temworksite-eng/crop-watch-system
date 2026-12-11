import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { drainMessenger } from '../src/messenger.js';
import { createClients } from '../src/supabase.js';

const port = Number(process.env.CROPWATCH_STAGING_APP_PORT || 3171);
if (![3000, 3171].includes(port)) throw new Error('Select a staging app port of 3000 or 3171.');
const localOrigin = 'http://127.0.0.1:' + port;
const worker = 'https://cropwatch-messenger-staging.cropwatch-caraga-tem.workers.dev';
const relayToken = process.env.CROPWATCH_STAGING_RELAY_TOKEN;
const localDatabase = process.env.SUPABASE_URL;
const preview = process.env.CROPWATCH_STAGING_APP_ORIGIN;
if (!/^[a-f0-9]{64}$/.test(relayToken ?? '')) throw new Error('Missing staging relay token.');
if (!/^http:\/\/(127\.0\.0\.1|localhost):55421$/.test(localDatabase ?? '')) {
  throw new Error('The Messenger staging app requires the dedicated local Supabase database.');
}
const previewPattern = new RegExp('^https://[a-f0-9]+--' + port + '--preview\\.chatgpt\\.site$');
if (preview && !previewPattern.test(preview)) {
  throw new Error('Set the verified owner-only staging preview origin.');
}

async function relay(path, options = {}) {
  return fetch(worker + '/internal/messenger/' + path, {
    ...options, signal: AbortSignal.timeout(9500), redirect: 'error',
    headers: { Authorization: 'Bearer ' + relayToken, ...(options.body && { 'Content-Type': 'application/json' }) },
  });
}

async function successful(path, options) {
  const response = await relay(path, options);
  if (!response.ok) throw new Error('Staging relay ' + path.split('?')[0] + ' returned HTTP ' + response.status);
  return response.json();
}

const status = await successful('status');
const localSecret = randomBytes(32).toString('hex');
const config = readConfig({
  APP_ORIGIN: localOrigin, PORT: String(port), SUPABASE_URL: localDatabase,
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  CROPWATCH_MESSENGER_DEMO: '1', CROPWATCH_META_PAGE_ID: status.pageId,
  CROPWATCH_META_GRAPH_VERSION: 'v27.0', CROPWATCH_META_APP_SECRET: localSecret,
  CROPWATCH_META_VERIFY_TOKEN: localSecret, CROPWATCH_META_PAGE_TOKEN: localSecret,
});
config.origin = preview || localOrigin;
config.secure = Boolean(preview);
const { service } = createClients(config);
const app = createApp(config);
const server = app.listen(config.port, '0.0.0.0');
await once(server, 'listening');
console.info('CropWatch staging app is listening on port ' + config.port + '.');

async function graphThroughStaging(_url, request) {
  const payload = JSON.parse(request.body);
  if (!preview) {
    const lines = payload.message.text.split('\n');
    const destination = lines.at(-1);
    if (destination?.startsWith(localOrigin + '/')) {
      lines.pop();
      payload.message.text = destination.startsWith(localOrigin + '/messenger/link#')
        ? 'CropWatch demo: your message reached the staging bot. Account linking will be available through the private preview.'
        : lines.join('\n');
    }
  }
  return relay('send', { method: 'POST', body: JSON.stringify(payload) });
}

const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
process.once('SIGINT', () => stop.abort());
let canSend = false;
let nextTokenCheck = 0;
try {
  while (!stop.signal.aborted) {
    let delay = 30_000;
    try {
      if (Date.now() >= nextTokenCheck) {
        const page = await successful('status?check=page');
        const ready = page.pageTokenMatches === true && page.pageId === status.pageId;
        if (ready && !canSend) console.info('Meta confirmed the staging Page token.');
        canSend = ready;
        nextTokenCheck = Date.now() + (ready ? 240_000 : 30_000);
      }
      if (canSend) {
        const { events } = await successful('events');
        for (const event of events) {
          const signature = createHmac('sha256', localSecret).update(event.body).digest('hex');
          const response = await fetch(localOrigin + '/webhooks/messenger', {
            method: 'POST', body: event.body, signal: AbortSignal.timeout(20_000),
            headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + signature },
          });
          if (!response.ok) throw new Error('Local staging webhook returned HTTP ' + response.status);
          await successful('ack?id=' + event.id, {method: 'POST'});
        }
        await drainMessenger(config.messengerDemo, config.origin, service, graphThroughStaging);
        if (events.length) {
          console.info('Staging app processed ' + events.length + ' webhook batch(es).');
          delay = 5000;
        }
      }
    } catch (error) {
      console.warn('Staging relay pass failed:', error.name, error.message);
      delay = 30_000;
    }
    await setTimeout(delay, null, {signal: stop.signal}).catch(error => {
      if (error.name !== 'AbortError') throw error;
    });
  }
} finally {
  server.close();
}
