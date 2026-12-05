import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as settled } from 'node:timers/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const site = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');
const overview = readFileSync(new URL('../public/assets/overview.js', import.meta.url), 'utf8');
const requestCode = site.slice(site.indexOf('let notificationRequest;'), site.indexOf('export function notificationItems'))
  .replace('export function ', 'function ');
const headerCode = site.slice(site.indexOf('function bindAccount()'), site.indexOf('\nif (header) {'));
const panelCode = overview.slice(overview.indexOf('async function renderInsights('), overview.indexOf('function reportTable('));

function mountDashboard() {
  const requests = [];
  const events = new Map();
  const bellEvents = new Map();
  const documentEvents = new Map();
  const count = {};
  const list = {};
  const recent = {};
  const bell = {
    querySelector(selector) {
      return { '.bell-count': count, '#header-notifications': list, summary: { setAttribute() {} } }[selector];
    },
    addEventListener: (name, callback) => bellEvents.set(name, callback),
  };
  const metrics = {};
  const insight = { querySelector: () => recent };
  const main = { querySelector: selector => ({ '#metrics': metrics, '#reporting-insights': insight }[selector]) };
  const totals = Promise.withResolvers();
  let retry;
  let poll;
  const document = { hidden: false, addEventListener: (name, callback) => documentEvents.set(name, callback) };
  const navigator = { onLine: true };
  const runtime = runInNewContext(requestCode + headerCode + panelCode + '\n({ bindAccount, renderInsights })', {
    header: { querySelector: selector => selector === '.glass-bell' ? bell : { addEventListener() {} } },
    api(path) {
      if (path === '/api/overview') return totals.promise;
      assert.equal(path, '/api/notifications?compact=1');
      const response = Promise.withResolvers();
      requests.push(response);
      return response.promise;
    },
    document, navigator, escapeHtml: String, icon: () => '', loading: String, metricCards: () => '',
    notificationItems: items => items.map(item => item.title).join(', '),
    retryView(node, error, callback) { node.innerHTML = error.message; retry = callback; },
    addEventListener: (name, callback) => events.set(name, callback),
    setInterval(callback, ms) { assert.equal(ms, 45_000); poll = callback; },
  });
  runtime.bindAccount();
  const render = runtime.renderInsights(main, { role: 'farmer' }, {}, () => assert.fail('Unexpected admin request'));
  return { bell, bellEvents, count, document, documentEvents, events, list, navigator, recent,
    render, requests, totals, poll: () => poll(), retry: () => retry() };
}

const payload = (title, unread = 1) => ({ items: [{ title }], unread });

test('the farmer dashboard and bell share one initial compact notification request', async () => {
  const dashboard = mountDashboard();
  assert.equal(dashboard.requests.length, 1);
  dashboard.totals.resolve({});
  await dashboard.render;
  assert.equal(dashboard.requests.length, 1);
  dashboard.requests[0].resolve(payload('Initial case update'));
  await settled();
  assert.equal(dashboard.recent.innerHTML, 'Initial case update');
  assert.equal(dashboard.list.innerHTML, 'Initial case update');
  assert.equal(dashboard.count.textContent, 1);
});

test('farmer notification Retry and each header refresh request fresh data after a failed load', async () => {
  const dashboard = mountDashboard();
  dashboard.requests[0].reject(new Error('Fixture notification failure'));
  await settled();
  dashboard.totals.resolve({});
  await dashboard.render;
  await settled();
  assert.equal(dashboard.requests.length, 1);
  assert.match(dashboard.list.innerHTML, /Fixture notification failure/);
  assert.equal(dashboard.recent.innerHTML, 'Fixture notification failure');

  const retry = dashboard.retry();
  assert.equal(dashboard.requests.length, 2);
  dashboard.requests[1].resolve(payload('Recovered case update'));
  await retry;
  assert.equal(dashboard.recent.innerHTML, 'Recovered case update');

  dashboard.document.hidden = true;
  dashboard.poll();
  dashboard.document.hidden = false;
  dashboard.navigator.onLine = false;
  dashboard.poll();
  dashboard.navigator.onLine = true;
  assert.equal(dashboard.requests.length, 2);

  dashboard.bell.open = true;
  const refreshes = [
    () => dashboard.bellEvents.get('toggle')(),
    () => dashboard.events.get('cropwatch:notifications-read')(),
    () => dashboard.poll(),
    () => dashboard.documentEvents.get('visibilitychange')(),
  ];
  for (const [index, refresh] of refreshes.entries()) {
    refresh();
    assert.equal(dashboard.requests.length, index + 3);
    const title = 'Refreshed case update ' + index;
    dashboard.requests.at(-1).resolve(payload(title, index));
    await settled();
    assert.equal(dashboard.list.innerHTML, title);
  }
  assert.equal(dashboard.count.textContent, 3);
});
