import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import { runReportQueue, syncDraftMedia } from '../mobile/src/reportQueue.js';

const source = await readFile(new URL('../mobile/src/device.ts', import.meta.url), 'utf8');
const deviceCode = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''));
const key = bytes => ({ bytes, encoded: async () => bytes.toString('hex') });

function openDevice(root, upload) {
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
    get size() { return statSync(this.uri).size; }
    get exists() { return existsSync(this.uri); }
    create() { writeFileSync(this.uri, '', { flag: 'wx' }); }
    delete() { rmSync(this.uri); }
    bytes() { return readFile(this.uri); }
    write(bytes, options) { return writeFile(this.uri, bytes, options); }
    async move(destination) { await rename(this.uri, destination.uri); this.uri = destination.uri; }
    createUploadTask(_url, options) {
      return { uploadAsync: async () => upload(await this.bytes(), options.parameters.scope_key) };
    }
  }
  const secretFile = name => join(root, 'secure-store', name);
  return {
    close: () => db.close(),
    ...vm.runInNewContext(deviceCode + '\n({ storeCache, loadCache, clearSessionCache, authStorage, holdFile, storeDraft, loadDrafts, withPlainFile, withCameraPhoto, eraseFile, recoverAttachment })', {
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
        getFirstAsync: async (sql, args) => db.prepare(sql).get(...args),
        getAllAsync: async (sql, args) => db.prepare(sql).all(...args),
      }),
      AESEncryptionKey: { import: value => key(Buffer.from(value, 'hex')), generate: async () => key(randomBytes(32)) },
      AESSealedData: {
        fromCombined: bytes => ({ bytes: Buffer.from(bytes), combinedSize: bytes.length, ivSize: 12, tagSize: 16 }),
      },
      aesEncryptAsync: async (bytes, secret, { additionalData }) => {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', secret.bytes, iv);
        cipher.setAAD(additionalData);
        const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
        return { combined: () => Buffer.concat([iv, cipher.getAuthTag(), ciphertext]) };
      },
      aesDecryptAsync: async ({ bytes }, secret, { additionalData }) => {
        const cipher = createDecipheriv('aes-256-gcm', secret.bytes, bytes.subarray(0, 12));
        cipher.setAAD(additionalData);
        cipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final(), Buffer.alloc(16)]);
      },
    }),
  };
}

test('encrypted Android session can be read after restart when decryption returns unused bytes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cropwatch-auth-'));
  let device;
  t.after(() => {
    device?.close();
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, 'secure-store'));
  const session = { access_token: 'qa-access', refresh_token: 'qa-refresh', user: { name: 'Peña' } };
  device = openDevice(root);
  await device.authStorage.setItem('session', JSON.stringify(session));
  device.close();
  device = undefined;

  device = openDevice(root);
  assert.deepEqual(JSON.parse(await device.authStorage.getItem('session')), session);
});

test('FieldLens capture goes through encrypted storage and clears plaintext even if attachment saving fails', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cropwatch-fieldlens-'));
  mkdirSync(join(root, 'secure-store'));
  const device = openDevice(root);
  t.after(() => {
    device.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const bytes = Buffer.from('fixture camera bytes');
  const owner = randomUUID();
  let scratch, saved;
  await device.withCameraPhoto(bytes.toString('base64'), async file => {
    scratch = file.uri;
    saved = await device.holdFile(owner, { uri: scratch, name: 'crop.jpg', type: 'image/jpeg', size: bytes.length });
  });
  assert.equal(existsSync(scratch), false);
  assert.deepEqual(await device.withPlainFile(owner, saved, file => file.bytes()), bytes);
  await assert.rejects(device.withCameraPhoto(bytes.toString('base64'), async file => {
    scratch = file.uri;
    throw new Error('write failed');
  }), /write failed/);
  assert.equal(existsSync(scratch), false);
});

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

test('same-phone account sync recovers an older metadata-only draft, keeps the photo and permits a single submission from its private upload', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cropwatch-sync-'));
  let device;
  t.after(() => { device?.close(); rmSync(root, { recursive:true, force:true, maxRetries:5, retryDelay:100 }); });
  mkdirSync(join(root, 'secure-store'));
  const owner = randomUUID(), id = randomUUID(), stageId = randomUUID();
  const original = join(root, 'crop.jpg'), photo = Buffer.from('saved before upgrading');
  let uploadCount = 0, reportCount = 0, record, uploaded;
  const upload = (bytes, scope) => {
    assert.equal(scope, id);
    uploadCount++;
    uploaded = bytes;
    return { status:201, body:JSON.stringify({ media:{id:stageId} }) };
  };
  device = openDevice(root, upload);
  await writeFile(original, photo);
  const item = await device.holdFile(owner, { uri:original, name:'crop.jpg', type:'image/jpeg', size:photo.length });
  const fields = { crop:'Rice' };
  const base = { id, version:1, fields, status:'saved', pending:false, savedAt:new Date().toISOString() };
  await device.storeDraft(owner, { ...base, files:[{ ...item, local:false, error:'On another device' }] });
  rmSync(original);
  device.close(); device = undefined;
  device = openDevice(root, upload);
  const [opened] = await device.loadDrafts(owner);
  assert.equal(opened.files[0].local, true);
  assert.equal(opened.files[0].error, undefined);
  assert.equal(device.recoverAttachment(randomUUID(), item).local, false);

  class ApiError extends Error { constructor(status, message) { super(message); this.status=status; } }
  const api = async (actor,path,options) => {
    assert.equal(actor, owner);
    if (path === '/drafts/' + id) {
      const { version, snapshot } = options.body;
      record = { submission_key:id, updated_at:base.savedAt, version:version+1, snapshot };
      return { version: record.version };
    }
    if (path === '/media/stage?scope=' + id) return { items:uploaded ? [{ id:stageId, ready:true }] : [] };
    if (path === '/submissions/' + id) throw new ApiError(404,'No receipt');
    assert.equal(path,'/incidents');
    assert.equal(options.body.submission_key,id);
    assert.deepEqual(Array.from(options.body.media_ids),[stageId]);
    reportCount++;
    return { report:{ id:randomUUID(),reference_number:'CW-SYNC' } };
  };
  const syncSource = await readFile(new URL('../mobile/src/sync.ts', import.meta.url),'utf8');
  const code = stripTypeScriptTypes(syncSource.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm,''));
  const sync = vm.runInNewContext(code + '\n({ fromServer, syncAccountDraft, synchronizeReport })', {
    api, ApiError, runReportQueue, syncDraftMedia, recoverAttachment:device.recoverAttachment, withPlainFile:device.withPlainFile,
    apiUrl:x=>x, getAccess:async()=>({access_token:'fixture'}), UploadType:{ MULTIPART:'multipart' },
    resumeLargeAttachment:async()=>undefined, AbortController, setTimeout, clearTimeout,
  });
  const signal = new AbortController().signal;
  const manifest = { fields, files:[{ id:item.id,name:item.name,size:item.size,type:item.type }] };
  const restored = sync.fromServer(owner, { submission_key:id, updated_at:base.savedAt, version:1, snapshot:manifest });
  assert.equal(restored.files[0].local,true);
  await sync.syncAccountDraft(owner, restored, value=>device.storeDraft(owner,value), signal);
  assert.equal(reportCount,0);
  assert.equal(record.snapshot.files[0].stageId,stageId);
  assert.equal(uploadCount,1);
  assert.deepEqual(uploaded,photo);
  const [saved] = await device.loadDrafts(owner);
  assert.equal(saved.pending,false);
  assert.equal(saved.files[0].stageId,stageId);
  const interrupted = sync.fromServer(owner,{ ...record,snapshot:manifest },saved);
  assert.equal(interrupted.files[0].stageId,stageId);
  assert.equal(interrupted.pending,true);

  // Only the private upload is available to this copy. Submission must reuse its verified ID.
  device.eraseFile(owner, item);
  const remoteOnly = sync.fromServer(owner, record);
  assert.equal(remoteOnly.files[0].local,false);
  await sync.synchronizeReport(owner,remoteOnly,value=>device.storeDraft(owner,value),()=>{},signal);
  assert.equal(reportCount,1);
  assert.equal(uploadCount,1);
  assert.equal((await device.loadDrafts(owner))[0].receipt.reference_number,'CW-SYNC');
});

test('expired Android sessions preserve only the owner’s encrypted field drafts until reauthentication', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cropwatch-fields-'));
  mkdirSync(join(root, 'secure-store'));
  let device = openDevice(root);
  t.after(() => {
    device.close();
    rmSync(root, { recursive: true, force: true });
  });
  const key = 'investigation:' + randomUUID();
  const draft = { assignment: 'original', notes: 'QA rust', affected: '17', inspected: '95' };
  const ttl = 14 * 86400000;
  await device.storeCache('tech', key, draft);
  await device.storeCache('tech', 'farmer-reports', ['private']);
  await device.storeCache('other', 'farmer-reports', ['other']);
  await device.clearSessionCache('tech', 'expired');
  device.close();
  device = openDevice(root);
  assert.equal(await device.loadCache('other', key, ttl), undefined);
  assert.equal(await device.loadCache('tech', 'farmer-reports', ttl), undefined);
  assert.equal((await device.loadCache('other', 'farmer-reports', ttl)).data[0], 'other');
  assert.deepEqual({ ...(await device.loadCache('tech', key, ttl)).data }, draft);
  assert.equal(await device.loadCache('tech', key, -1), undefined);
  for (const reason of ['forbidden', 'sign-out']) {
    await device.storeCache('tech', key, draft);
    await device.clearSessionCache('tech', reason);
    assert.equal(await device.loadCache('tech', key, ttl), undefined);
  }
});

test('Android archive and trash keep offline photos and field notes owner-scoped through a restart', async t => {
  const root=mkdtempSync(join(tmpdir(),'cropwatch-folders-'));
  mkdirSync(join(root,'secure-store'));
  let device=openDevice(root);
  t.after(()=>{
    device.close();
    rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  const owner=randomUUID(), tech=randomUUID(), id=randomUUID(), key='investigation:'+randomUUID();
  const original=join(root,'original.jpg');
  const bytes=Buffer.from('fictional-photo');
  await writeFile(original,bytes);
  const item=await device.holdFile(owner,{uri:original,name:'sample.jpg',type:'image/jpeg',size:bytes.length});
  const draft={id,version:0,fields:{crop:'Maize'},files:[item],status:'saved',pending:true,savedAt:new Date().toISOString()};
  const field={assignment:'review',notes:'QA field note',affected:'12',inspected:'98'};
  for(const folder of ['archive','trash',undefined]) {
    await device.storeDraft(owner,{...draft,folder});
    await device.storeCache(tech,key,{...field,folder});
    await device.clearSessionCache(tech,'expired');
    device.close();
    device=openDevice(root);
    const [saved]=await device.loadDrafts(owner);
    assert.equal(saved.folder,folder);
    assert.equal(saved.status,'saved');
    assert.equal(saved.files[0].id,item.id);
    assert.equal(saved.files[0].error,undefined);
    assert.equal((await device.loadDrafts(tech)).length,0);
    assert.equal(await device.loadCache(owner,key,86400000),undefined);
    const log=(await device.loadCache(tech,key,86400000)).data;
    assert.equal(log.folder,folder);
    assert.equal(log.notes,field.notes);
    assert.equal(log.affected,'12');
  }
});
