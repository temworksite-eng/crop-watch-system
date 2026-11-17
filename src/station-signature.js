import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isUuid } from './validation.js';

export const credentialHash = value => createHash('sha256').update(value).digest('hex');

export function gatewaySignature(keyHash, id, time, nonce, bytes) {
  const message = ['cw.station.v1', id, time, nonce, credentialHash(bytes)].join('\n');
  return createHmac('sha256', Buffer.from(keyHash, 'hex')).update(message).digest('hex');
}

export function signedHeaders(req, now = Date.now()) {
  const id = req.params.id;
  const time = req.get('x-cw-timestamp');
  const nonce = req.get('x-cw-nonce');
  const signature = req.get('x-cw-signature');
  if (!isUuid(id) || id !== id.toLowerCase() || !/^\d{10}$/.test(time ?? '')
    || !isUuid(nonce) || nonce !== nonce.toLowerCase() || !/^[a-f0-9]{64}$/.test(signature ?? '')
    || !Buffer.isBuffer(req.gatewayBytes) || Math.abs(Number(time) * 1000 - now) > 300_000) return null;
  return { id, time, nonce, signature };
}

export function matchesGatewaySignature(key, signed, bytes) {
  if (!/^[a-f0-9]{64}$/.test(key ?? '')) return false;
  const expected = gatewaySignature(key, signed.id, signed.time, signed.nonce, bytes);
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signed.signature, 'hex'));
}
