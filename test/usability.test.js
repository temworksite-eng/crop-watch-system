import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import { facebookProviderCheck } from '../src/auth-providers.js';
import { authFlowRoutes } from '../src/routes/auth-flow.js';
import { filteredReports, reportFilters } from '../src/routes/report-filters.js';
import { verifiedBarangayPoint, addStreetBasemap } from '../public/assets/map-basemap.js';
import { farmerGuidance, nextAction, queueChoices } from '../public/assets/report-guidance.js';
import { statuses } from '../src/validation.js';

const exampleConfig = {
  ready: true, facebook: true, facebookLinking: false, secure: false,
  origin: 'http://localhost:3000', supabaseUrl: 'https://cropwatch.example.org', publishableKey: 'test-publishable',
};

test('Facebook requires both the feature flag and an enabled Supabase provider; concurrent checks share one request', async () => {
  let count = 0;
  const enabled = facebookProviderCheck(exampleConfig, async (url, options) => {
    count++;
    assert.equal(url.pathname, '/auth/v1/settings');
    assert.equal(options.headers.apikey, 'test-publishable');
    return { ok: true, json: async () => ({ external: { facebook: true } }) };
  });
  assert.deepEqual(await Promise.all([enabled(), enabled(), enabled()]), [true, true, true]);
  assert.equal(count, 1);
  assert.equal(await facebookProviderCheck({ ...exampleConfig, facebook: false }, () => assert.fail())(), false);
  for (const response of [{ ok: false }, { ok: true, json: async () => ({ external: { facebook: false } }) }]) {
    assert.equal(await facebookProviderCheck(exampleConfig, async () => response)(), false);
  }
  assert.equal(await facebookProviderCheck(exampleConfig, async () => { throw new Error('offline'); })(), false);
});

test('Facebook PKCE callbacks enforce a valid signed ticket, retain identity, and reject missing email', async (t) => {
  let provider = true;
  let missingEmail = false;
  let exchanges = 0;
  let revocations = 0;
  const user = { id: '7d32468e-b3fd-40ca-90f9-c859963ca73e', email: 'fictional@example.org', identities: [{ provider: 'facebook' }] };
  const clients = {
    facebookAvailable: async () => provider,
    auth: (options) => ({ auth: {
      signInWithOAuth: async ({ provider, options: flow }) => {
        assert.equal(provider, 'facebook');
        assert.equal(flow.redirectTo, exampleConfig.origin + '/auth/facebook/callback');
        assert.equal(flow.scopes, 'email,public_profile');
        options.storage.setItem('test-code-verifier', 'verifier');
        return { data: { url: 'https://cropwatch.example.org/auth/v1/authorize?provider=facebook' }, error: null };
      },
      exchangeCodeForSession: async () => {
        exchanges++;
        assert.equal(options.storage.getItem('test-code-verifier'), 'verifier');
        return { data: { user: missingEmail ? { ...user, email: null } : user,
          session: { access_token: 'test-access-token', refresh_token: 'test-refresh-token' } }, error: null };
      },
    } }),
    scoped: () => ({ from: (table) => {
      assert.equal(table, 'profiles');
      const query = { select: () => query, eq: (column, id) => { assert.equal(id, user.id); return query; },
        maybeSingle: async () => ({ data: { id: user.id }, error: null }) };
      return query;
    } }),
    service: { auth: { admin: { signOut: async () => { revocations++; return {}; } } } },
  };
  const app = express();
  app.use(express.json(), cookieParser('disposable-test-signing-key'));
  const { router, callbacks } = authFlowRoutes(exampleConfig, clients, { required: (req, res, next) => next() }, (req, res, next) => next());
  app.use(callbacks); app.use('/api', router);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const begin = () => fetch(base + '/api/auth/facebook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const callback = (suffix, cookie) => fetch(base + '/auth/facebook/callback' + suffix,
    { redirect: 'manual', headers: cookie ? { cookie } : {} });
  provider = false;
  assert.equal((await begin()).status, 503);
  provider = true;
  assert.equal((await callback('?code=without-ticket')).headers.get('location'), '/sign-in?reason=facebook-failed');
  assert.equal(exchanges, 0);
  const started = await begin();
  const cookie = started.headers.getSetCookie()[0].split(';')[0];
  assert.ok(cookie.includes('cropwatch-facebook='));
  const tampered = await callback('?code=tampered', cookie.slice(0, -5) + 'badxx');
  assert.equal(tampered.headers.get('location'), '/sign-in?reason=facebook-failed');
  assert.equal(exchanges, 0);
  const cancelled = await callback('?error=access_denied', cookie);
  assert.equal(cancelled.headers.get('location'), '/sign-in?reason=facebook-cancelled');
  assert.equal(exchanges, 0);
  const complete = await callback('?code=valid', cookie);
  assert.equal(complete.headers.get('location'), '/dashboard');
  assert.equal(exchanges, 1);
  assert.ok(complete.headers.getSetCookie().some((line) => line.startsWith('cropwatch=test-access-token;') && line.includes('HttpOnly')));
  missingEmail = true;
  const rejected = await callback('?code=missing-email', cookie);
  assert.equal(rejected.headers.get('location'), '/sign-in?reason=facebook-email');
  assert.equal(revocations, 1);
  assert.ok(!rejected.headers.getSetCookie().some((line) => line.startsWith('cropwatch=test-access-token;')));
  const existing = await callback('?error=server_error&error_code=identity_already_exists', cookie);
  assert.equal(existing.headers.get('location'), '/sign-in?reason=facebook-existing');
});

test('work queues use role-specific actions, bounded follow-up rules, and exact unmatched-area filters', () => {
  const calls = [];
  const query = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); return query; } });
  filteredReports(query, reportFilters({ work: 'action' }), 'technician');
  assert.deepEqual(calls[0], ['in', 'status', ['Assigned', 'Under Investigation', 'Verified']]);
  calls.length = 0;
  filteredReports(query, reportFilters({ work: 'action' }), 'administrator');
  assert.deepEqual(calls[0], ['in', 'status', ['Submitted', 'Under Review', 'Resolved']]);
  calls.length = 0;
  filteredReports(query, reportFilters({ work: 'unmatched' }), 'administrator');
  assert.deepEqual(calls[0], ['is', 'barangay_code', null]);
  calls.length = 0;
  const before = Date.now();
  filteredReports(query, reportFilters({ work: 'follow-up' }), 'administrator');
  assert.ok(Math.abs(Date.parse(calls[1][2]) - (before - 7 * 86400000)) < 100);
  assert.throws(() => reportFilters({ work: 'all-private-reports' }), { status: 422 });
  assert.ok(queueChoices('farmer').every(([key]) => ['', 'needs-info'].includes(key)));
  for (const status of statuses) assert.ok(farmerGuidance(status).message.length > 20);
  assert.equal(nextAction('Needs More Information', 'farmer'), 'Reply to MAO');
});

test('dashboard report categories match their summary counts', () => {
  const expectedFilters = {
    awaiting: ['in', 'status', ['Submitted', 'Under Review']],
    queued: ['eq', 'status', 'Assigned'],
    more_info: ['eq', 'status', 'Needs More Information'],
    verified: ['not', 'verified_at', 'is', null],
    closed: ['in', 'status', ['Rejected', 'Resolved', 'Closed']],
  };
  const calls = [];
  const query = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); return query; } });
  for (const [category, expected] of Object.entries(expectedFilters)) {
    calls.length = 0;
    filteredReports(query, reportFilters({ category, crop: 'Rice' }), 'administrator');
    assert.deepEqual(calls.slice(0, 2), [expected, ['ilike', 'crop', '%Rice%']]);
  }
  for (const category of ['unknown', 'toString', ['awaiting', 'closed']]) {
    assert.throws(() => reportFilters({ category }), { status: 422 });
  }
});

test('only verified catalog barangays can receive monitoring pins', () => {
  const point = { match: 'catalog', latitude: 8.96, longitude: 125.52 };
  assert.equal(verifiedBarangayPoint(point), true);
  for (const area of [{ ...point, match: 'pending' }, { ...point, match: 'legacy' },
    { ...point, latitude: null }, { ...point, latitude: 0 }, { ...point, longitude: Infinity },
    { ...point, latitude: '8.96' }]) assert.equal(verifiedBarangayPoint(area), false);
});

test('street map initializes automatically, keeps its layer on failure and recovers without view switches', (t) => {
  const previous = { document:globalThis.document, add:globalThis.addEventListener, remove:globalThis.removeEventListener };
  globalThis.document = { createTextNode: text => ({text}), createElement:()=>({addEventListener(event,fn){this[event]=fn;}}) };
  globalThis.addEventListener=()=>{}; globalThis.removeEventListener=()=>{};
  t.after(()=>{handlers.unload();globalThis.document=previous.document;globalThis.addEventListener=previous.add;globalThis.removeEventListener=previous.remove;});
  const handlers={},stage={dataset:{}}, feedback={replaceChildren(...children){this.children=children;},append(node){this.children.push(node);}};
  let settings, added=0, redraws=0;
  const layer={on(name,fn){handlers[name]=fn;},addTo(){added++;},redraw(){redraws++;}};
  const map={getContainer:()=>stage,hasLayer:()=>added>0,on(name,fn){handlers[name]=fn;}};
  addStreetBasemap({tileLayer(url,options){settings=options;return layer;}},map,feedback);
  assert.equal(stage.dataset.basemap,'loading');assert.equal(added,1);
  handlers.tileerror();handlers.load();assert.equal(stage.dataset.basemap,'error');
  assert.equal(feedback.hidden,false);assert.equal(feedback.children[1].textContent,'Reload map');
  feedback.children[1].click();assert.equal(redraws,1);assert.equal(stage.dataset.basemap,'loading');
  handlers.load();assert.equal(stage.dataset.basemap,'street');assert.equal(feedback.hidden,true);
  assert.equal(settings.keepBuffer,0);assert.equal(settings.referrerPolicy,'strict-origin-when-cross-origin');
});
