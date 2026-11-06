import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { encodePhoto, storePhoto } from '../src/photos.js';
import { validateReport } from '../src/validation.js';

test('Express shell, protected URLs and origin checks', async (t) => {
  const config = readConfig({});
  const server = createApp(config).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/', '/sign-in', '/register', '/assets/styles.css', '/healthz']) {
    assert.equal((await fetch(base + path)).status, 200);
  }
  assert.equal((await fetch(base + '/workspace.html')).status, 404);
  assert.equal((await fetch(base + '/api/incidents')).status, 401);
  const response = await fetch(base + '/farmer/report', { redirect: 'manual' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/sign-in?reason=session&next=report');
  const post = (origin) => fetch(base + '/api/auth/sign-in', { method: 'POST', headers: { origin } });
  assert.equal((await post('https://other.example')).status, 403);
  assert.equal((await post(config.origin)).status, 503);
});

test('Photo validation decodes and re-encodes genuine images', async () => {
  const png = await sharp({ create: { width: 40, height: 25, channels: 3, background: '#345e2e' } }).png().toBuffer();
  const output = await encodePhoto({ buffer: png, size: png.length, mimetype: 'image/png' });
  assert.equal((await sharp(output.bytes).metadata()).format, 'webp');
  assert.match(output.hash, /^[a-f0-9]{64}$/);
  await assert.rejects(encodePhoto({ buffer: png, size: png.length, mimetype: 'image/jpeg' }), { status: 422 });
  await assert.rejects(encodePhoto({ buffer: Buffer.from('<script>test</script>'), size: 21, mimetype: 'image/png' }), { status: 422 });
  await assert.rejects(encodePhoto({ buffer: png, size: 5 * 1024 * 1024 + 1, mimetype: 'image/png' }), { status: 413 });
});

test('Failed storage write surfaces an error and a confirmed duplicate can be retried', async () => {
  let saved = false;
  const bucket = {
    upload: async () => ({ error: new Error('Connection failed') }),
    info: async () => ({ data: saved ? { id: 'stored-object' } : null, error: null }),
  };
  await assert.rejects(storePhoto(bucket, 'report.webp', Buffer.from('test')), { status: 503 });
  saved = true;
  await storePhoto(bucket, 'report.webp', Buffer.from('test'));
});

test('The reporting form validates real dates and required fields', () => {
  const input = { submission_key: '36ca9221-a15e-4526-8dd5-aa64417b8662', barangay_id: '1', crop: 'Rice',
    observed_on: '2025-02-28', suspected_type: 'Not sure', description: 'Observed some marks on the sample leaves.' };
  assert.equal(validateReport(input).barangay_id, 1);
  assert.throws(() => validateReport({ ...input, observed_on: '2025-02-30' }), { status: 422 });
  assert.throws(() => validateReport({ ...input, crop: ' ' }), { status: 422 });
});
