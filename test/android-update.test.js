import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const source = await readFile(new URL('../mobile/src/androidUpdate.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''));
const release = { version: '2.1.82', androidBuild: 97 };
const day = 86_400_000;

test('a foreground check just before the deadline cannot delay the first eligible reopen', async () => {
  let now = day, stored = null, change, cleanup, requests = 0;
  const prompts = [];
  const app = {
    currentState: 'active',
    addEventListener: (_, listener) => { change = listener; return { remove() {} }; },
  };
  const run = vm.runInNewContext(code + '\nuseAndroidUpdate', {
    origin: 'https://cropwatch.example', vaultNamespace: 'qa', Date: { now: () => now },
    AppState: app, setTimeout, clearTimeout, AbortController,
    useRef: current => ({ current }), useEffect: fn => { cleanup = fn(); },
    Platform: { OS: 'android' }, Constants: { expoConfig: { android: { versionCode: 101 } } },
    fetch: async () => {
      requests++;
      return { ok: true, json: async () => ({ version: '2.1.87', androidBuild: 102 }) };
    },
    readSecret: async () => stored, writeSecret: async (_, value) => { stored = value; },
    translate: text => text, Alert: { alert: (_, message, actions) => prompts.push(actions) },
  });
  const resume = async at => {
    app.currentState = 'background';
    change('background');
    now = at;
    app.currentState = 'active';
    change('active');
    await new Promise(resolve => setImmediate(resolve));
  };
  run(true, 'en');
  await new Promise(resolve => setImmediate(resolve));
  for (const offset of [0, 6_000]) {
    const start = now;
    const count = prompts.length;
    const checks = requests;
    prompts.at(-1)[0].onPress();
    await resume(start + 1_000);
    assert.equal(requests, checks);
    await resume(start + day - 45_000);
    assert.equal(requests, checks + 1);
    await resume(start + day - 1);
    assert.equal(requests, checks + 1);
    assert.equal(prompts.length, count);
    await resume(start + day + offset);
    assert.equal(prompts.length, count + 1);
    assert.equal(requests, checks + 2);
  }
  cleanup();
});

test('the Android reminder only offers newer builds and postpones just that release for a day', () => {
  const offerAt = vm.runInNewContext(code + '\nofferAt', { vaultNamespace: 'qa' });
  const offer = (release, installed, reminder, now) => {
    const due = offerAt(release, installed, reminder, now);
    return due !== null && due <= now;
  };
  for (const bad of [null, {}, { ...release, androidBuild: '97' }, { ...release, androidBuild: 97.5 },
    { ...release, version: 'visit an external site' }]) assert.equal(offer(bad, 96, null, day), false);
  for (const installed of [97, 98, 0, undefined]) assert.equal(offer(release, installed, null, day), false);
  assert.ok(offer(release, 96, null, day));
  assert.equal(offer(release, 96, '97/500', day), false);
  assert.ok(offer(release, 96, '97/500', day + 500));
  assert.ok(offer({ ...release, androidBuild: 98 }, 96, '97/500', day));
});

test('update checks use the public endpoint, respect Later after restart and open only the official APK route', async () => {
  let stored = null, next = release, requests = 0, cleanup, buttons;
  const opened = [], origin = 'https://cropwatch.example';
  const run = vm.runInNewContext(code + '\nuseAndroidUpdate', {
    origin, vaultNamespace: 'qa', setTimeout, clearTimeout, AbortController,
    useRef: current => ({ current }), useEffect: fn => { cleanup = fn(); },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    Platform: { OS: 'android' }, Constants: { expoConfig: { android: { versionCode: 96 } } },
    fetch: async (url, options) => {
      assert.equal(url, origin + '/version.json');
      assert.equal(options.credentials, 'omit');
      requests++;
      return { ok: true, json: async () => next };
    },
    readSecret: async () => stored, writeSecret: async (_, value) => { stored = value; },
    translate: text => text, Alert: { alert: (_, message, actions) => { buttons = actions; } },
    Linking: { openURL: async url => { opened.push(url); } },
  });
  const launch = async online => {
    buttons = undefined;
    run(online, 'en');
    await new Promise(resolve => setImmediate(resolve));
    cleanup?.();
  };
  await launch(false);
  assert.equal(requests, 0);
  await launch(true);
  assert.equal(buttons[0].text, 'Later');
  buttons[0].onPress();
  await launch(true);
  assert.equal(buttons, undefined);
  assert.deepEqual(opened, []);
  next = { ...release, androidBuild: 98, url: 'https://other.invalid/' };
  await launch(true);
  assert.equal(buttons[1].text, 'Update');
  buttons[1].onPress();
  assert.deepEqual(opened, [origin + '/download/android']);
});
