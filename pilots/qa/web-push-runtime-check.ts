// No real recipients or provider requests. Run with the worker's deno.json.
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import webPush from 'web-push';
import { browserPushConfig, processWebPush, pushSubscription } from '../../src/web-push.js';

const vapid = { ...webPush.generateVAPIDKeys(), subject: 'mailto:qa@example.test' };
const subscription = {
  endpoint: 'https://wns2-test.notify.windows.com/w/?token=fictional',
  keys: { p256dh: webPush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
};
if (!pushSubscription(subscription)) throw Error('The runtime rejected a valid P-256 subscription');
const invalid = Buffer.alloc(65); invalid[0] = 4;
if (pushSubscription({ ...subscription, keys: { ...subscription.keys, p256dh: invalid.toString('base64url') } })) {
  throw Error('The runtime accepted an off-curve point');
}
if (!browserPushConfig({ CROPWATCH_WEB_PUSH_ENABLED: '1', CROPWATCH_WEB_PUSH_PUBLIC_KEY: vapid.publicKey,
  CROPWATCH_WEB_PUSH_PRIVATE_KEY: vapid.privateKey, CROPWATCH_WEB_PUSH_SUBJECT: vapid.subject })) {
  throw Error('The runtime rejected a valid VAPID configuration');
}
for (const secret of [Buffer.alloc(32), Buffer.alloc(32,255)]) {
  if (browserPushConfig({ CROPWATCH_WEB_PUSH_ENABLED: '1', CROPWATCH_WEB_PUSH_PUBLIC_KEY: vapid.publicKey,
    CROPWATCH_WEB_PUSH_PRIVATE_KEY: secret.toString('base64url'), CROPWATCH_WEB_PUSH_SUBJECT: vapid.subject })) {
    throw Error('The runtime accepted an invalid private scalar');
  }
}
const request = webPush.generateRequestDetails(subscription, 'generic update', { vapidDetails: vapid });
if (request.method !== 'POST' || request.endpoint !== subscription.endpoint || !request.body?.length) {
  throw Error('The runtime failed to encrypt a provider request');
}
const operations: string[] = [];
const db = { rpc(name: string, args: Record<string, unknown>) {
  operations.push(name);
  return { abortSignal: async () => {
    if (name === 'cw_web_push_preview_claim') return { data: [{ notification_id: '00000000-0000-4000-8000-000000000001',
      subscription_id: 'fixture', lease: 'fixture', attempts: 1, locale: 'en', endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh, auth_key: subscription.keys.auth, preview_type: 'case_action:resolve' }] };
    if (name === 'cw_web_push_finish' && args.p_outcome !== 'accepted') throw Error('Valid subscription was not accepted');
    return { data: true };
  } };
} };
const totals = await processWebPush(db, vapid, { send: async (_subscription, body) => {
  if (JSON.parse(body).preview !== 'Case resolved') throw Error('The runtime did not send the expected preview');
} });
if (totals.accepted !== 1 || operations.join(',') !== 'cw_web_push_preview_claim,cw_web_push_current,cw_web_push_finish') {
  throw Error('The runtime failed the queue lifecycle');
}
console.log('Deno runtime passed P-256 validation, invalid-point rejection, VAPID configuration, encryption and queue lifecycle. No external delivery was sent.');
