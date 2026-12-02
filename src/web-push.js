import { Buffer } from 'node:buffer';
import { createECDH, timingSafeEqual } from 'node:crypto';
import webPush from 'web-push';
import { mutationData } from './errors.js';
import { pushPreview } from './push-preview.js';

const providers = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']);
// NIST P-256 field/curve constants. Public-point validation only; transport
// encryption and signatures remain in web-push and the runtime crypto library.
const p256Prime = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const p256B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const p256Order = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
function curvePoint(point) {
  if (!point || point.length !== 65 || point[0] !== 4) return false;
  const x = BigInt('0x' + point.subarray(1, 33).toString('hex'));
  const y = BigInt('0x' + point.subarray(33).toString('hex'));
  if (x >= p256Prime || y >= p256Prime) return false;
  const rhs = ((x * x % p256Prime * x - 3n * x + p256B) % p256Prime + p256Prime) % p256Prime;
  return y * y % p256Prime === rhs;
}
const compactKey = (value, length) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const raw = Buffer.from(value, 'base64url');
  return raw.length === length && raw.toString('base64url') === value ? raw : null;
};

export function pushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 1800 || /[\x00-\x20\x7f]/.test(value)) return null;
  try {
    const address = new URL(value);
    const windows = /^[a-z0-9-]+\.notify\.windows\.com$/.test(address.hostname);
    const validPath = windows
      ? address.pathname === '/w/' && Boolean(address.searchParams.get('token'))
      : address.pathname.length >= 8;
    if (address.protocol !== 'https:' || !(providers.has(address.hostname) || windows) || address.port
      || address.hash || address.username || address.password || !validPath) return null;
    return address.href;
  } catch { return null; }
}

export function pushSubscription(input) {
  const endpoint = pushEndpoint(input?.endpoint);
  const p256dh = input?.keys?.p256dh, auth = input?.keys?.auth;
  const point = compactKey(p256dh, 65);
  // Older Deno runtimes leave ECDH.convertKey unimplemented, and can panic
  // on invalid points passed to computeSecret. Check the public curve equation.
  if (!endpoint || !curvePoint(point) || !compactKey(auth, 16)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

export function browserPushConfig(env) {
  if (env.CROPWATCH_WEB_PUSH_ENABLED !== '1') return null;
  const publicKey = env.CROPWATCH_WEB_PUSH_PUBLIC_KEY?.trim(), privateKey = env.CROPWATCH_WEB_PUSH_PRIVATE_KEY?.trim();
  const subject = env.CROPWATCH_WEB_PUSH_SUBJECT?.trim();
  const point = compactKey(publicKey, 65), secret = compactKey(privateKey, 32);
  const target = URL.canParse(subject ?? '') ? new URL(subject) : null;
  const validSubject = target && (target.protocol === 'mailto:' && target.pathname.includes('@') ||
    target.protocol === 'https:' && target.hostname !== 'localhost' && !target.username && !target.password);
  if (!point || !secret || !validSubject) return null;
  const scalar = BigInt('0x' + secret.toString('hex'));
  if (scalar === 0n || scalar >= p256Order) return null;
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(secret);
    if (!timingSafeEqual(ecdh.getPublicKey(), point)) return null;
  } catch { return null; }
  return { publicKey, privateKey, subject };
}

const withDeadline = (db, name, args) => db.rpc(name, args).abortSignal(AbortSignal.timeout(12_000)).then(mutationData);
const fallbackCopy = new Map(Object.entries({
  en: 'Open your inbox to view a new update.',
  fil: 'Buksan ang inbox para makita ang bagong abiso.',
  ceb: 'Ablihi ang inbox aron makita ang bag-ong pahibalo.',
}));

export async function processWebPush(db, vapidDetails, { send = webPush.sendNotification.bind(webPush), limit = 12 } = {}) {
  const rows = await withDeadline(db, 'cw_web_push_preview_claim', { p_limit: limit });
  const totals = { accepted: 0, unregistered: 0, retry: 0, failed: 0, deferred: 0 };
  await Promise.all(rows.map(async row => {
    const keys = { p_notice: row.notification_id, p_subscription: row.subscription_id, p_lease: row.lease };
    let outcome = 'deferred';
    if (await withDeadline(db, 'cw_web_push_current', keys)) {
      const sub = pushSubscription({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_key } });
      if (!sub) {
        // Local/runtime validation failure is not provider expiration.
        // Keep the registration so a runtime repair can recover queued work.
        console.warn('CropWatch browser subscription validation failed; delivery will retry.');
        outcome = 'retry';
      }
      else {
        try {
          const payload = {
            notificationId: row.notification_id,
            message: fallbackCopy.get(row.locale) ?? fallbackCopy.get('en'),
            preview: pushPreview(row.preview_type, row.locale),
          };
          await send(sub, JSON.stringify(payload), {
            vapidDetails, timeout: 9_000, TTL: 3600, urgency: 'normal', topic: row.notification_id.replaceAll('-', ''),
          });
          outcome = 'accepted';
        } catch (error) {
          const code = error.statusCode;
          if (code === 404 || code === 410) {
            // Never log the endpoint path/token, subscription keys or payload.
            console.warn('CropWatch browser push provider expired a registration.', code, new URL(sub.endpoint).hostname);
          }
          outcome = code === 404 || code === 410 ? 'unregistered'
            : !code || code === 429 || code >= 500 ? 'retry' : 'failed';
        }
      }
    }
    const delay = Math.min(3600, 60 * 2 ** Math.min(row.attempts, 6)) + Math.floor(Math.random() * 20);
    await withDeadline(db, 'cw_web_push_finish', { ...keys, p_outcome: outcome, p_delay: delay });
    totals[outcome]++;
  }));
  return totals;
}
