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
  assert.match(route, /startRegistration\(res, config, clients, \{ name, email, password, phone \}, target\)/);
});

test('public signup ignores attempted staff roles', () => {
  const route = get('src/routes/auth.js');
  const authFlow = get('src/routes/auth-flow.js');
  assert.doesNotMatch(route, /req\.body\?\.role/);
  assert.match(authFlow, /data: \{ full_name: name, contact_phone: phone \}/);
  assert.match(authFlow, /data\.user\.identities/);
});

test('hero retains only the original local field motion and its still fallback', () => {
  const js = get('public/assets/landing.js');
  const html = get('public/index.html');
  const display = get('public/assets/display.js');
  assert.equal((html.match(/<video /g) || []).length, 1);
  assert.match(html, /id="field-motion"[^>]*autoplay muted playsinline loop/);
  assert.match(html, /mindanao-field-small\.webp/);
  assert.match(js, /video.src = '\/assets\/mindanao-field\.mp4\?v=3'/);
  assert.doesNotMatch(js, /videos\.pexels|setTimeout|scenes =|advance\(/);
  assert.doesNotMatch(html, /field-motion-next|slide-toggle|field-motion-toggle|hero-label/);
  assert.doesNotMatch(html + js + display, /field-video-control|field-display-options|Field animation|prefs\.motion/);
  assert.match(display, /Navigation sounds/);
  assert.match(js, /!motionAllowed\(\) \|\| document.hidden \|\| !visible/);
  assert.match(display, /!reduced\.matches && navigator\.connection\?\.saveData !== true/);
});
