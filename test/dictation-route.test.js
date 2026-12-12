import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { dictationRoutes } from '../src/routes/dictation.js';

test('automatic dictation supports all three roles without a language hint or client key disclosure', async t => {
  const app = express();
  const session = (req, res, next) => {
    const role = req.get('x-fixture-role');
    if (!role) return res.sendStatus(401);
    req.actor = { id: 'fixture-account', role };
    next();
  };
  app.use('/enabled', dictationRoutes('fixture-provider-key', session));
  app.use('/disabled', dictationRoutes(undefined, session));
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const fetchLocal = globalThis.fetch;
  const webm = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, { method, body, headers }) => {
    calls++;
    assert.equal(url, 'https://api.elevenlabs.io/v1/speech-to-text');
    assert.equal(method, 'POST');
    assert.equal(headers['xi-api-key'], 'fixture-provider-key');
    assert.equal(body.get('model_id'), 'scribe_v2');
    assert.equal(body.has('language_code'), false);
    assert.deepEqual(new Uint8Array(await body.get('file').arrayBuffer()), webm);
    return Response.json({ text: 'Adunay mantsa sa mga dahon.' });
  });
  function post(path = '/enabled/dictation', role = 'farmer', bytes = webm) {
    const body = new FormData();
    body.set('audio', new Blob([bytes], { type: 'audio/webm' }), 'observation');
    return fetchLocal(base + path, { method: 'POST', body, headers: role ? { 'x-fixture-role': role } : {} });
  }
  const config = path => fetchLocal(base + path, { headers: { 'x-fixture-role': 'farmer' } }).then(res => res.json());
  assert.deepEqual(await config('/enabled/dictation/config'), { automatic: true });
  assert.deepEqual(await config('/disabled/dictation/config'), { automatic: false });
  assert.equal((await post('/disabled/dictation')).status, 503);
  assert.equal((await post('/enabled/dictation', '')).status, 401);
  assert.equal((await post('/enabled/dictation', 'unknown')).status, 403);
  assert.equal((await post('/enabled/dictation', 'farmer', Uint8Array.of(1))).status, 400);
  assert.equal(calls, 0);
  for (const role of ['farmer', 'technician', 'administrator']) {
    const response = await post('/enabled/dictation', role);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: 'Adunay mantsa sa mga dahon.' });
  }
  assert.equal(calls, 3);
});
