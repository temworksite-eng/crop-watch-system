import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { relevantGuide } from '../src/assistant/knowledge.js';
import { bantayRoutes } from '../src/routes/bantay.js';
import { readConfig } from '../src/config.js';
import bantayWorker from '../workers/bantay-ai.js';

test('a crop named in a new question takes precedence over restored guidance context', () => {
  assert.equal(relevantGuide('My corn leaves are yellow', [{question:'banana leaves'}]).crop,'Corn');
});

test('Bantay answers typed farmer questions with or without a reserved AI call', async (t) => {
  let reservation = false;
  let providerAvailable = true;
  let reservations = 0;
  let providerCalls = 0;
  const fetchHttp = globalThis.fetch;
  const config = { account: 'a'.repeat(32), token: 'fixture' };
  const relayUrl = 'https://bantay.example.workers.dev/infer';
  const relaySecret = 'b'.repeat(64);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === relayUrl) {
      assert.equal(options.headers.Authorization, undefined);
      return bantayWorker.fetch(new Request(url, options), {
        BANTAY_RELAY_SECRET: relaySecret,
        AI: { async run(model, request) {
          assert.equal(model, '@cf/meta/llama-3.1-8b-instruct-fp8-fast');
          assert.equal(request.max_tokens, 256);
          assert.equal(request.messages.at(-1).content, 'The edges of my rice leaves are turning brown.');
          return { response: 'Are the brown edges spread across the field?' };
        } },
      });
    }

    assert.match(url, /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\//);
    providerCalls++;
    const request = JSON.parse(options.body);
    assert.equal(request.max_tokens, 256);
    assert.match(request.messages[0].content, /Document rice leaf symptoms/);
    assert.equal(request.messages.at(-1).content, 'The edges of my rice leaves are turning brown.');
    return providerAvailable ? Response.json({ result: { response: 'When did you first notice the brown edges?' } })
      : new Response(null, { status: 429 });
  });
  const service = { rpc: async name => {
    if (name === 'cw_bantay_cases') return { data: { total: 0 } };
    assert.equal(name, 'cw_bantay_reserve_ai');
    reservations++;
    return { data: reservation };
  } };
  const app = express();
  app.use(express.json());
  app.use('/api', bantayRoutes(config, service, (req, res, next) => {
    if (!req.get('x-test-role')) return res.sendStatus(401);
    req.actor = { id: 'test', role: req.get('x-test-role') };
    next();
  }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const post = (body, role = 'farmer') => fetchHttp(`http://127.0.0.1:${server.address().port}/api/bantay/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(role && { 'x-test-role': role }) },
    body: JSON.stringify(body),
  });

  const input = { question: 'The edges of my rice leaves are turning brown.' };
  assert.equal((await post(input, null)).status, 401);
  for (const role of ['technician','administrator']) {
    assert.equal((await post({ question: 'Asa mo report?' }, role)).status, 200);
  }
  assert.equal((await post({ question: '  ' })).status, 422);
  assert.equal((await post({ question: 'x'.repeat(501) })).status, 422);
  assert.equal((await post({ ...input, history: [null] })).status, 422);
  assert.equal((await (await post({ question: 'Check my report status' })).json()).links[0].href, '/farmer/reports');
  assert.equal(reservations, 0);

  const fallback = await (await post(input)).json();
  assert.equal(fallback.title, 'CropWatch guide');
  assert.equal(fallback.links[1].href, '/knowledge/rice-leaf-symptoms');
  assert.equal(providerCalls, 0);
  assert.equal(reservations, 1);

  reservation = true;
  const reply = await (await post(input)).json();
  assert.equal(reply.title, 'AI guidance');
  assert.match(reply.message, /brown edges/);
  assert.equal(providerCalls, 1);

  providerAvailable = false;
  assert.equal((await (await post(input)).json()).title, 'CropWatch guide');
  assert.equal(reservations, 3);
  assert.equal(providerCalls, 2);

  delete config.account;
  delete config.token;
  Object.assign(config, { relayUrl, relaySecret });
  const relayed = await (await post(input)).json();
  assert.equal(relayed.title, 'AI guidance');
  assert.match(relayed.message, /spread across the field/);
  assert.equal(reservations, 4);
  assert.equal(providerCalls, 2);
});

test('Bantay AI requires explicit free-tier configuration', () => {
  const env = { CROPWATCH_BANTAY_CF_ACCOUNT_ID: 'a'.repeat(32), CROPWATCH_BANTAY_CF_TOKEN: 'fixture' };
  assert.equal(readConfig(env).bantayAi, null);
  assert.deepEqual(readConfig({ ...env, CROPWATCH_BANTAY_AI_FREE: '1' }).bantayAi, {
    account: env.CROPWATCH_BANTAY_CF_ACCOUNT_ID, token: 'fixture',
  });
});

test('Bantay relay accepts only fresh signed requests with bounded input', async () => {
  const relayUrl = 'https://bantay.example.workers.dev/infer';
  const relaySecret = 'c'.repeat(64);
  const env = { BANTAY_RELAY_SECRET: relaySecret, AI: { run: () => assert.fail('Unexpected inference') } };
  const config = {
    CROPWATCH_BANTAY_AI_FREE: '1', CROPWATCH_BANTAY_RELAY_URL: relayUrl,
    CROPWATCH_BANTAY_RELAY_SECRET: relaySecret,
  };
  assert.deepEqual(readConfig(config).bantayAi, { relayUrl, relaySecret });
  assert.equal(readConfig({ ...config, CROPWATCH_BANTAY_RELAY_URL: 'http://bantay.example.workers.dev/infer' }).bantayAi, null);
  const body = JSON.stringify({ messages: [{ role: 'user', content: 'rice' }] });
  const signed = (text, timestamp = String(Date.now()), signedText = text) => new Request(relayUrl, {
    method: 'POST', body: text,
    headers: { 'x-bantay-timestamp': timestamp, 'x-bantay-signature': createHmac('sha256', relaySecret)
      .update(timestamp + '\n' + signedText).digest('hex') },
  });
  assert.equal((await bantayWorker.fetch(new Request(relayUrl, { method: 'POST', body }), env)).status, 401);
  assert.equal((await bantayWorker.fetch(signed(body, String(Date.now() - 61_000)), env)).status, 401);
  assert.equal((await bantayWorker.fetch(signed(body, String(Date.now()), '{}'), env)).status, 401);
  assert.equal((await bantayWorker.fetch(signed('x'.repeat(8193)), env)).status, 413);
  assert.equal((await bantayWorker.fetch(signed(body), env)).status, 400);
});

test('Bantay quota stops at 40 UTC-day reservations and resets on the next day', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema cropwatch_private;
    grant usage on schema cropwatch_private to service_role;`);
  const sql = await readFile(new URL('../supabase/migrations/20261211034131_cropwatch_bantay_quota.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(db.query('select public.cw_bantay_reserve_ai()'), { code: '42501' });
    await db.exec('reset role');
  }
  const reserve = async () => (await db.query('select public.cw_bantay_reserve_ai() as allowed')).rows[0].allowed;
  await db.exec('set role service_role');
  const reservations = await Promise.all(Array.from({ length: 50 }, reserve));
  assert.equal(reservations.filter(Boolean).length, 40);
  assert.equal(await reserve(), false);
  await db.exec('update cropwatch_private.bantay_ai_quota set quota_day = quota_day - 1');
  assert.equal(await reserve(), true);
  assert.equal((await db.query('select requests from cropwatch_private.bantay_ai_quota')).rows[0].requests, 1);
});
