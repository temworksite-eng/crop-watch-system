import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import { runReportQueue } from '../mobile/src/reportQueue.js';

const source = await readFile(new URL('../mobile/src/device.ts', import.meta.url), 'utf8');
const deviceCode = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''));
const key = bytes => ({ bytes, encoded: async () => bytes.toString('hex') });

function openDevice(root) {
  const db = new DatabaseSync(join(root, 'drafts.sqlite'));
  class Directory {
    constructor(parent, name) { this.uri = join(parent.uri ?? parent, name); }
    get exists() { return existsSync(this.uri); }
    create() { mkdirSync(this.uri, { recursive: true }); }
    delete() { rmSync(this.uri, { recursive: true }); }
  }
  class File {
    constructor(parent, name) { this.uri = name ? join(parent.uri ?? parent, name) : parent; }
    get parentDirectory() { return dirname(this.uri); }
    get exists() { return existsSync(this.uri); }
    create() { writeFileSync(this.uri, '', { flag: 'wx' }); }
    delete() { rmSync(this.uri); }
    bytes() { return readFile(this.uri); }
    write(bytes) { return writeFile(this.uri, bytes); }
    async move(destination) { await rename(this.uri, destination.uri); this.uri = destination.uri; }
  }
  const secretFile = name => join(root, 'secure-store', name);
  return {
    close: () => db.close(),
    ...vm.runInNewContext(deviceCode + '\n({ holdFile, storeDraft, loadDrafts, withPlainFile, eraseFile })', {
      TextEncoder, TextDecoder, URL, randomUUID, File, Directory,
      Paths: { document: join(root, 'documents'), cache: join(root, 'cache'), availableDiskSpace: 10 ** 8 },
      Constants: { expoConfig: { extra: { apiOrigin: 'https://cropwatch.example' } } },
      SecureStore: {
        getItemAsync: async name => existsSync(secretFile(name)) ? await readFile(secretFile(name), 'utf8') : null,
        setItemAsync: (name, value) => writeFile(secretFile(name), value, { mode: 0o600 }),
      },
      openDatabaseAsync: async () => ({
        execAsync: async sql => db.exec(sql),
        runAsync: async (sql, args) => db.prepare(sql).run(...args),
        getAllAsync: async (sql, args) => db.prepare(sql).all(...args),
      }),
      AESEncryptionKey: { import: value => key(Buffer.from(value, 'hex')), generate: async () => key(randomBytes(32)) },
      AESSealedData: { fromCombined: bytes => Buffer.from(bytes) },
      aesEncryptAsync: async (bytes, secret, { additionalData }) => {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', secret.bytes, iv);
        cipher.setAAD(additionalData);
        const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
        return { combined: () => Buffer.concat([iv, cipher.getAuthTag(), ciphertext]) };
      },
      aesDecryptAsync: async (bytes, secret, { additionalData }) => {
        const cipher = createDecipheriv('aes-256-gcm', secret.bytes, bytes.subarray(0, 12));
        cipher.setAAD(additionalData);
        cipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
      },
    }),
  };
}

test('disk-backed encrypted draft keeps its offline photo through reopening and a lost receipt', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cropwatch-draft-'));
  let device;
  t.after(() => {
    device?.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  mkdirSync(join(root, 'secure-store'));
  const photo = Buffer.from('fictional-photo-content');
  const original = join(root, 'original.jpg');
  await writeFile(original, photo);
  const owner = randomUUID();
  const id = randomUUID();
  device = openDevice(root);
  const item = await device.holdFile(owner, { uri: original, name: 'leaf.jpg', type: 'image/jpeg', size: photo.length });
  await device.storeDraft(owner, { id, version: 0, fields: { crop: 'Rice' }, files: [item], status: 'waiting',
    pending: true, savedAt: new Date().toISOString() });
  rmSync(original);
  device.close();
  device = undefined;

  device = openDevice(root);
  assert.equal((await device.loadDrafts(randomUUID())).length, 0);
  const [draft] = await device.loadDrafts(owner);
  assert.equal(draft.files[0].id, item.id);
  assert.equal(draft.files[0].error, undefined);
  const staged = new Map();
  const cases = new Map();
  const mediaId = randomUUID();
  const effects = {
    persist: current => device.storeDraft(owner, current),
    receipt: async submission => cases.get(submission)?.receipt,
    saveRevision: async current => current.version + 1,
    readyFiles: async () => new Set(staged.keys()),
    upload: async (_, attachment) => device.withPlainFile(owner, attachment, async file => {
      staged.set(mediaId, await file.bytes());
      return mediaId;
    }),
    async send(current) {
      assert.equal(current.files[0].stageId, mediaId);
      if (cases.has(current.id)) return cases.get(current.id).receipt;
      cases.set(current.id, { attachments: [mediaId], receipt: { id: randomUUID(), reference_number: 'CW-TEST' } });
      throw new Error('Response lost after commit');
    },
    online: async () => true,
    announceSubmit() {},
    signal: new AbortController().signal,
  };
  await runReportQueue(draft, effects);
  assert.equal((await device.loadDrafts(owner))[0].status, 'failed');
  device.close();
  device = undefined;

  device = openDevice(root);
  await runReportQueue((await device.loadDrafts(owner))[0], effects);
  const [submitted] = await device.loadDrafts(owner);
  assert.equal(submitted.status, 'submitted');
  assert.equal(submitted.receipt.reference_number, 'CW-TEST');
  assert.equal(cases.size, 1);
  assert.deepEqual(staged.get(cases.get(id).attachments[0]), photo);
});
