import assert from 'node:assert/strict';

// Read-only deployment checks. No login, writes, private keys, or test accounts.
const input = process.argv[2];
if (!input) {
  console.error('Usage: npm run check:release -- https://your-cropwatch-site');
  process.exit(2);
}
const base = new URL(input);
assert.ok(!base.username && !base.password && !base.search && !base.hash,
  'Use a site URL without credentials, query parameters or fragments.');
assert.ok(base.protocol === 'https:' ||
  (base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)),
  'Use HTTPS for a hosted release.');
let failed = 0;
async function check(name, run) {
  try { await run(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.message); }
}
async function request(path, timeout = 20_000) {
  return fetch(new URL(path, base.origin), {
    redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { Accept: 'application/json, text/html' },
  });
}
async function json(path) {
  const response = await request(path);
  assert.equal(response.status, 200, 'Expected HTTP 200, received ' + response.status);
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  return response.json();
}
await check('health and browser security headers', async () => {
  const response = await request('/healthz', 90_000);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  if (base.protocol === 'https:') assert.ok(response.headers.get('strict-transport-security'));
});
await check('published web/mobile version', async () => {
  const version = await json('/version.json');
  assert.match(version.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(version.androidBuild) && version.androidBuild > 0);
  console.log('  Version ' + version.version + ', Android build ' + version.androidBuild);
});
await check('public Android configuration contains only public client credentials', async () => {
  const config = await json('/api/mobile/config');
  assert.deepEqual(Object.keys(config).sort(), ['publishableKey', 'supabaseUrl']);
  assert.equal(new URL(config.supabaseUrl).protocol, 'https:');
  const key = config.publishableKey;
  assert.equal(typeof key, 'string');
  if (!key.startsWith('sb_publishable_')) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString());
    assert.equal(claims.role, 'anon', 'A client key must never have a server role.');
  }
});
await check('anonymous context does not contain an account', async () => {
  const context = await json('/api/context');
  assert.equal(context.profile, null);
  assert.equal(typeof context.facebook, 'boolean');
});
for (const path of ['/api/overview', '/api/admin/users', '/api/web-push/settings',
  '/api/mobile/session', '/api/mobile/drafts', '/api/mobile/push/settings']) {
  await check('anonymous access denied: ' + path, async () => {
    assert.equal((await request(path)).status, 401, 'Expected HTTP 401');
  });
}
for (const path of ['/.env', '/.git/config', '/src/server.js', '/mobile/google-services.json']) {
  await check('private file is not served: ' + path, async () => {
    assert.equal((await request(path)).status, 404, 'Expected HTTP 404');
  });
}
await check('installable browser manifest and push service worker', async () => {
  const manifestResponse = await request('/manifest.webmanifest');
  assert.equal(manifestResponse.status, 200);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.display, 'standalone');
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons?.find(item => item.sizes === size);
    assert.ok(icon, 'Missing ' + size + ' icon');
    const url = new URL(icon.src, base.origin);
    assert.equal(url.origin, base.origin);
    const response = await request(url.pathname);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /^image\//);
  }
  const worker = await request('/cropwatch-worker.js');
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('content-type') || '', /javascript/);
});
console.log(failed ? failed + ' release check(s) failed.' : 'All 15 public release checks passed.');
console.log('Signed-in workflows, actual email, notification display, phone behavior and field validation require separate acceptance.');
process.exitCode = failed ? 1 : 0;
