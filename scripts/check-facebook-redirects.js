import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

// Starts and cancels isolated Supabase OAuth flows. No Facebook requests,
// user sign-in, email, application account, or existing session is involved.
const supplied = process.argv[2];
if (!supplied) {
  console.error('Usage: npm run check:facebook -- https://your-cropwatch-site');
  process.exit(2);
}
const origin = new URL(supplied);
assert.equal(origin.protocol, 'https:', 'Use the hosted HTTPS site.');
assert.ok(!origin.username && !origin.password && !origin.search && !origin.hash,
  'Use a site URL without credentials, query parameters or fragments.');
const request = (url, options = {}) => fetch(url, {
  ...options, redirect: 'manual', signal: AbortSignal.timeout(30_000),
});
const destination = url => url.protocol + '//' + url.host + url.pathname;
let failures = 0;
try {
  const configResponse = await request(new URL('/api/mobile/config', origin.origin));
  assert.equal(configResponse.status, 200, 'Public Android configuration is unavailable.');
  const config = await configResponse.json();
  const supabase = new URL(config.supabaseUrl);
  assert.ok(supabase.protocol === 'https:' && supabase.hostname.endsWith('.supabase.co')
    && !supabase.username && !supabase.password, 'Expected the hosted Supabase project.');
  const challenge = createHash('sha256').update(randomBytes(32)).digest('base64url');
  const start = await request(new URL('/api/mobile/auth/facebook/start', origin.origin), {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CropWatch-Request': '1' },
    body: JSON.stringify({ challenge }),
  });
  assert.equal(start.status, 200, 'The Android Facebook start endpoint is unavailable.');
  const mobile = new URL((await start.json()).url);
  assert.equal(mobile.origin, supabase.origin);
  assert.equal(mobile.pathname, '/auth/v1/authorize');
  assert.equal(mobile.searchParams.get('provider'), 'facebook');
  assert.equal(mobile.searchParams.get('redirect_to'), 'cropwatch://auth/facebook');
  assert.equal(mobile.searchParams.get('code_challenge_method'), 's256');
  assert.equal(mobile.searchParams.get('code_challenge'), challenge);
  for (const [name, callback] of [
    ['Website', new URL('/auth/facebook/callback', origin.origin).href],
    ['Android', 'cropwatch://auth/facebook'],
  ]) {
    try {
      const authorize = new URL(mobile);
      authorize.searchParams.set('redirect_to', callback);
      const response = await request(authorize);
      assert.ok([302, 303].includes(response.status), 'Supabase did not start an OAuth flow.');
      const provider = new URL(response.headers.get('location'));
      assert.ok(provider.protocol === 'https:' && ['www.facebook.com', 'facebook.com'].includes(provider.hostname),
        'Unexpected provider location.');
      const state = provider.searchParams.get('state');
      assert.ok(state, 'Supabase did not return a diagnostic state.');
      const cancel = new URL('/auth/v1/callback', supabase.origin);
      cancel.search = new URLSearchParams({ state, error: 'access_denied',
        error_description: 'Synthetic CropWatch redirect diagnostic cancellation' }).toString();
      const cookies = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const cancelled = await request(cancel, { headers: cookies ? { Cookie: cookies } : {} });
      assert.ok([302, 303].includes(cancelled.status), 'Supabase did not return from the cancelled diagnostic.');
      const actual = new URL(cancelled.headers.get('location'));
      assert.equal(destination(actual), destination(new URL(callback)),
        'Supabase sent the flow to ' + destination(actual) + '. Check the saved Redirect URLs.');
      console.log('PASS ' + name + ' callback is honored by Supabase.');
    } catch (error) {
      failures++;
      // Assertion messages use only fixed text and safe destination paths.
      console.error('FAIL ' + name + ': ' + error.message.split('\n')[0]);
    }
  }
} catch (error) {
  failures++;
  console.error('FAIL OAuth diagnostic: ' + error.message.split('\n')[0]);
}
console.log('No Facebook login, real account creation or email was performed. This does not test the phone handoff.');
process.exitCode = failures ? 1 : 0;
