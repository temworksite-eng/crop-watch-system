import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachmentName, isMediaType, uploadOrExisting } from '../src/media-helpers.js';

const bytes = Buffer.from('fixture');
const path = 'private/report/attachment';

function storage(upload, lookup) {
  const calls = [];
  return { calls, bucket: {
    async upload(...args) { calls.push(['upload', ...args]); return upload; },
    async info(...args) { calls.push(['info', ...args]); return lookup; },
  } };
}

test('accepted attachment formats remain identical for standard and resumable uploads', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']) assert.equal(isMediaType(type), true);
  for (const type of [undefined, null, '', 'image/gif', 'application/pdf', 'IMAGE/PNG', 'image/png; charset=utf-8']) assert.equal(isMediaType(type), false);
});

test('attachment names keep their original fallback, sanitization and length limit', () => {
  for (const value of [undefined, null, '', '\0\n\x7f', 42]) assert.equal(attachmentName(value), 'Attachment');
  assert.equal(attachmentName('  Report\r\n photo.png  '), '  Report photo.png  ');
  assert.equal(attachmentName('a'.repeat(121)), 'a'.repeat(120));
  assert.equal(attachmentName('Palay - Ampayon.webp'), 'Palay - Ampayon.webp');
});

test('successful private uploads never overwrite or perform an unnecessary lookup', async () => {
  for (const type of ['image/webp', 'video/mp4', 'application/octet-stream']) {
    const { bucket, calls } = storage({ data: { path }, error: null });
    assert.equal(await uploadOrExisting(bucket, path, bytes, type), true);
    assert.deepEqual(calls, [['upload', path, bytes, { contentType: type, upsert: false }]]);
  }
});

test('a failed write can succeed only when the existing object is confirmed', async () => {
  for (const [lookup, expected] of [[{ data: { path }, error: null }, true], [{ data: null }, false],
    [{ data: { path }, error: { status: 503 } }, false], [{ error: { status: 403 } }, false]]) {
    const { bucket, calls } = storage({ error: new Error('Lost response') }, lookup);
    assert.equal(await uploadOrExisting(bucket, path, bytes, 'image/webp'), expected);
    assert.deepEqual(calls, [['upload', path, bytes, { contentType: 'image/webp', upsert: false }], ['info', path]]);
  }
});

test('unexpected storage exceptions still propagate', async () => {
  const failure = new Error('Transport failure');
  await assert.rejects(uploadOrExisting({ upload: async () => { throw failure; }, info: () => assert.fail('No lookup') }, path, bytes, 'image/webp'), error => error === failure);
  await assert.rejects(uploadOrExisting({ upload: async () => ({ error: true }), info: async () => { throw failure; } }, path, bytes, 'image/webp'), error => error === failure);
});
