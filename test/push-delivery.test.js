import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import { deliverPushJobs, runPushDelivery } from '../src/push.js';

const endpoint = 'https://exp.host/--/api/v2/push';
const secrets = { CROPWATCH_DB_SECRET_KEY: 'fictional-db', EXPO_PUSH_ACCESS_TOKEN: 'fictional-expo',
  SUPABASE_URL: 'https://database.example', CROPWATCH_PUSH_WEBHOOK_KEY: 'a'.repeat(64) };
const jobs = Array.from({ length: 10 }, (_, i) => ({ notification_id: 'notice-' + i, device_id: 'device-' + i,
  lease: 'lease-' + i, push_token: 'ExpoPushToken[fixture-' + i + ']', attempts: i === 4 ? 10 : 1,
  ticket: i >= 6 ? 'receipt-' + i : null, locale: 'ceb',
  preview_type: ['case_assigned', '__proto__', 'field_recovery', 'field_visit'][i] ?? '__proto__', message: 'private report content' }));
const good = { send: [{ status: 'ok', id: 'new-ticket' }, { status: 'ok' },
  { status: 'error', details: { error: 'DeviceNotRegistered' } },
  { status: 'error', details: { error: 'MessageTooBig' } }, { status: 'error' }, null],
  receipts: { 'receipt-6': { status: 'ok' }, 'receipt-7': { status: 'error', details: { error: 'DeviceNotRegistered' } },
    'receipt-9': { status: 'error' } } };
const expected = [['ticket', 'new-ticket', 900], ['retry', null, 60], ['unregistered', null, 30],
  ['failed', null, 30], ['retry', null, 1800], ['retry', null, 120], ['finished', null, 30],
  ['unregistered', null, 30], ['retry', null, 120], ['retry', null, 60]];
const source = await readFile(new URL('../supabase/functions/cropwatch-push-deliver/index.ts', import.meta.url), 'utf8');

function fixture(results, work = jobs) {
  const changes = [], requests = [];
  const rpc = (name, args) => {
    if (name === 'cw_mobile_push_preview_claim') {
      assert.equal(args.p_limit, 50);
      return work;
    }
    assert.equal(name, 'cw_mobile_push_finish');
    changes.push(args);
    return null;
  };
  const expo = async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer ' + secrets.EXPO_PUSH_ACCESS_TOKEN);
    assert.equal(options.headers.apikey, undefined);
    assert.ok(options.signal);
    assert.ok(!options.body.includes('private report content'));
    requests.push([url, JSON.parse(options.body)]);
    if (!results) return new Response('', { status: 503 });
    return Response.json({ data: url === endpoint + '/send' ? results.send : results.receipts });
  };
  return { changes, requests, rpc, expo };
}

function edgeHandler(f) {
  let handle;
  vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '')), {
    createHmac, timingSafeEqual, TextEncoder, Response, AbortSignal, deliverPushJobs, console,
    Deno: { env: { get: key => secrets[key] }, serve: callback => { handle = callback; } },
    fetch: async (url, options) => {
      if (url.startsWith(endpoint + '/')) return f.expo(url, options);
      assert.ok(url.startsWith(secrets.SUPABASE_URL + '/rest/v1/rpc/'));
      assert.equal(options.headers.apikey, secrets.CROPWATCH_DB_SECRET_KEY);
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.redirect, 'error');
      const data = f.rpc(url.split('/').at(-1), JSON.parse(options.body));
      return data === null ? new Response(null, { status: 204 }) : Response.json(data);
    },
  });
  return handle;
}

for (const [name, results, work, outcomes] of [
  ['tickets, receipts, privacy and retry ceilings', good, jobs, expected],
  ['malformed provider results', { send: [], receipts: [] }, jobs, jobs.map(() => ['retry', null, 120])],
  ['provider unavailable', null, jobs, jobs.map(() => ['retry', null, 120])],
  ['empty queue', good, [], []],
]) {
  test('Node and Edge delivery agree: ' + name, async () => {
    const node = fixture(results, work), edge = fixture(results, work);
    assert.equal(await runPushDelivery({ rpc: async (name, args) => ({ data: node.rpc(name, args) }) },
      secrets.EXPO_PUSH_ACCESS_TOKEN, node.expo), work.length);
    const handle = edgeHandler(edge);
    const request = (headers, method = 'POST') => new Request(secrets.SUPABASE_URL, { method, headers });
    assert.equal((await handle(request({ apikey: secrets.CROPWATCH_DB_SECRET_KEY }))).status, 401);
    assert.equal((await handle(request({}, 'GET'))).status, 405);
    assert.equal(edge.changes.length, 0);
    assert.equal(edge.requests.length, 0);
    const response = await handle(request({ 'x-cropwatch-push-key': secrets.CROPWATCH_PUSH_WEBHOOK_KEY }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { processed: work.length });
    assert.deepEqual(edge.requests, node.requests);
    assert.deepEqual(edge.changes, node.changes);
    assert.deepEqual(node.changes, work.map((job, i) => ({ p_notification: job.notification_id,
      p_device: job.device_id, p_lease: job.lease, p_result: outcomes[i][0], p_ticket: outcomes[i][1], p_delay: outcomes[i][2] })));
    if (work.length) {
      const payload = node.requests[0][1];
      assert.deepEqual(payload[0], { to: work[0].push_token, title: 'CropWatch', body: 'Gitugyan ang kaso sa teknisyan',
        data: { notificationId: work[0].notification_id }, channelId: 'case-updates', priority: 'high', ttl: 3600,
        collapseId: work[0].notification_id, tag: work[0].notification_id });
      assert.equal(payload[1].body, 'Open CropWatch to see an update.');
      assert.equal(payload[2].body, 'Gi-update ang plano sa pagbangon');
      assert.equal(payload[3].body, 'Balita sa pagbisita sa uma');
      assert.deepEqual(node.requests[1][1].ids, work.slice(6).map(job => job.ticket));
    }
  });
}

test('Node delivery still rejects missing Expo credentials before accessing the database', async () => {
  await assert.rejects(runPushDelivery({ rpc: () => assert.fail('Database must not be called') }, ' '), /authorization is required/);
});
