import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { MEDIA_BUCKET } from '../src/media.js';
import { once } from 'node:events';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { encodePhoto } from '../src/photos.js';
import { PHOTO_BUCKET } from '../src/supabase.js';
import { createDemoAccount, demoIdentities, demoSetup, demoSuffix } from './demo-support.js';

const accounts = [];
const storagePaths = [];
const mediaPaths = [];
let server;
let service;

try {
  const setup = demoSetup();
  service = setup.clients.service;
  const config = { ...setup.config, secure: false };
  server = createApp(config).listen(0, '127.0.0.1');
  await once(server, 'listening');
  config.origin = `http://127.0.0.1:${server.address().port}`;
  const suffix = demoSuffix();
  for (const identity of demoIdentities(true)) accounts.push(await createDemoAccount(service, identity, suffix));
  const [farmer, admin, tech, otherFarmer, otherTech] = accounts;

  const http = (path, { account, method = 'GET', body, cookie } = {}) => {
    const json = body && !(body instanceof FormData);
    return fetch(config.origin + path, {
      method,
      redirect: 'manual',
      headers: {
        ...(method !== 'GET' && { Origin: config.origin }),
        ...(cookie || account?.cookie ? { Cookie: cookie || account.cookie } : {}),
        ...(json && { 'Content-Type': 'application/json' }),
      },
      body: json ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(45000),
    });
  };

  async function expected(path, status, options) {
    const response = await http(path, options);
    if (response.status !== status) {
      const details = response.headers.get('content-type')?.includes('json') ? (await response.json()).error : null;
      assert.fail(`${options?.method || 'GET'} ${path} returned ${response.status}, expected ${status}${details ? ` (${details})` : ''}`);
    }
    return response;
  }

  for (const account of accounts) {
    const signedIn = await expected('/api/auth/sign-in', 200, {
      method: 'POST', body: { email: account.email, password: account.password },
    });
    account.cookie = signedIn.headers.get('set-cookie').split(';')[0];
    const actual = await (await expected('/api/session', 200, { account })).json();
    assert.equal(actual.profile.role, account.role);
    assert.equal((await expected('/dashboard', 303, { account })).headers.get('location'), `/${account.role}`);
  }

  const place = {
    province_code: '1630400000', municipality_code: '1630400000',
    barangay_code: '1630400007', barangay_name: 'Ampayon',
  };
  const key = randomUUID();
  const png = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#436a3e' } }).png().toBuffer();
  async function stage(account, scope, bytes, type, incident = null) {
    const body = new FormData(); body.set('scope_key', scope);
    if (incident) body.set('incident_id', incident);
    body.set('file', new Blob([bytes], { type }), type.startsWith('video/') ? 'fictional-video.mp4' : 'fictional-image.png');
    const response = await http('/api/media/stage', { account, method: 'POST', body });
    // Include reservations even after an interrupted Storage call, for test cleanup.
    const staged = await service.rpc('cw_staged_media', { p_actor: account.id, p_scope: scope });
    assert.ifError(staged.error); for (const row of staged.data || []) if (!mediaPaths.includes(row.object_path)) mediaPaths.push(row.object_path);
    assert.equal(response.status, 201, 'New media staging failed');
    return (await response.json()).media;
  }
  const videoBytes = await readFile(new URL('../test/fixtures/sample-video.mp4', import.meta.url));
  const reportImage = await stage(farmer, key, png, 'image/png');
  const reportVideo = await stage(farmer, key, videoBytes, 'video/mp4');
  const encoded = await encodePhoto({ buffer: png, size: png.length, mimetype: 'image/png' });
  const storagePath = `${farmer.id}/${key}/${encoded.hash}.webp`;
  storagePaths.push(storagePath);
  const form = (submissionKey, file = png, type = 'image/png') => {
    const body = new FormData();
    for (const [name, value] of Object.entries({
      submission_key: submissionKey, ...place, crop: 'Fictional rice',
      observed_on: '2025-01-01', suspected_type: 'Possible disease',
      description: 'Fictional brown marks across several rice leaves in a sample plot.',
    })) body.set(name, String(value));
    body.set('photo', new Blob([file], { type }), 'demo-photo.png');
    if (submissionKey === key) body.set('media_ids', JSON.stringify([reportImage.id, reportVideo.id]));
    return body;
  };
  const submit = (body) => ({ account: farmer, method: 'POST', body });
  const badKey = randomUUID();
  const invalid = await expected('/api/incidents', 422, submit(form(badKey, Buffer.from('not an image'))));
  assert.ok((await invalid.json()).fields.photo);
  await expected(`/api/submissions/${badKey}`, 404, { account: farmer });

  const submissions = await Promise.all([
    http('/api/incidents', submit(form(key))), http('/api/incidents', submit(form(key))),
  ]);
  assert.deepEqual(submissions.map((response) => response.status).sort(), [200, 201]);
  const [{ report }, repeat] = await Promise.all(submissions.map((response) => response.json()));
  assert.equal(report.id, repeat.report.id);
  assert.match(report.reference_number, /^CW-\d+$/);
  const recovered = await (await expected(`/api/submissions/${key}`, 200, { account: farmer })).json();
  assert.equal(recovered.report.id, report.id);

  const detail = `/api/incidents/${report.id}`;
  const page = `/incidents/${report.id}`;
  const list = async (account) => (await (await expected('/api/incidents', 200, { account })).json()).incidents;
  const read = async (account) => (await expected(detail, 200, { account })).json();
  assert.ok((await list(farmer)).some((row) => row.id === report.id));
  await expected(page, 200, { account: farmer });
  const original = await read(farmer);
  assert.equal(original.incident.status, 'Submitted');
  assert.equal(original.incident.location.barangayCode, place.barangay_code);
  assert.equal(original.incident.location.provinceCode, null);
  assert.equal(original.photos.length, 1);
  assert.equal(original.attachments.length, 2);
  const videoUrl = `${detail}/media/${reportVideo.id}`;
  const played = await expected(videoUrl, 200, { account: farmer });
  assert.equal(played.headers.get('content-type'), 'video/mp4');
  assert.equal((await played.arrayBuffer()).byteLength, videoBytes.length);
  const range = await fetch(config.origin + videoUrl, { headers: { Cookie: farmer.cookie, Range: 'bytes=0-31' } });
  assert.equal(range.status, 206); assert.equal((await range.arrayBuffer()).byteLength, 32);

  const photo = `${detail}/photos/${original.photos[0].id}`;
  const downloaded = await expected(photo, 200, { account: farmer });
  assert.equal(downloaded.headers.get('content-type'), 'image/webp');
  assert.equal((await sharp(Buffer.from(await downloaded.arrayBuffer())).metadata()).format, 'webp');
  assert.match(downloaded.headers.get('cache-control'), /no-store/);
  assert.equal((await list(tech)).length, 0);
  console.log('PASS farmer sign-in, upload, receipt, concurrent duplicate, saved report and invalid upload');

  const action = (account, name, fields = {}, status = 200) => expected(`${detail}/actions`, status, {
    account, method: 'POST', body: { action: name, action_key: randomUUID(), ...fields },
  });
  await action(admin, 'assign', { technician_id: tech.id }, 409);
  await action(admin, 'review');
  await action(admin, 'assign', { technician_id: tech.id, message: 'Fictional assignment note.' });
  assert.equal((await list(tech)).find((row) => row.id === report.id).status, 'Assigned');
  await expected(photo, 200, { account: tech });
  await expected(photo, 200, { account: admin });
  const map = '/api/monitoring?province=1630400000&municipality=1630400000&status=Assigned';
  const areas = (await (await expected(map, 200, { account: tech })).json()).areas;
  assert.equal(areas.length, 1);
  assert.equal(areas[0].barangayCode, place.barangay_code);
  assert.ok(Number.isFinite(areas[0].latitude) && Number.isFinite(areas[0].longitude));
  await expected(map, 403, { account: farmer });
  assert.deepEqual((await (await expected(map, 200, { account: otherTech })).json()).areas, []);
  assert.equal(areas[0].match, 'catalog');
  const workSummary = async (account) => (await (await expected('/api/work-summary', 200, { account })).json()).totals;
  assert.equal((await workSummary(tech)).action, 1);
  assert.equal((await workSummary(otherTech)).action, 0);
  const staffQueue = await (await expected('/api/incidents?work=action&sort=newest', 200, { account: tech })).json();
  assert.equal(staffQueue.incidents[0].id, report.id);
  await expected('/api/admin/summary', 403, { account: tech });
  await expected('/api/admin/users?access=inactive', 403, { account: farmer });
  await expected('/api/admin/users?access=unknown', 422, { account: admin });
  const manualForm = form(randomUUID());
  manualForm.delete('photo');
  manualForm.delete('barangay_code');
  manualForm.set('barangay_name', 'Fictional unmatched reporting area');
  const manualReport = (await (await expected('/api/incidents', 201, submit(manualForm))).json()).report;
  const unmatched = await (await expected('/api/incidents?work=unmatched', 200, { account: admin })).json();
  assert.ok(unmatched.incidents.some((row) => row.id === manualReport.id));
  const unmappedAreas = (await (await expected('/api/monitoring?status=Submitted', 200, { account: admin })).json()).areas;
  const unmatchedArea = unmappedAreas.find((area) => area.barangay === 'Fictional unmatched reporting area');
  assert.ok(unmatchedArea);
  assert.equal(unmatchedArea.match, 'pending');
  assert.equal(unmatchedArea.latitude, null);
  assert.equal(unmatchedArea.longitude, null);
  console.log('PASS administrator assignment, role-scoped action queues, permission-scoped map, and unmapped list entries');

  for (const denied of [otherFarmer, otherTech]) {
    await expected(detail, 404, { account: denied });
    await expected(page, 404, { account: denied });
    await expected(photo, 404, { account: denied });
    await expected(videoUrl, 404, { account: denied });
    const token = decodeURIComponent(denied.cookie.split('=')[1]);
    const scoped = setup.clients.scoped(token);
    for (const [table, column] of [['incidents', 'id'], ['incident_photos', 'incident_id'], ['status_history', 'incident_id'], ['case_actions', 'incident_id'], ['case_attachments', 'incident_id']]) {
      const result = await scoped.from(table).select('id').eq(column, report.id);
      assert.ifError(result.error);
      assert.deepEqual(result.data, []);
    }
    const direct = await scoped.storage.from(PHOTO_BUCKET).createSignedUrl(storagePath, 30);
    assert.ok(direct.error);
  }
  console.log('PASS other farmer and unassigned technician denied at HTML, API, Data API and Storage');

  const contact = (await read(admin)).contacts.find(row => row.id === farmer.id);
  assert.ok(contact?.phone, 'Authorized staff can read the reporting Farmer contact');
  await action(admin, 'work_request', { message: 'Fictional work request.' });
  const work = (await read(tech)).actions.find(row => row.action_type === 'work_request');
  await action(tech, 'staff_message', { message: 'Fictional response to the Administrator.', related_action_id: work.id });
  await action(admin, 'staff_message', { message: 'Fictional reply to the Technician.' });
  await action(tech, 'work_complete', { message: 'Fictional requested action completed.', related_action_id: work.id });
  assert.ok(!(await read(farmer)).actions.some(row => row.visibility === 'staff'));
  await action(tech, 'investigate');
  await action(tech, 'resolve', { message: 'Premature fictional outcome.' }, 409);
  await action(tech, 'request_info', { message: 'Fictional clarification: describe the affected leaves.' });
  assert.equal((await workSummary(farmer))['needs-info'], 1);
  assert.equal((await workSummary(otherFarmer))['needs-info'], 0);
  assert.equal((await read(farmer)).incident.status, 'Needs More Information');
  const replyKey = randomUUID();
  const replyEvidence = await stage(farmer, replyKey, videoBytes, 'video/mp4', report.id);
  const replyPayload = { action: 'clarify', action_key: replyKey, message: 'Fictional reply describing affected leaves in two rows.', media_ids: [replyEvidence.id] };
  for (let retry = 0; retry < 2; retry++) await expected(`${detail}/actions`, 200, { account: farmer, method: 'POST', body: replyPayload });
  for (const recipient of [admin, tech]) {
    const notices = (await (await expected('/api/notifications', 200, { account: recipient })).json()).items;
    assert.equal(notices.filter(row => row.incident_id === report.id && row.event_type === 'farmer_reply').length, 1);
    const notice = notices.find(row => row.incident_id === report.id && row.event_type === 'farmer_reply');
    await expected('/api/notifications/read', 204, { account: recipient, method: 'POST', body: { id: notice.id } });
    await expected('/api/notifications/read', 204, { account: recipient, method: 'POST', body: { id: notice.id, read: false } });
  }
  console.log('PASS private videos, action evidence, scoped contacts, staff requests/replies/completion and durable deduplicated notifications');

  assert.equal((await workSummary(farmer))['needs-info'], 0);
  await action(tech, 'assessment', { message: 'Fictional internal observations.', recommendations: 'Keep notes on the sample plot.' });
  await action(tech, 'release_update', { message: 'The sample investigation is underway.' });
  await action(tech, 'resolve', {}, 422);
  await action(tech, 'resolve', { message: 'The sample review is complete.' });
  const farmerView = await read(farmer);
  assert.equal(farmerView.incident.status, 'Resolved');
  assert.deepEqual(farmerView.findings.map((finding) => finding.kind).sort(), ['outcome', 'update']);
  assert.ok(farmerView.findings.every((finding) => finding.assessment === null && finding.recommendations === null));
  assert.deepEqual(farmerView.history.map((entry) => entry.to_status), ['Resolved', 'Under Investigation', 'Needs More Information', 'Under Investigation', 'Assigned', 'Under Review', 'Submitted']);
  assert.ok((await read(admin)).findings.some((finding) => finding.kind === 'assessment'));

  await expected('/api/auth/sign-out', 204, { account: farmer, method: 'POST' });
  await expected('/api/session', 401, { account: farmer });
  const expiredCookie = farmer.cookie.replace(/=.*/, '=expired-prototype-session');
  await expected('/api/session', 401, { cookie: expiredCookie });
  console.log('PASS investigation, findings, farmer update, resolution, history and session handling');
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (service && accounts.length) {
    let cleanupFailed = false;
    for (const account of accounts.filter((item) => item.role === 'farmer')) {
      const { error } = await service.from('incidents').delete().eq('farmer_id', account.id);
      cleanupFailed ||= Boolean(error);
    }
    if (mediaPaths.length) {
      const { error } = await service.storage.from(MEDIA_BUCKET).remove(mediaPaths);
      cleanupFailed ||= Boolean(error);
    }
    if (storagePaths.length) {
      const { error } = await service.storage.from(PHOTO_BUCKET).remove(storagePaths);
      cleanupFailed ||= Boolean(error);
    }
    for (const account of accounts) {
      const { error } = await service.auth.admin.deleteUser(account.id);
      cleanupFailed ||= Boolean(error);
    }
    if (cleanupFailed) {
      console.error(`Some generated test records could not be removed. Inspect only these demo accounts: ${accounts.map(({ email }) => email).join(', ')}`);
      process.exitCode = 1;
    }
  }
}
