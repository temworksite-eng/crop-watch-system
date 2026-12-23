import assert from 'node:assert/strict';
import { workspaceReturn } from '../src/routes/workspace-return.js';
import { workspaceTools } from '../public/assets/cropwatch-tools.js';
import { once } from 'node:events';
import { test } from 'node:test';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { encodePhoto, storePhoto } from '../src/photos.js';
import { reportCsv, reportFilters } from '../src/routes/report-filters.js';
import { validateReport } from '../src/validation.js';

test('knowledge review is opt-in and both clients retain local guides when the office service is down', async t => {
  for (const enabled of [false,true]) {
    const config=readConfig(enabled ? {CROPWATCH_FIELDLENS_KNOWLEDGE:'1'} : {});
    const server=createApp(config).listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>server.close());
    const base='http://127.0.0.1:'+server.address().port;
    const context=await (await fetch(base+'/api/context')).json();
    assert.equal(!!context.fieldlensKnowledge,enabled);
    for (const prefix of ['/api','/api/mobile']) {
      const url=base+prefix+'/fieldlens/knowledge';
      const desk=await fetch(url+'/desk');
      assert.equal(desk.status,enabled ? 401 : 404);
      assert.match(desk.headers.get('cache-control'),/no-store/);
      assert.equal((await fetch(url)).status,enabled ? 503 : 404);
    }
    assert.equal((await fetch(base+'/knowledge/rice-leaf-symptoms')).status,200);
    assert.equal((await fetch(base+'/assets/guide-search.js')).status,200);
  }
});

test('Express shell, protected URLs and origin checks', async (t) => {
  const config = readConfig({});
  const server = createApp(config).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/', '/sign-in', '/register', '/assets/styles.css', '/assets/theme.css', '/knowledge', '/knowledge/corn-fall-armyworm',
    '/coverage', '/assets/geography/caraga.json', '/privacy', '/terms', '/forgot-password', '/reset-password', '/healthz']) {
    assert.equal((await fetch(base + path)).status, 200);
  }
  const responseHeaders = (await fetch(base + '/sign-in')).headers;
  const csp = responseHeaders.get('content-security-policy');
  assert.match(csp, /script-src 'self';script-src-attr 'none'/);
  assert.match(csp, /style-src-attr 'none'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.match(responseHeaders.get('permissions-policy'), /camera=\(self\).*microphone=\(\)/);
  for (const path of ['/conversations', '/conversations/', '/farmer/report', '/knowledge', '/technician', '/administrator']) {
    const page = await fetch(base + path, { redirect: 'manual' });
    assert.match(page.headers.get('permissions-policy'), /microphone=\(self\)/);
  }
  assert.equal(responseHeaders.get('x-powered-by'), null);
  assert.equal(responseHeaders.get('x-content-type-options'), 'nosniff');
  for (const name of ['/.env', '/.git/config', '/assets/.env', '/supabase/config.toml',
    '/mobile/google-services.json', '/CropWatch-update.patch', '/docs/SETUP_REVIEW.md']) {
    assert.equal((await fetch(base + name)).status, 404, name);
  }
  const release = await (await fetch(base + '/version.json')).json();
  assert.deepEqual(release, { version: '2.1.86', androidBuild: 101 });
  assert.doesNotMatch(await (await fetch(base + '/')).text(), /Download Android APK|href="\/download\/android"/);
  for (const page of ['/android', '/sign-in']) {
    const html = await (await fetch(base + page)).text();
    assert.match(html, /href="\/download\/android">\s*<span>Download Android APK<\/span>/);
    assert.ok(html.includes(`v${release.version} · Build ${release.androidBuild} ·`));
  }
  for (const method of ['GET', 'HEAD']) {
    const download = await fetch(base + '/download/android?url=https://example.org/', { method, redirect: 'manual' });
    assert.equal(download.status, 302);
    assert.equal(download.headers.get('cache-control'), 'no-store');
    assert.equal(download.headers.get('location'),
      'https://github.com/temworksite-eng/crop-watch-system/releases/download/android-v2.1.86-build-101/CropWatch-Caraga-2.1.86-Build-101.apk');
  }
  assert.match(await (await fetch(base + '/open?task=report')).text(), /Create an account/);
  const coverage = await fetch(base + '/coverage');
  assert.equal(coverage.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(coverage.headers.get('content-security-policy'), /img-src[^;]*https:\/\/tile\.openstreetmap\.org/);
  assert.match(coverage.headers.get('content-security-policy'), /media-src 'self'/);
  assert.equal((await fetch(base + '/monitoring', { redirect: 'manual' })).headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal((await fetch(base + '/auth/facebook/callback', { redirect: 'manual' })).headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await fetch(base + '/sign-in')).headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await fetch(base + '/api/work-summary')).status, 401);
  assert.equal((await fetch(base + '/workspace.html')).status, 404);
  assert.equal((await fetch(base + '/knowledge/unknown-resource')).status, 404);
  assert.equal((await fetch(base + '/api/incidents')).status, 401);
  assert.equal((await (await fetch(base + '/api/context')).json()).profile, null);
  for (const url of ['/api/admin/users', '/api/account', '/api/notifications', '/api/monitoring', '/api/incidents/export', '/api/bantay/history', '/api/mobile/bantay/history']) {
    assert.equal((await fetch(base + url)).status, 401);
  }
  const response = await fetch(base + '/farmer/report', { redirect: 'manual' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/sign-in?reason=session&next=report');
  const record = '23ebd824-dcc1-46db-bd32-2203cd67da81';
  for (const [path, parameter] of [
    ['/incidents/' + record, 'incident'],
    ['/farmer/report?draft=' + record, 'draft'],
    ['/conversations?id=' + record, 'conversation'],
  ]) {
    const guarded = await fetch(base + path, { redirect: 'manual' });
    assert.equal(guarded.status, 303);
    assert.equal(guarded.headers.get('location'), '/sign-in?reason=session&' + parameter + '=' + record);
  }
  assert.equal((await fetch(base + '/api/conversations/' + record)).status, 401);
  const post = (origin) => fetch(base + '/api/auth/sign-in', { method: 'POST', headers: { origin } });
  assert.equal((await post('https://other.example')).status, 403);
  assert.equal((await post(config.origin)).status, 503);
  const chat = origin => fetch(base + '/api/bantay/chat', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Can I send a photo?' }),
  });
  assert.equal((await chat(config.origin)).status, 401);
  assert.equal((await chat('https://other.example')).status, 403);
});

test('public bandwidth savings preserve response bytes, cache updates and video ranges', async (t) => {
  const server = createApp(readConfig({})).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const map = base + '/assets/geography/caraga-boundaries.geojson';
  const compressed = await fetch(map, { headers: { 'Accept-Encoding': 'gzip' } });
  const plain = await fetch(map, { headers: { 'Accept-Encoding': 'identity' } });
  assert.equal(compressed.headers.get('content-encoding'), 'gzip');
  assert.match(compressed.headers.get('vary'), /Accept-Encoding/i);
  assert.deepEqual(await compressed.arrayBuffer(), await plain.arrayBuffer());

  const video = base + '/assets/mindanao-field.mp4';
  const part = await fetch(video + '?v=3', { headers: { Range: 'bytes=0-31', 'Accept-Encoding': 'gzip' } });
  assert.equal(part.status, 206);
  assert.match(part.headers.get('content-range'), /^bytes 0-31\/\d+$/);
  assert.equal(part.headers.get('content-encoding'), null);
  assert.match(part.headers.get('cache-control'), /max-age=2592000, immutable/);
  assert.equal((await part.arrayBuffer()).byteLength, 32);
  const unversioned = await fetch(video, { method: 'HEAD' });
  assert.doesNotMatch(unversioned.headers.get('cache-control'), /immutable/);
  const oldVersion = await fetch(video + '?v=2', { method: 'HEAD' });
  assert.doesNotMatch(oldVersion.headers.get('cache-control'), /immutable/);
  const poster = await fetch(base + '/assets/mindanao-field-1440.webp?v=2', { method: 'HEAD' });
  assert.match(poster.headers.get('cache-control'), /max-age=2592000, immutable/);
  const session = await fetch(base + '/api/incidents');
  assert.equal(session.status, 401);
  assert.equal(session.headers.get('cache-control'), 'private, no-store');
});

test('Photo validation decodes and re-encodes genuine images', async () => {
  const png = await sharp({ create: { width: 40, height: 25, channels: 3, background: '#345e2e' } }).png().toBuffer();
  const output = await encodePhoto({ buffer: png, size: png.length, mimetype: 'image/png' });
  assert.equal((await sharp(output.bytes).metadata()).format, 'webp');
  assert.match(output.hash, /^[a-f0-9]{64}$/);
  await assert.rejects(encodePhoto({ buffer: png, size: png.length, mimetype: 'image/jpeg' }), { status: 422 });
  await assert.rejects(encodePhoto({ buffer: Buffer.from('<script>test</script>'), size: 21, mimetype: 'image/png' }), { status: 422 });
  await assert.rejects(encodePhoto({ buffer: png, size: 5 * 1024 * 1024 + 1, mimetype: 'image/png' }), { status: 413 });
});

test('Failed storage write surfaces an error and a confirmed duplicate can be retried', async () => {
  let saved = false;
  const bucket = {
    upload: async () => ({ error: new Error('Connection failed') }),
    info: async () => ({ data: saved ? { id: 'stored-object' } : null, error: null }),
  };
  await assert.rejects(storePhoto(bucket, 'report.webp', Buffer.from('test')), { status: 503 });
  saved = true;
  await storePhoto(bucket, 'report.webp', Buffer.from('test'));
});

test('The reporting form validates real dates and required fields', () => {
  const input = { submission_key: '36ca9221-a15e-4526-8dd5-aa64417b8662', barangay_id: '1', crop: 'Rice',
    observed_on: '2025-02-28', suspected_type: 'Not sure', description: 'Observed some marks on the sample leaves.' };
  assert.equal(validateReport(input).barangay_id, 1);
  assert.throws(() => validateReport({ ...input, observed_on: '2025-02-30' }), { status: 422 });
  assert.throws(() => validateReport({ ...input, crop: ' ' }), { status: 422 });
  const location = { barangay_id: '', province_code: '1630400000', municipality_code: '1630400000', barangay_name: 'Brgy. ampayon' };
  const matched = validateReport({ ...input, ...location });
  assert.deepEqual([matched.province_code, matched.barangay_id, matched.barangay_code, matched.barangay_name], [null, null, '1630400007', 'Ampayon']);
  const manual = validateReport({ ...input, ...location, barangay_name: 'Unmatched Area' });
  assert.equal(manual.barangay_code, null);
  assert.throws(() => validateReport({ ...input, ...location, barangay_code: '1600201001' }), { status: 422 });
  assert.throws(() => validateReport({ ...input, ...location, province_code: '1600200000' }), { status: 422 });
});

test('Report filters reject malformed dates and exported user text cannot start a formula', () => {
  assert.throws(() => reportFilters({ from: '2026-02-30' }), { status: 422 });
  assert.throws(() => reportFilters({ q: 'rice*,status' }), { status: 422 });
  assert.throws(() => reportFilters({ municipality: '1630400000', province: '1600200000' }), { status: 422 });
  assert.equal(reportFilters({ crop: 'Rice', sort: 'newest', page: '2' }).page, 2);
  const csv = reportCsv([{ crop: '=1+1', suspected_issue: 'A "quoted" term' }]);
  assert.ok(csv.includes(`"'=1+1"`));
  assert.doesNotMatch(csv,/Suspected category|Suspected issue|quoted/);
});

test('the Messenger portal links to tools within the signed-in role and filters redirect targets', () => {
  assert.equal(workspaceReturn({ tools: 'report' }), '/open?task=report');
  assert.equal(workspaceReturn({ tools: '' }), '/open');
  assert.equal(workspaceReturn({ tools: '//other.example' }), null);
  const farmer = workspaceTools('farmer').map(x => x[2]);
  const technician = workspaceTools('technician').map(x => x[2]);
  const admin = workspaceTools('administrator').map(x => x[2]);
  assert.ok(farmer.includes('/farmer/report') && !farmer.includes('/administrator/users'));
  assert.ok(technician.includes('/technician/reports') && !technician.includes('/farmer/report'));
  assert.ok(admin.includes('/administrator/users') && !admin.includes('/farmer/reports'));
});
