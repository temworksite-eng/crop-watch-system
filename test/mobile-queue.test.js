import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runReportQueue } from '../mobile/src/reportQueue.js';

const seed = {
  id: 'persistent-submission-id', version: 0, fields: { crop: 'Rice' },
  files: ['photo.jpg','video.mp4'].map(name => ({ id: name, name, size: 100, type: 'test', local: true })),
  status: 'waiting', pending: true, savedAt: '2026-11-14T00:00:00Z',
};
const confirmed = { id: 'existing-case', reference_number: 'CW-FICTIONAL', created_at: '2026-11-14T00:00:00Z' };
const conflict = () => Object.assign(new Error('Version mismatch'), { status: 409 });
const lostConnection = () => Object.assign(new Error('Network interrupted'), { status: 0 });

test('a temporary upload conflict keeps the file and the old upload reference for the next retry', async () => {
  let saved, sent = 0;
  const current = { ...seed, files:[{ ...seed.files[0], stageId:'existing-id' }] };
  await runReportQueue(current, {
    persist:async value=>{saved=value;}, receipt:async()=>undefined, saveRevision:async draft=>draft.version+1,
    readyFiles:async()=>new Set(), upload:async()=>{throw conflict();}, send:async()=>{sent++;return confirmed;},
    online:async()=>true, announceSubmit(){}, signal:new AbortController().signal,
  });
  assert.equal(saved.status,'failed');
  assert.equal(saved.files[0].stageId,'existing-id');
  assert.equal(saved.files[0].local,true);
  assert.equal(sent,0);
});

test('offline queue retains both files, skips a completed photo and recovers a lost submission response', async () => {
  let stored, online = false, report, failure = true, attempts = 0;
  const uploaded = [];
  const ready = new Set();
  const history = [];
  const effects = {
    persist: async draft => { stored = structuredClone(draft); history.push(stored); },
    receipt: async () => report,
    saveRevision: async draft => draft.version + 1,
    readyFiles: async () => ready,
    upload: async (key, file) => {
      assert.equal(key, seed.id);
      uploaded.push(file.id);
      if (file.id === 'video.mp4' && failure) throw lostConnection();
      const id = 'server-' + file.id;
      ready.add(id);
      return id;
    },
    send: async draft => {
      assert.equal(draft.id, seed.id);
      assert.equal(draft.files.length, 2);
      if (++attempts === 1) {
        report = confirmed;
        throw lostConnection();
      }
      return confirmed;
    },
    online: async () => online,
    announceSubmit: () => {},
    signal: new AbortController().signal,
  };
  await runReportQueue(seed, effects);
  assert.equal(stored.status, 'waiting');
  assert.equal(stored.files[0].stageId, 'server-photo.jpg');
  assert.equal(stored.files[1].error, 'Network interrupted');
  assert.equal(stored.receipt, undefined);
  online = true; failure = false;
  await runReportQueue(stored, effects);
  assert.deepEqual(uploaded, ['photo.jpg', 'video.mp4', 'video.mp4']);
  assert.equal(stored.status, 'failed');
  assert.equal(stored.attempted, true);
  assert.equal(stored.receipt, undefined);
  await runReportQueue(stored, effects);
  assert.equal(stored.status, 'submitted');
  assert.deepEqual(stored.receipt, confirmed);
  assert.equal(stored.files.length, 0);
  assert.equal(attempts, 2);
  assert.ok(history.slice(0,-1).every(draft => draft.status !== 'submitted'));
});

test('the mobile queue preserves its copy when a different device has already submitted', async () => {
  let stored;
  const other = { ...seed, attempted: true };
  const effects = {
    persist: async draft => { stored = structuredClone(draft); },
    receipt: async () => confirmed,
    saveRevision: async () => { assert.fail('Should not save over an existing case'); },
    readyFiles: async () => { assert.fail('Should not upload before resolving the conflict'); },
    upload: async () => { assert.fail('Should not upload after submission'); },
    send: async () => { throw conflict(); },
    online: async () => true,
    announceSubmit: () => {},
    signal: new AbortController().signal,
  };
  await runReportQueue(other, effects);
  assert.equal(stored.status, 'conflict');
  assert.deepEqual(stored.fields, seed.fields);
  assert.deepEqual(stored.files, seed.files);
  assert.deepEqual(stored.receipt, confirmed);
});

test('legacy AI metadata is discarded while a confirmed report keeps its receipt', async () => {
  let stored;
  const analysis = { fileId:seed.files[1].id, modelVersion:'test-version', requestId:'fixed-request', state:'prepared' };
  await runReportQueue({ ...seed, analysis }, {
    persist: async draft => { stored = JSON.parse(JSON.stringify(draft)); },
    receipt: async () => undefined,
    saveRevision: async draft => draft.version + 1,
    readyFiles: async () => new Set(),
    upload: async (_, item) => 'saved-' + item.id,
    send: async () => confirmed,
    online: async () => true,
    announceSubmit: () => {},
    signal: new AbortController().signal,
  });
  assert.equal(stored.status,'submitted');
  assert.deepEqual(stored.files,[]);
  assert.equal(stored.analysis,undefined);
  assert.deepEqual(stored.receipt,confirmed);
  assert.deepEqual(stored.fields,seed.fields);
});

test('queue refuses a stale draft version before uploading and retains report fields', async () => {
  let stored;
  await runReportQueue(seed, {
    persist: async draft => { stored = structuredClone(draft); },
    receipt: async () => undefined,
    saveRevision: async () => { throw conflict(); },
    readyFiles: async () => { assert.fail('Stale draft must stop before checking files'); },
    upload: async () => { assert.fail('Stale draft must stop before upload'); },
    send: async () => { assert.fail('Stale draft must stop before submission'); },
    online: async () => true,
    announceSubmit: () => {},
    signal: new AbortController().signal,
  });
  assert.equal(stored.status, 'conflict');
  assert.deepEqual(stored.fields, seed.fields);
  assert.deepEqual(stored.files, seed.files);
  assert.equal(stored.receipt, undefined);
});
