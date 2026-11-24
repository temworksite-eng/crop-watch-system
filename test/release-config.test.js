import assert from 'node:assert/strict';
import { timingSafeEqual } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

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
  assert.deepEqual(JSON.parse(accepted.stdout), { package: 'ph.cropwatch.caraga', versionCode: 7, push: true, cleartext: false });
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
  vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\r?\n/m, '')), {
    timingSafeEqual, TextEncoder, Response, AbortSignal,
    Deno: { env: { get: key => secrets[key] }, serve: callback => { handle = callback; } },
    fetch: async (url, options) => {
      calls++;
      assert.equal(url, 'https://database.example/rest/v1/rpc/cw_mobile_push_claim');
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
});
