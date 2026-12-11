import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { bantayRoutes } from '../src/routes/bantay.js';
import { readConfig } from '../src/config.js';

test('Bantay answers typed farmer questions with or without a reserved AI call', async (t) => {
  let reservation = false;
  let providerAvailable = true;
  let reservations = 0;
  let providerCalls = 0;
  const fetchHttp = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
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
    assert.equal(name, 'cw_bantay_reserve_ai');
    reservations++;
    return { data: reservation };
  } };
  const app = express();
  app.use(express.json());
  app.use('/api', bantayRoutes({ account: 'a'.repeat(32), token: 'fixture' }, service, (req, res, next) => {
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
  assert.equal((await post(input, 'technician')).status, 403);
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
});

test('Bantay AI requires explicit free-tier configuration', () => {
  const env = { CROPWATCH_BANTAY_CF_ACCOUNT_ID: 'a'.repeat(32), CROPWATCH_BANTAY_CF_TOKEN: 'fixture' };
  assert.equal(readConfig(env).bantayAi, null);
  assert.deepEqual(readConfig({ ...env, CROPWATCH_BANTAY_AI_FREE: '1' }).bantayAi, {
    account: env.CROPWATCH_BANTAY_CF_ACCOUNT_ID, token: 'fixture',
  });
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
