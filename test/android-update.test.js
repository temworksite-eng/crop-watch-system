import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const source = await readFile(new URL('../mobile/src/androidUpdate.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''));
const release = { version: '2.1.82', androidBuild: 97 };
const day = 86_400_000;

test('the Android reminder only offers newer builds and postpones just that release for a day', () => {
  const offer = vm.runInNewContext(code + '\nshouldOffer', { vaultNamespace: 'qa' });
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
