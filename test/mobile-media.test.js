import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

// Exercise the actual encryption/move lifecycle with a deferred native move.
function setup(fail = false, aliasAfterMove = false) {
  const source = readFileSync(new URL('../mobile/src/device.ts', import.meta.url), 'utf8');
  const start = source.indexOf('async function protectFile(');
  const end = source.indexOf('\nconst missingAttachment', start);
  const bytes = new Uint8Array([1, 2, 3]);
  const files = new Map();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  class File {
    constructor(parentDirectory, name) { this.parentDirectory = parentDirectory; this.uri = parentDirectory + '/' + name; }
    get exists() { return files.has(this.uri.replace('/./','/')); }
    get size() { return files.get(this.uri)?.length || 0; }
    create() { files.set(this.uri, new Uint8Array()); }
    async write(value) {
      await new Promise(resolve => setImmediate(resolve));
      files.set(this.uri, value);
    }
    delete() { files.delete(this.uri.replace('/./','/')); }
    async move(destination) {
      assert.deepEqual(files.get(this.uri), bytes, 'encrypted write must finish before moving');
      await gate;
      if (fail) throw new Error('Native move failed');
      assert.ok(this.exists, 'encrypted source must survive until the native move finishes');
      files.set(destination.uri, files.get(this.uri));
      files.delete(this.uri);
      this.uri = aliasAfterMove ? destination.uri.replace('/','/./') : destination.uri;
    }
  }
  const context = { File, randomUUID: () => 'pending', seal: async () => bytes };
  const protect = vm.runInNewContext(stripTypeScriptTypes(source.slice(start, end)) + '\nprotectFile', context);
  return { protect, files, release, destination: new File('documents', 'photo.bin'), bytes };
}

test('saved photo survives a deferred native move and remains available after cleanup', async () => {
  const { protect, files, release, destination, bytes } = setup();
  let completed = false;
  const saving = protect('owner', 'photo', bytes, destination).then(() => { completed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completed, false, 'saving must wait for durable media');
  assert.ok(files.has('documents/pending.tmp'));
  release();
  await saving;
  assert.deepEqual(files.get(destination.uri), bytes);
  assert.equal(files.has('documents/pending.tmp'), false);
});

test('failed native move rejects the save and cleans its temporary encrypted file', async () => {
  const { protect, files, release, destination, bytes } = setup(true);
  const saving = protect('owner', 'photo', bytes, destination);
  const rejected = assert.rejects(saving, /Native move failed/);
  release();
  await rejected;
  assert.equal(files.size, 0);
});

test('a native handle retargeted to an equivalent URI cannot erase the completed photo', async () => {
  const {protect,files,release,destination,bytes}=setup(false,true);
  const saved=protect('owner','photo',bytes,destination);
  release();
  await saved;
  assert.deepEqual(files.get(destination.uri),bytes);
});

test('resumable media reuses a verified completed file or acknowledged parts when the device copy is unavailable', async () => {
  const source = readFileSync(new URL('../mobile/src/resumable.ts',import.meta.url),'utf8');
  const code = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''));
  const partBytes = 1024 ** 2, file = { id:'file',size:partBytes+1,type:'image/jpeg',name:'leaf.jpg' };
  let staged = 'private-id', ready = true, outage = false, finishes = 0;
  const api = async (_owner,path) => {
    if (path === '/media/resume/file') return {chunk_bytes:partBytes,next_part:2,media_id:staged};
    if (path === '/media/stage?scope=draft') {
      if (outage) throw new Error('Storage temporarily unavailable');
      return {items:[{id:staged,ready}]};
    }
    assert.equal(path,'/media/resume/file/finish'); finishes++;
    return {media_id:'finished-id'};
  };
  const resume = vm.runInNewContext(code+'\nresumeLargeAttachment', {
    api,withPlainFile:()=>assert.fail('Only incomplete uploads need original bytes'),
  });
  assert.equal(await resume('owner','draft',file),'private-id');
  ready=false;
  assert.equal(await resume('owner','draft',file),undefined);
  outage=true;
  await assert.rejects(resume('owner','draft',file),/temporarily unavailable/);
  staged=undefined;
  assert.equal(await resume('owner','draft',file),'finished-id');
  assert.equal(finishes,1);
});

test('upload receives a complete decrypted file before scratch cleanup', async () => {
  const source = readFileSync(new URL('../mobile/src/device.ts', import.meta.url), 'utf8');
  const start = source.indexOf('export async function withPlainFile');
  const end = source.indexOf('\nexport function clearUploadScratch', start);
  const bytes = new Uint8Array([4, 5, 6]);
  let plain;
  let removed = false;
  class Directory {
    create() {}
    get exists() { return true; }
    delete() { removed = true; }
  }
  class File {
    create() {}
    async write(value) {
      await new Promise(resolve => setImmediate(resolve));
      plain = value;
    }
  }
  const context = { File, Directory, randomUUID: () => 'scratch', tempDir: 'cache',
    Paths: { availableDiskSpace: 10 ** 8 }, encryptedMedia: () => ({ exists: true, bytes: async () => bytes }),
    open: async (_owner, _id, content) => content };
  const withPlain = vm.runInNewContext(stripTypeScriptTypes(source.slice(start, end).replace('export ', '')) + '\nwithPlainFile', context);
  const result = await withPlain('owner', { id: 'photo', name: 'photo.jpg', size: 3, local: true }, async () => {
    assert.deepEqual(plain, bytes, 'upload must see the full decrypted photo');
    assert.equal(removed, false, 'scratch must survive the upload');
    return 'uploaded';
  });
  assert.equal(result, 'uploaded');
  assert.equal(removed, true);
});
