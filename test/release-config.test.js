import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { readConfig } from '../src/config.js';
import { deliverPushJobs } from '../src/push.js';

test('Bantay normalizes a configured Facebook Page to a direct Messenger link', () => {
  const link = value => readConfig({ CROPWATCH_MESSENGER_PAGE: value }).messengerUrl;
  for (const input of ['@cropwatch.demo', 'cropwatch.demo', 'https://m.me/cropwatch.demo?ref=discard',
    'www.facebook.com/cropwatch.demo/', 'https://www.messenger.com/t/cropwatch.demo']) {
    assert.equal(link(input), 'https://m.me/cropwatch.demo', input);
  }
  assert.equal(link('https://www.facebook.com/people/Demo-Office/123456789012345'), 'https://m.me/123456789012345');
  assert.equal(link('https://m.facebook.com/profile.php?id=123456789012345&ref=discard'), 'https://m.me/123456789012345');
  for (const input of [undefined, ' ', 'https://www.facebook.com/share/123456/', 'http://m.me/cropwatch.demo',
    'https://m.me.example.com/cropwatch.demo', 'https://www.facebook.com@invalid.example/cropwatch.demo',
    'https://www.facebook.com/profile.php?id=invalid', 'https://www.facebook.com/login.php?next=redirect',
    'https://m.me/cropwatch.demo/inbox', 'https://m.me/..']) {
    assert.equal(link(input), null, input);
  }
});

test('Android prebuild configuration accepts the package client file and rejects private Firebase credentials', async t => {
  const root = await mkdtemp(join(tmpdir(), 'cropwatch-build-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filename = join(root, 'firebase.json');
  const client = { project_info: { project_id: 'fictional-staging' }, client: [{ client_info: {
    mobilesdk_app_id: 'test-app', android_client_info: { package_name: 'ph.cropwatch.caraga' },
  } }] };
  const run = (origin = 'https://cropwatch.example') => spawnSync(process.execPath, ['-e', `
    const { expo } = require('./app.config.js');
    console.log(JSON.stringify({
      package: expo.android.package, versionCode: expo.android.versionCode,
      push: expo.extra.androidPushConfigured, cleartext: expo.extra.localHttp
    }));
  `], { cwd: new URL('../mobile/', import.meta.url), encoding: 'utf8',
    env: { PATH: process.env.PATH, CROPWATCH_GOOGLE_SERVICES_FILE: filename, EXPO_PUBLIC_CROPWATCH_ORIGIN: origin } });
  await writeFile(filename, JSON.stringify(client));
  const accepted = run();
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.deepEqual(JSON.parse(accepted.stdout), { package: 'ph.cropwatch.caraga', versionCode: 101, push: true, cleartext: false });
  assert.notEqual(run('http://cropwatch.example').status, 0);
  await writeFile(filename, JSON.stringify({ ...client, private_key: 'fixture' }));
  const denied = run();
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /Provide Firebase Android client configuration/);
});

test('push webhook uses its dedicated credential and confines database credentials to internal RPC', async () => {
  const source = await readFile(new URL('../supabase/functions/cropwatch-push-deliver/index.ts', import.meta.url), 'utf8');
  const secrets = {
    CROPWATCH_DB_SECRET_KEY: 'fictional-database-key',
    EXPO_PUSH_ACCESS_TOKEN: 'fictional-expo-token',
    SUPABASE_URL: 'https://database.example',
    CROPWATCH_PUSH_WEBHOOK_KEY: 'a'.repeat(64),
  };
  let handle;
  let calls = 0;
  vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '')), {
    createHmac, timingSafeEqual, TextEncoder, Response, AbortSignal, deliverPushJobs,
    Deno: { env: { get: key => secrets[key] }, serve: callback => { handle = callback; } },
    fetch: async (url, options) => {
      calls++;
      assert.equal(url, 'https://database.example/rest/v1/rpc/cw_mobile_push_preview_claim');
      assert.equal(options.headers.apikey, secrets.CROPWATCH_DB_SECRET_KEY);
      assert.equal(options.redirect, 'error');
      return Response.json([]);
    },
  });
  const request = headers => new Request('https://database.example/functions/v1/cropwatch-push-deliver', { method: 'POST', headers });
  assert.equal((await handle(request({ apikey: secrets.CROPWATCH_DB_SECRET_KEY }))).status, 401);
  assert.equal(calls, 0);
  const result = await handle(request({ 'x-cropwatch-push-key': secrets.CROPWATCH_PUSH_WEBHOOK_KEY }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { processed: 0 });
  assert.equal(calls, 1);
  delete secrets.CROPWATCH_PUSH_WEBHOOK_KEY;
  const derived=createHmac('sha256',secrets.CROPWATCH_DB_SECRET_KEY)
    .update('cropwatch-mobile-push-scheduler-v1').digest('hex');
  assert.equal((await handle(request({'x-cropwatch-push-key':derived}))).status,200);
  assert.equal(calls,2);
  assert.equal((await handle(request({apikey:secrets.CROPWATCH_DB_SECRET_KEY}))).status,401);
});

test('browser Edge worker authenticates its scheduler and uses only the web queue',async()=>{
  const webPush=await import('web-push');
  const {browserPushConfig}=await import('../src/web-push.js');
  const vapid=webPush.default.generateVAPIDKeys();
  const secrets={SUPABASE_URL:'https://example.supabase.co',CROPWATCH_DB_SECRET_KEY:'fictional-db-secret',
    CROPWATCH_WEB_PUSH_ENABLED:'1',CROPWATCH_WEB_PUSH_PUBLIC_KEY:vapid.publicKey,
    CROPWATCH_WEB_PUSH_PRIVATE_KEY:vapid.privateKey,CROPWATCH_WEB_PUSH_SUBJECT:'mailto:test@example.test',
    CROPWATCH_WEB_PUSH_WEBHOOK_KEY:'a'.repeat(64)};
  let handle,calls=0,fail=false;
  const source=await readFile(new URL('../supabase/functions/cropwatch-web-push-deliver/index.ts',import.meta.url),'utf8');
  vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm,'')),{
    URL,TextEncoder,Response,AbortSignal,timingSafeEqual,console,
    browserPushConfig,Deno:{env:{get:name=>secrets[name]},serve:fn=>{handle=fn;}},
    processWebPush:async(db,details)=>{
      assert.equal(details.publicKey,vapid.publicKey);
      assert.throws(()=>db.rpc('cw_mobile_push_preview_claim',{}),/Invalid/);
      const {data,error}=await db.rpc('cw_web_push_preview_claim',{p_limit:12}).abortSignal(AbortSignal.timeout(1000));
      if(error)throw Error('Database failed');
      assert.deepEqual(data,[]);return {accepted:0};
    },
    fetch:async(url,opts)=>{
      calls++;assert.equal(url.href,'https://example.supabase.co/rest/v1/rpc/cw_web_push_preview_claim');
      assert.equal(opts.headers.apikey,secrets.CROPWATCH_DB_SECRET_KEY);assert.equal(opts.redirect,'error');
      return fail?new Response('',{status:500}):Response.json([]);
    },
  });
  const request=(key='',method='POST')=>new Request('https://example.supabase.co/functions/v1/cropwatch-web-push-deliver',{
    method,headers:{'x-cropwatch-web-push-key':key}});
  assert.equal((await handle(request('', 'GET'))).status,405);
  assert.equal((await handle(request())).status,401);assert.equal(calls,0);
  const valid=request(secrets.CROPWATCH_WEB_PUSH_WEBHOOK_KEY);
  const result=await handle(valid);assert.equal(result.status,200);assert.deepEqual(await result.json(),{accepted:0});
  fail=true;assert.equal((await handle(request(secrets.CROPWATCH_WEB_PUSH_WEBHOOK_KEY))).status,503);
  secrets.CROPWATCH_WEB_PUSH_ENABLED='0';
  assert.equal((await handle(request(secrets.CROPWATCH_WEB_PUSH_WEBHOOK_KEY))).status,503);
});
