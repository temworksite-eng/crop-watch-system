import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const get = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('new farmers confirm their password on both client and server', () => {
  const html = get('public/register.html');
  const js = get('public/assets/auth.js');
  const route = get('src/routes/auth.js');
  assert.match(html, /name="confirm_password"[^>]+required/);
  assert.match(js, /mode === 'register' \|\| mode === 'reset-password'/);
  assert.match(route, /fields\.confirm_password/);
  assert.match(route, /startRegistration\(res, config, clients, \{ name, email, password \}\)/);
});

test('public signup ignores attempted staff roles', () => {
  const route = get('src/routes/auth.js');
  const authFlow = get('src/routes/auth-flow.js');
  assert.doesNotMatch(route, /req\.body\?\.role/);
  assert.match(authFlow, /data: \{ full_name: name \}/);
  assert.match(authFlow, /data\.user\.identities/);
});

test('hero uses 4 video scenes; no extra static image slides or eyebrow', () => {
  const js = get('public/assets/landing.js');
  const html = get('public/index.html');
  const scenes = js.match(/\{ name: '[^']+', src: '[^']+\.mp4' \}/g) || [];
  assert.equal(scenes.length, 4);
  assert.match(js, /duration = 9500/);
  assert.match(js, /motionEnabled = !reduced\.matches/);
  assert.match(js, /await incoming\.play\(\)/);
  assert.doesNotMatch(js, /landscape-drift|slidePicture\(/);
  assert.doesNotMatch(html, /id="hero-label"|Caraga field reporting<\/p>/);
  assert.match(html, /id="field-motion-next"/);
});

test('external footage is credited, and media access is explicitly allowed', () => {
  const credits = get('public/assets/homepage-credits.txt');
  const app = get('src/app.js');
  assert.match(credits, /5022421/);
  assert.match(credits, /5222303/);
  assert.match(app, /mediaSrc: \[/);
});
