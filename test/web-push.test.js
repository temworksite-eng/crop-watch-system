import assert from 'node:assert/strict';
import { ECDH, randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import webPush from 'web-push';
import { createApp } from '../src/app.js';
import { browserPushConfig, processWebPush, pushEndpoint, pushSubscription } from '../src/web-push.js';

const vapid = { ...webPush.generateVAPIDKeys(), subject:'mailto:test@example.test' };
const subscription = suffix => ({
  endpoint:'https://fcm.googleapis.com/fcm/send/' + suffix,
  keys:{p256dh:webPush.generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')},
});

test('subscription validation works when the Edge runtime has no ECDH.convertKey implementation', () => {
  const original = ECDH.convertKey;
  try {
    ECDH.convertKey = () => { throw new Error('Not implemented: crypto.ECDH.prototype.convertKey'); };
    const valid = subscription('edge-runtime');
    assert.deepEqual(pushSubscription(valid), valid);
    const offCurve = Buffer.alloc(65); offCurve[0] = 4;
    assert.equal(pushSubscription({ ...valid, keys: { ...valid.keys, p256dh: offCurve.toString('base64url') } }), null);
  } finally { ECDH.convertKey = original; }
});

test('portable P-256 validation agrees with OpenSSL for generated and modified public points', () => {
  for (let index = 0; index < 64; index++) {
    const valid = subscription('curve-cross-check');
    assert.deepEqual(pushSubscription(valid), valid);
    const point = Buffer.from(valid.keys.p256dh, 'base64url');
    point[1 + index % 64] ^= 1;
    let accepted = true;
    try { ECDH.convertKey(point, 'prime256v1'); } catch { accepted = false; }
    assert.equal(Boolean(pushSubscription({ ...valid, keys: { ...valid.keys, p256dh: point.toString('base64url') } })), accepted);
  }
  const prime = Buffer.from('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff', 'hex');
  const valid = subscription('range-check');
  for (const start of [1, 33]) {
    const point = Buffer.from(valid.keys.p256dh, 'base64url');
    prime.copy(point, start);
    assert.equal(pushSubscription({ ...valid, keys: { ...valid.keys, p256dh: point.toString('base64url') } }), null);
  }
});

test('local subscription validation failure retries without expiring the browser registration', async () => {
  const operations = [];
  const row = { notification_id: randomUUID(), subscription_id: randomUUID(), lease: randomUUID(),
    attempts: 1, locale: 'en', endpoint: 'https://fcm.googleapis.com/fcm/send/fixture', p256dh: 'invalid', auth_key: 'invalid' };
  const db = { rpc(name, args) { return { abortSignal: async () => {
    operations.push({ name, args });
    return { data: name === 'cw_web_push_preview_claim' ? [row] : true };
  } }; } };
  const result = await processWebPush(db, vapid, { send: async () => assert.fail('Invalid keys must not reach the provider') });
  assert.equal(result.retry, 1);
  assert.equal(result.unregistered, 0);
  assert.equal(operations.at(-1).args.p_outcome, 'retry');
});

test('browser notification config validates provider addresses, subscription keys and the VAPID key pair', () => {
  const env = {
    CROPWATCH_WEB_PUSH_ENABLED:'1', CROPWATCH_WEB_PUSH_SUBJECT:vapid.subject,
    CROPWATCH_WEB_PUSH_PUBLIC_KEY:vapid.publicKey, CROPWATCH_WEB_PUSH_PRIVATE_KEY:vapid.privateKey,
  };
  assert.deepEqual(browserPushConfig(env),vapid);
  assert.equal(browserPushConfig({...env,CROPWATCH_WEB_PUSH_PUBLIC_KEY:webPush.generateVAPIDKeys().publicKey}),null);
  for (const invalid of [Buffer.alloc(32), Buffer.alloc(32,255)]) {
    assert.equal(browserPushConfig({...env,CROPWATCH_WEB_PUSH_PRIVATE_KEY:invalid.toString('base64url')}),null);
  }
  for (const host of ['https://wns2-bl2p.notify.windows.com','https://wns2-par02p.notify.windows.com']) {
    const endpoint=host+'/w/?token=fictional';
    assert.equal(pushEndpoint(endpoint),endpoint);
    const valid=subscription('fixture');
    assert.deepEqual(pushSubscription({...valid,endpoint}),{...valid,endpoint});
  }
  for (const host of ['https://notify.windows.com.attacker.test','https://attacker-notify.windows.com',
    'https://notify.windows.com','https://a.b.notify.windows.com','https://wns2.notify.windows.com:8443',
    'http://wns2.notify.windows.com','https://wns2.notify.windows.com@127.0.0.1']) {
    assert.equal(pushEndpoint(host+'/w/?token=fictional'),null);
  }
  for (const endpoint of [
    'https://fcm.googleapis.com/fcm/send/fictional',
    'https://fcm.googleapis.com/wp/fictional',
    'https://updates.push.services.mozilla.com/wpush/v2/fictional',
    'https://web.push.apple.com/QHfictional',
  ]) {
    const candidate={...subscription('fixture'),endpoint};
    assert.deepEqual(pushSubscription(candidate),candidate);
    assert.equal(pushEndpoint(endpoint+'#fragment'),null);
    assert.equal(pushEndpoint(endpoint.replace('https://','http://')),null);
  }
  const sub = subscription('made-up-test-id');
  assert.deepEqual(pushSubscription(sub),sub);
  assert.equal(pushSubscription({...sub,keys:{...sub.keys,auth:'broken'}}),null);
  for (const host of ['http://fcm.googleapis.com','https://fcm.googleapis.com.attacker.test',
    'https://fcm.googleapis.com:8443','https://fcm.googleapis.com@127.0.0.1','https://127.0.0.1']) {
    assert.equal(pushEndpoint(host + '/fcm/send/fake'),null);
  }
});

test('the browser push worker uses the scoped inbox, retries provider failures and invalidates expired subscriptions', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const fixture = await readFile(new URL('database.test.js', import.meta.url), 'utf8');
  await db.exec(fixture.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  const directory = new URL('../supabase/migrations/', import.meta.url);
  const names = (await readdir(directory)).sort();
  const replayable = new Set([
    '20261124172100_cropwatch_bulletins.sql',
    '20261125180342_cropwatch_hosted_security_indexes.sql',
    '20261126071552_cropwatch_retire_ai_sensor_features.sql',
  ]);
  for (const file of names.filter(name => !name.endsWith('_cropwatch_caraga_locations.sql'))) {
    const sql = await readFile(new URL(file,directory),'utf8');
    await db.exec(sql);
    if (replayable.has(file)) await db.exec(sql);
  }
  const one = randomUUID(), two = randomUUID(), sessionA = randomUUID(), sessionB = randomUUID();
  for (const [id,session] of [[one,sessionA],[two,sessionB]]) {
    await db.query('insert into auth.users values ($1,$2,false)',[id,{full_name:'Test Member'}]);
    await db.query('insert into auth.sessions values ($1,$2)',[session,id]);
  }
  const subA = subscription('a'), subB = subscription('b');
  const register = (actor,session,item) => db.query('select cw_web_push_register($1,$2,$3,$4,$5)',
    [actor,session,item.endpoint,item.keys.p256dh,item.keys.auth]);
  await db.exec('set role authenticated');
  await assert.rejects(register(one,sessionA,subA),{ code:'42501' });
  await assert.rejects(db.query('select * from cropwatch_private.web_push_subscriptions'),{ code:'42501' });
  await assert.rejects(db.query('select * from cw_web_push_preview_claim(1)'),{ code:'42501' });
  await db.exec('set role service_role');
  await assert.rejects(register(one,sessionB,subA),{code:'42501'});
  await register(one,sessionA,subA); await register(one,sessionA,subA); await register(two,sessionB,subB);
  await db.exec('reset role');
  const notice = id => db.query("insert into notifications(recipient_id,title,message,event_type) values($1,'Private title','Private body','mao_advisory')", [id]);
  await notice(one); await notice(two);
  await db.query("update account_preferences set language='fil' where profile_id=$1", [two]);
  // Quiet hours span the current minute in Philippine time.
  await db.query(`insert into cropwatch_private.push_quiet_hours(profile_id,starts,ends)
    select $1,local_minutes,mod(local_minutes+15,1440)
    from (select (extract(hour from now() at time zone 'Asia/Manila') * 60 + extract(minute from now() at time zone 'Asia/Manila'))::int local_minutes) t`,[one]);
  const service = { rpc(name,args) { return { abortSignal:async () => {
    const values = Object.values(args);
    const isList = name.endsWith('_claim');
    try {
      const result = await db.query(`select ${isList ? '* from ' : ''}${name}(${values.map((_,i) => '$'+(i+1)).join(',')})${isList ? '' : ' value'}`,values);
      return {data:isList ? result.rows : result.rows[0].value};
    } catch (error) { return { error }; }
  } }; } };
  const run = async send => {
    await db.exec('set role service_role');
    try {return await processWebPush(service,vapid,{send});} finally {await db.exec('reset role');}
  };
  let calls = 0;
  const accepted = await run(async (seen,body,options) => {
    calls++;
    const payload = JSON.parse(body);
    assert.deepEqual(Object.keys(payload).sort(), ['message', 'notificationId', 'preview']);
    assert.ok(!body.includes('Private'));
    assert.equal(options.topic.length,32);
    if (seen.endpoint===subA.endpoint) throw Object.assign(new Error('Temporary'),{statusCode:503});
    assert.deepEqual(seen,subB);
    assert.equal(payload.preview, 'Naglabas ng bagong abiso sa agrikultura');
    assert.equal(payload.message, 'Buksan ang inbox para makita ang bagong abiso.');
  });
  assert.equal(accepted.accepted,1);
  assert.equal(accepted.retry,1);
  assert.equal(calls,2);
  await db.exec('update cropwatch_private.web_push_deliveries set available_at=now()');
  assert.equal((await run(async () => {throw Object.assign(new Error('Expired'),{statusCode:410});})).unregistered,1);
  await notice(two);
  await db.query('delete from auth.sessions where id=$1',[sessionB]);
  assert.equal((await run(async () => assert.fail('Revoked subscription received a delivery'))).accepted,0);
  assert.equal((await db.query('select count(*)::int n from cropwatch_private.web_push_subscriptions')).rows[0].n,0);
});

test('the served service worker displays approved previews and preserves the notification link', async t => {
  const app = createApp({ ready: false, secure: false, origin: 'http://localhost:3000' });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/cropwatch-worker.js');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-cache');

  const handlers = new Map(), displayed = [], opened = [];
  vm.runInNewContext(await response.text(), { self: {
    addEventListener: (type, handle) => handlers.set(type, handle),
    registration: { async showNotification(title, options) { displayed.push({ title, options }); } },
    clients: { async matchAll() { return []; }, async openWindow(path) { opened.push(path); } },
  } });

  const notificationId = randomUUID();
  let pending;
  const waitUntil = promise => { pending = promise; };
  const deliver = async (preview, message) => {
    handlers.get('push')({ data: { json: () => ({ notificationId, preview, message }) }, waitUntil });
    await pending;
    return displayed.at(-1).options.body;
  };
  assert.equal(await deliver('More information requested'), 'More information requested');
  assert.equal(await deliver('Private inbox text', 'Private message'), 'Open your inbox to view a new update.');
  assert.equal(await deliver(undefined, 'Ablihi ang inbox aron makita ang bag-ong pahibalo.'),
    'Ablihi ang inbox aron makita ang bag-ong pahibalo.');
  handlers.get('notificationclick')({ notification: { ...displayed[0].options, close() {} }, waitUntil });
  await pending;
  assert.deepEqual(opened, ['/notifications/open/' + notificationId]);
});

test('browser schedule is repeatable, private and separate from the Android worker',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`create role anon;create role authenticated;create schema cropwatch_private;
    create schema vault;create table vault.decrypted_secrets(name text primary key,decrypted_secret text);
    create schema net;create table net.calls(url text,headers jsonb,body jsonb,timeout_milliseconds int);
    create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$
      begin insert into net.calls values(url,headers,body,timeout_milliseconds);return 1;end;$$;
    create schema cron;create table cron.jobs(name text primary key,schedule text,command text);
    create function cron.schedule(n text,s text,c text) returns bigint language plpgsql as $$
      begin insert into cron.jobs values(n,s,c) on conflict(name) do update set schedule=excluded.schedule,command=excluded.command;return 1;end;$$;`);
  const script=(await readFile(new URL('../docs/CROPWATCH_WEB_PUSH_SCHEDULE.sql',import.meta.url),'utf8'))
    .replace(/^create extension .*;\r?\n/gm,'');
  await db.exec(script);await db.exec(script);
  assert.equal((await db.query('select * from cron.jobs')).rows.length,1);
  await db.exec('select cropwatch_private.invoke_web_push_worker()');
  assert.equal((await db.query('select * from net.calls')).rows.length,0);
  await db.query("insert into vault.decrypted_secrets values('cropwatch_web_push_url','https://example.supabase.co'),('cropwatch_web_push_webhook_key',$1)",['a'.repeat(64)]);
  await db.exec('select cropwatch_private.invoke_web_push_worker()');
  const call=(await db.query('select * from net.calls')).rows[0];
  assert.equal(call.url,'https://example.supabase.co/functions/v1/cropwatch-web-push-deliver');
  assert.equal(call.headers['x-cropwatch-web-push-key'],'a'.repeat(64));
  assert.deepEqual(call.body,{});assert.equal(call.timeout_milliseconds,30000);
  assert.deepEqual((await db.query("select has_function_privilege('anon','cropwatch_private.invoke_web_push_worker()','execute') as guest, has_function_privilege('authenticated','cropwatch_private.invoke_web_push_worker()','execute') as member")).rows,[{guest:false,member:false}]);
});


test('browser push validates keys without a global Buffer in the Edge runtime',()=>{
  const previous=globalThis.Buffer;
  const sub=subscription('runtime-regression');
  try {
    delete globalThis.Buffer;
    assert.deepEqual(browserPushConfig({
      CROPWATCH_WEB_PUSH_ENABLED:'1',
      CROPWATCH_WEB_PUSH_PUBLIC_KEY:vapid.publicKey,
      CROPWATCH_WEB_PUSH_PRIVATE_KEY:vapid.privateKey,
      CROPWATCH_WEB_PUSH_SUBJECT:vapid.subject,
    }),vapid);
    assert.deepEqual(pushSubscription(sub),sub);
  } finally {globalThis.Buffer=previous;}
});
